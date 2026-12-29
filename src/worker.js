import { buscarCadastro, ehNova } from "./cadastro.js";
import { csvNumeros, paginaAcessos, paginaVacina, PERIODO_PADRAO, PERIODOS } from "./numeros.js";
import { paginaIndisponivel, paginaPostos } from "./pagina.js";
import { API, extrairUnidades } from "./prefeitura.js";
import { buscarJson } from "./rede.js";
import { nomearAparelho, nomearLugar, nomearOrigem } from "./visita.js";

export { Estado } from "./estado.js";

const CLIQUES = new Set(["visita", "card", "telefone", "mapa", "link", "copiar", "email", "partilhar", "local", "ordem"]);
const CHAVE_COPIA = "https://copia.interna/estado";
const VALIDADE_COPIA = 60_000;
const ESPERA_MAXIMA = 1500;

const CABECALHOS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, no-transform", // sem no-transform, a Cloudflare injeta o medidor dela
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; " +
    "font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Permissions-Policy": "geolocation=(self), camera=(), microphone=()",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
};

const responder = (corpo, status = 200, extras = {}) =>
  new Response(corpo, { status, headers: { ...CABECALHOS, ...extras } });

const lerCopia = async () => (await caches.default.match(CHAVE_COPIA))?.json();
const guardarCopia = (dados) =>
  caches.default.put(CHAVE_COPIA, Response.json(dados, { headers: { "Cache-Control": "max-age=86400" } }));

// A API da Prefeitura não responde a conexões de fora do Brasil.
const noBrasil = (req) => (req.cf?.country ?? "BR") === "BR";

async function completarCadastros(estado, { unidades, extras }) {
  const faltam = unidades.filter((u) => ehNova(u.cnes) && !(u.cnes in extras)).slice(0, 5);
  for (const unidade of faltam) {
    try {
      await estado.guardarCadastro(unidade.cnes, await buscarCadastro(unidade));
    } catch (erro) {
      console.warn("cadastro", unidade.cnes, String(erro));
    }
    await scheduler.wait(1100); // limite do OpenStreetMap: 1 pedido por segundo
  }
}

async function consultarPrefeitura(req, env, ctx, estado) {
  try {
    const unidades = extrairUnidades(await buscarJson(env.API ?? API));
    const dados = { ...(await estado.guardar(unidades)), lidoEm: Date.now() };
    ctx.waitUntil(guardarCopia(dados));
    ctx.waitUntil(completarCadastros(estado, dados));
    return dados;
  } catch (erro) {
    await estado.registrarFalha(`${erro} (${req.cf?.colo})`);
  }
}

async function obterDados(req, env, ctx, estado) {
  let dados = await lerCopia();
  if (!dados || Date.now() - dados.lidoEm > VALIDADE_COPIA) {
    try {
      dados = { ...(await estado.ler()), lidoEm: Date.now() };
      ctx.waitUntil(guardarCopia(dados));
    } catch (erro) {
      if (!dados) throw erro;
    }
  }

  if (Date.now() < dados.proxima || !noBrasil(req)) return dados;
  if (!(await estado.reservarConsulta().catch(() => false))) return dados;

  const consulta = consultarPrefeitura(req, env, ctx, estado);
  if (!dados.unidades) return (await consulta) ?? dados;
  // Se a Prefeitura demorar, a pessoa vê os últimos dados e a consulta termina depois da resposta.
  ctx.waitUntil(consulta);
  return (await Promise.race([consulta, scheduler.wait(ESPERA_MAXIMA)])) ?? dados;
}

async function senhaCorreta(req, env) {
  if (!env.SENHA_NUMEROS) return false;
  const resumo = (texto) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  const [recebida, esperada] = await Promise.all([
    resumo(req.headers.get("Authorization") ?? ""),
    resumo("Basic " + btoa("jeff:" + env.SENHA_NUMEROS)),
  ]);
  return crypto.subtle.timingSafeEqual(recebida, esperada);
}

async function rotaClique(req, env, ctx, estado, ip) {
  // Origem, tamanho e limite são conferidos antes de ler o corpo.
  const aceito = req.headers.get("Sec-Fetch-Site") === "same-origin" &&
    Number(req.headers.get("Content-Length")) <= 100 &&
    (await env.LIMITE_CLIQUES.limit({ key: ip })).success;
  if (aceito) {
    const [evento, valor = ""] = (await req.text()).split(" ");
    const contagem = evento === "visita"
      ? estado.contarVisita({
        origem: nomearOrigem(valor),
        lugar: nomearLugar(req.cf),
        aparelho: nomearAparelho(req.headers.get("User-Agent")),
      })
      : CLIQUES.has(evento) && estado.contarClique(evento, valor);
    if (contagem) ctx.waitUntil(contagem.catch(() => {}));
  }
  return new Response(null, { status: 204 });
}

/** Devolve a resposta de recusa, ou nada se a senha estiver certa. */
async function barrarSemSenha(req, env, ip) {
  if (!(await env.LIMITE_SENHA.limit({ key: ip })).success) {
    return responder("Muitas tentativas. Espere um minuto.", 429);
  }
  if (!(await senhaCorreta(req, env))) {
    return responder("Acesso restrito", 401, { "WWW-Authenticate": 'Basic realm="numeros"' });
  }
}

async function rotaNumeros(req, env, estado, ip, parametros) {
  const recusa = await barrarSemSenha(req, env, ip);
  if (recusa) return recusa;
  if (parametros.get("baixar") === "csv") {
    return responder(csvNumeros(await estado.exportar()), 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="mpox-numeros-${new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)}.csv"`,
    });
  }
  if (parametros.get("ver") === "vacina") return responder(paginaVacina(await estado.vacina()));
  const pedido = parametros.get("periodo");
  const periodo = Object.hasOwn(PERIODOS, pedido ?? "") ? pedido : PERIODO_PADRAO;
  return responder(paginaAcessos({ ...(await estado.acessos(PERIODOS[periodo].dias)), periodo }));
}

async function rotaAtualizar(req, env, ctx, estado, ip) {
  const recusa = await barrarSemSenha(req, env, ip);
  if (recusa) return recusa;
  const voltar = '<p><a href="/">Voltar aos postos</a></p>';
  if (!noBrasil(req)) return responder(`A Prefeitura só responde a conexões do Brasil. ${voltar}`, 403);

  await estado.reservarConsulta(true);
  const dados = await consultarPrefeitura(req, env, ctx, estado);
  if (!dados) return responder(`A consulta à Prefeitura falhou. O site mantém os últimos dados. ${voltar}`, 502);
  await guardarCopia(dados); // a página principal precisa abrir já com os dados novos
  return responder(null, 303, { Location: "/" });
}

async function rotaPostos(req, env, ctx, estado) {
  try {
    const dados = await obterDados(req, env, ctx, estado);
    if (dados.unidades) return responder(paginaPostos(dados));
  } catch (erro) {
    console.error(String(erro));
  }
  return responder(paginaIndisponivel(), 502);
}

export default {
  async fetch(req, env, ctx) {
    const { hostname, pathname, search, searchParams } = new URL(req.url);
    if (hostname.startsWith("www.")) return Response.redirect(`https://${hostname.slice(4)}${pathname}${search}`, 301);

    const ip = req.headers.get("CF-Connecting-IP") ?? "";
    const estado = env.ESTADO.getByName("unico");

    if (pathname === "/c" && req.method === "POST") return rotaClique(req, env, ctx, estado, ip);
    if (req.method !== "GET" && req.method !== "HEAD") return responder("Método não permitido", 405);
    if (pathname === "/numeros") return rotaNumeros(req, env, estado, ip, searchParams);
    if (pathname === "/update" && req.method === "GET") return rotaAtualizar(req, env, ctx, estado, ip);
    if (pathname === "/") return rotaPostos(req, env, ctx, estado);
    return responder("Página não encontrada", 404);
  },
};
