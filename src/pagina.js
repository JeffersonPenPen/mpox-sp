import { cadastroDe, ehNova, ruaDe } from "./cadastro.js";
import { estaFechada, proximaConsulta, ZONAS } from "./prefeitura.js";

const TITULO = "POSTOS DE VACINAÇÃO MPOX";
const TITULO_BUSCA = "Vacina mpox em São Paulo: postos com doses disponíveis";
const DESCRICAO = "Veja quais postos de São Paulo têm vacina contra a mpox (varíola dos macacos), " +
  "com endereço, telefone, horário, fila e distância. Dados da Prefeitura.";
const BUSCA = `<meta name="description" content="${DESCRICAO}">
<link rel="canonical" href="https://mpox.ia.br/">
<meta property="og:type" content="website">
<meta property="og:locale" content="pt_BR">
<meta property="og:url" content="https://mpox.ia.br/">
<meta property="og:title" content="${TITULO_BUSCA}">
<meta property="og:description" content="${DESCRICAO}">
<meta property="og:image" content="https://mpox.ia.br/icone.png">`;
const FILAS = { "SEM FILA": 0, "FILA PEQUENA": 1, "FILA MÉDIA": 2, "FILA GRANDE": 3 };
const DISPONIBILIDADE = { 0: "Indisponível", 1: "Disponível" };
const ORDENS = [["distancia", "Distância"], ["zona", "Zona"], ["unidade", "Unidade"], ["fila", "Fila"]];
const EVENTOS = {
  visita: "Aberturas da página",
  card: "Cliques em unidades",
  telefone: "Cliques no telefone",
  mapa: "Cliques no mapa",
  link: "Cliques nos links importantes",
  copiar: "Copiar",
  email: "Enviar por e-mail",
  partilhar: "Compartilhar",
  ordem: "Trocas de ordenação",
  local: "Usar minha localização",
  consulta: "Consultas à Prefeitura",
};
const LINKS = [
  ["O que é mpox, sintomas e quem pode se vacinar (Ministério da Saúde)",
    "https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/m/mpox"],
  ["Perguntas frequentes (Ministério da Saúde)",
    "https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/m/mpox/faq"],
  ["Prevenção e cuidados, folheto em PDF (Ministério da Saúde)",
    "https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/m/mpox/publicacoes/prevencao-e-o-melhor-cuidado.pdf"],
  ["Orientações de dezembro de 2026 e critérios de vacinação (Ministério da Saúde)",
    "https://www.gov.br/saude/pt-br/assuntos/noticias/2026/dezembro/mpox-ministerio-da-saude-reforca-prevencao-e-assistencia-para-festas-de-fim-de-ano-e-carnaval"],
  ["Vacinação contra a mpox na cidade (Prefeitura de São Paulo)",
    "https://prefeitura.sp.gov.br/web/saude/w/vacina%C3%A7%C3%A3o-contra-a-mpox"],
  ["De Olho na Fila (Prefeitura de São Paulo)",
    "https://deolhonafila.prefeitura.sp.gov.br/"],
];

const ILUSTRACAO = `<div class="arte">
  <p>A gente cuida da gente.</p>
  <svg viewBox="0 0 336 160" aria-hidden="true">
    <g><circle cx="32" cy="32" r="11" fill="#00a8e8"/><path d="M8 170V80a24 24 0 0 1 48 0V170" fill="none" stroke="#00a8e8" stroke-width="15"/></g>
    <g><circle cx="82" cy="60" r="13" fill="#5446ee"/><path d="M36 170V132a46 46 0 0 1 92 0V170" fill="none" stroke="#5446ee" stroke-width="15"/></g>
    <g><circle cx="136" cy="13" r="12" fill="#1788ff"/><path d="M108 170V66a28 28 0 0 1 56 0V170" fill="none" stroke="#1788ff" stroke-width="15"/></g>
    <g><circle cx="190" cy="82" r="11" fill="#00b0c4"/><path d="M146 170V150a44 44 0 0 1 88 0V170" fill="none" stroke="#00b0c4" stroke-width="15"/></g>
    <g><circle cx="257" cy="21" r="14" fill="#2456f0"/><path d="M211 170V94a46 46 0 0 1 92 0V170" fill="none" stroke="#2456f0" stroke-width="15"/></g>
    <g><circle cx="306" cy="49" r="10" fill="#00aee6"/><path d="M284 170V94a22 22 0 0 1 44 0V170" fill="none" stroke="#00aee6" stroke-width="15"/></g>
  </svg>
</div>`;

const ENTIDADES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };
const escapar = (texto) => String(texto).replace(/[&<>"']/g, (c) => ENTIDADES[c]);
const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1).toLowerCase();
const contarUnidades = (n) => `${n} unidade${n === 1 ? "" : "s"}`;
const formatarData = (instante) => new Date(instante)
  .toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

function moldura({ titulo, tituloAba = titulo, topo = "", ilustracao = "", corpo, cabeca = "" }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${tituloAba}</title>
<link rel="icon" href="/icone.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icone.png">
<link rel="preload" href="/gabarito.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/estilo.css">
${cabeca}
</head>
<body>
<header><div class="miolo"><div><h1>${titulo}</h1>${topo}</div>${ilustracao}</div></header>
<main class="miolo">${corpo}</main>
<footer><div class="miolo">
<p>Disponibilidade das vacinas: dados do De Olho na Fila, da Prefeitura de São Paulo. Site independente, sem vínculo com a Prefeitura.</p>
<p>Criado por <a href="https://github.com/JeffersonPenPen" target="_blank" rel="noopener">Jefferson Melo</a> - <a href="mailto:contato@mpox.ia.br">contato@mpox.ia.br</a></p>
<nav aria-label="Informações legais"><a href="/privacidade" target="_blank" rel="noopener">Política de privacidade</a><a href="/aviso-legal" target="_blank" rel="noopener">Aviso legal e fontes</a></nav>
</div></footer>
</body>
</html>`;
}

const NOTAS = `<section class="notas">
<p class="ligue">Ligue antes de ir: confirme estoque, dose, público atendido e funcionamento em feriados.</p>
<h2>LINKS IMPORTANTES</h2>
<ul>${LINKS.map(([texto, url]) => `<li><a href="${url}" target="_blank" rel="noopener">${texto}</a></li>`).join("")}</ul>
</section>`;

function situacao({ fila, temVacina }) {
  const fechada = estaFechada({ fila });
  const texto = fechada ? "Fora do horário" : escapar(capitalizar(fila));
  if (!temVacina) return `<span>${texto}</span>`;
  return fechada ? `<b class="fechada">${texto}</b>` : `<b>${texto}</b>`;
}

function dataCurta(informadoEm) {
  const partes = informadoEm.match(/^(\d\d\/\d\d)\/\d{4} (\d\d):(\d\d)/);
  if (!partes) return "";
  const [, dia, hora, minuto] = partes;
  return `<span class="linha"><span>Informado em ${dia}, ${hora}h${minuto}</span></span>`;
}

function cartao(unidade, i, extras) {
  const { nome, zona, distrito, endereco, fila, informadoEm, mpox, temVacina, cnes } = unidade;
  const { lat, lon, telefone, horario } = cadastroDe(cnes, extras);
  const destino = encodeURIComponent(`${nome}, ${ruaDe(endereco)}, ${distrito}, São Paulo`);
  const posicao = lat === null ? "" : ` data-lat="${lat}" data-lon="${lon}"`;
  const contato = telefone && `<dt>Telefone (CNES)</dt><dd><a href="tel:${telefone.replace(/\D/g, "")}">${escapar(telefone)}</a></dd>`;
  const vacinas = mpox.map((v) => `<dt>${escapar(v.nome)}</dt><dd>${DISPONIBILIDADE[v.disponibilidade] ?? "Não ofertada"}</dd>`).join("");
  const nomeZona = escapar(capitalizar(zona));

  return `<li class="card ${temVacina ? "tem" : "sem"} z-${nomeZona.toLowerCase()}" data-cnes="${escapar(cnes)}" data-zona="${nomeZona}" data-fila="${FILAS[fila] ?? 4}"${posicao}>
<button type="button" aria-expanded="false" aria-controls="d${i}">
<strong>${escapar(nome)}</strong>
<span class="linha"><span><i class="cor" aria-hidden="true"></i>${nomeZona}, ${escapar(distrito)}</span></span>
<span class="linha"><span>${temVacina ? "Disponível" : "Sem vacina"}</span><b class="dist"></b></span>
<span class="linha">${situacao(unidade)}${ehNova(cnes) ? "<b>Nova na lista</b>" : ""}</span>
${dataCurta(informadoEm)}
</button>
<div class="detalhe" id="d${i}"><dl>
<dt>Endereço</dt><dd>${escapar(endereco)}</dd>
<dt>Atendimento</dt><dd>${escapar(horario)}</dd>${contato}${vacinas}
<dt>Informado pela unidade em</dt><dd>${escapar(informadoEm)}</dd></dl>
<a href="https://www.google.com/maps/search/?api=1&amp;query=${destino}" target="_blank" rel="noopener">Abrir no mapa</a></div>
</li>`;
}

export function paginaPostos({ unidades, consultadoEm, extras }) {
  const novas = unidades.filter((u) => ehNova(u.cnes)).map((u) => u.nome);
  const ordens = ORDENS.map(([valor, rotulo], i) =>
    `<label><input type="radio" name="ordem" value="${valor}"${i ? "" : " checked"}><span>${rotulo}</span></label>`);
  const legenda = ZONAS.map((z) =>
    `<span class="z-${z.toLowerCase()}"><i class="cor" aria-hidden="true"></i>${capitalizar(z)}</span>`);

  return moldura({
    titulo: TITULO,
    ilustracao: ILUSTRACAO,
    tituloAba: TITULO_BUSCA,
    cabeca: `${BUSCA}\n<script src="/pagina.js" defer></script>`,
    topo: `<p class="so-largo">Onde se vacinar: <b>${contarUnidades(unidades.length)}</b></p>
<p>Doses disponíveis: <b>${contarUnidades(unidades.filter((u) => u.temVacina).length)}</b></p>
${novas.length ? `<p>Novas na lista: <b>${escapar(novas.join(", "))}</b></p>` : ""}
<p class="hora">Última atualização: ${formatarData(consultadoEm).replace(", ", " às ")}</p>`,
    corpo: `<p id="velho" role="alert" data-quando="${consultadoEm}" data-limite="${proximaConsulta(consultadoEm, unidades) + 3_600_000}" hidden></p>
<div class="barra">
<fieldset><legend><span class="so-largo">Organizar por</span><span class="so-estreito">CONSULTAR POR</span></legend>${ordens.join("")}</fieldset>
<button id="local" type="button">Usar minha localização</button>
<button id="selecionar" type="button" aria-pressed="false">Selecionar</button>
</div>
<p id="aviso" role="status"></p>
<div class="legenda">${legenda.join("")}</div>
<div id="cards"><ul class="grade">${unidades.map((u, i) => cartao(u, i, extras)).join("")}</ul></div>
<div id="acoes" hidden>
<span role="status"></span>
<button id="copiar" class="enviar" type="button">Copiar</button>
<button id="email" class="enviar" type="button">Enviar por e-mail</button>
<button id="partilhar" class="enviar" type="button">Compartilhar</button>
<button id="cancelar" type="button">Cancelar</button>
</div>
${NOTAS}`,
  });
}

export const paginaIndisponivel = () => moldura({
  titulo: TITULO,
  topo: "<p>A consulta falhou. Não dá para saber a disponibilidade agora.</p>",
  corpo: `<p><a class="recarregar" href="/">Tentar de novo</a></p>${NOTAS}`,
});

const dataBr = (dia) => dia.split("-").reverse().join("/");
const porcento = (parte) => `${Math.round(parte * 100)}%`;

function tabela(titulos, linhas, vazio = "Nada registrado ainda.") {
  if (!linhas.length) return `<p>${vazio}</p>`;
  const celulas = (marca, valores) => `<tr>${valores.map((v) => `<${marca}>${v}</${marca}>`).join("")}</tr>`;
  return `<div class="rolar"><table>${celulas("th", titulos)}${linhas.map((l) => celulas("td", l)).join("")}</table></div>`;
}

const tabelaVisitas = (titulo, linhas) => `<h2>${titulo}</h2>
${tabela(["", "Hoje", "7 dias", "Total"], linhas.map(({ valor, hoje, semana, total }) => [escapar(valor), hoje, semana, total]))}`;

/** Barras em SVG puro: a política de segurança do site não aceita estilo embutido. */
function barras(descricao, pontos) {
  const altura = 120;
  const passo = Math.min(48, Math.floor(690 / pontos.length));
  const largura = Math.min(24, passo - 4);
  const maximo = Math.max(1, ...pontos.map((p) => p.n));
  const pulo = Math.ceil(40 / passo); // rótulos do eixo sem encostar um no outro
  const colunas = pontos.map(({ rotulo, nome, n }, i) => {
    const meio = i * passo + passo / 2;
    const h = n ? Math.max(3, Math.round(n / maximo * altura)) : 0;
    const x = meio - largura / 2;
    const r = Math.min(4, h);
    const barra = h && `<path d="M${x} ${20 + altura}v${r - h}q0 ${-r} ${r} ${-r}h${largura - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`;
    const valor = n && (n === maximo || i === pontos.length - 1) ? `<text x="${meio}" y="${14 + altura - h}">${n}</text>` : "";
    const eixo = (pontos.length - 1 - i) % pulo ? "" : `<text x="${meio}" y="${altura + 38}">${rotulo}</text>`;
    return `<g><title>${nome}: ${n}</title><rect x="${i * passo}" width="${passo}" height="${altura + 20}"/>${barra || ""}${valor}${eixo}</g>`;
  });
  const total = pontos.length * passo;
  return `<div class="rolar"><svg class="barras" role="img" aria-label="${descricao}" width="${total + 8}" height="${altura + 44}">
${colunas.join("")}<line x2="${total}" y1="${altura + 20.5}" y2="${altura + 20.5}"/></svg></div>`;
}

function tabelaZonas(linhas) {
  const dias = Map.groupBy(linhas, (l) => l.dia);
  const zonas = ZONAS.filter((z) => linhas.some((l) => l.zona === z));
  return tabela(["Dia", ...zonas.map(capitalizar), "Cidade"], [...dias].map(([dia, doDia]) => {
    const de = (lista) => (lista.length
      ? `${lista.reduce((s, l) => s + l.com, 0)} de ${lista.reduce((s, l) => s + l.abertas, 0)}` : "fechada");
    return [dataBr(dia), ...zonas.map((z) => de(doDia.filter((l) => l.zona === z))), de(doDia)];
  }));
}

export function paginaNumeros(numeros) {
  const { hoje, semana, total, porDia, horas, ordens, procuradas, origens, lugares, aparelhos } = numeros;
  const { consultadoEm, proxima, falhas, ultimasFalhas, comVacinaAgora, vacinaPorUnidade, mudancas, vacinaPorZona } = numeros;

  const dias = [...porDia].reverse()
    .map(({ dia, visita = 0 }) => ({ rotulo: dataBr(dia).slice(0, 5), nome: dataBr(dia), n: visita }));
  const porHora = Array.from({ length: 24 }, (_, h) => ({
    rotulo: `${h}h`, nome: `${h}h`, n: horas.find((l) => Number(l.valor) === h)?.total ?? 0,
  }));
  const uso = Object.entries(EVENTOS).map(([evento, rotulo]) => [
    rotulo, ...[hoje, semana, total].map((soma) => soma[evento] ?? 0),
    evento === "visita" || evento === "consulta" || !total.visita ? ""
      : Math.round((total[evento] ?? 0) / total.visita * 100),
  ]);
  const unidades = vacinaPorUnidade.map(({ cnes, nome, zona, dias, diasAberta, parte }) => {
    const datas = dias.split(",").sort().reverse().map(dataBr);
    const resto = datas.length > 10 ? ` e mais ${datas.length - 10}` : "";
    return [escapar(nome), escapar(capitalizar(zona)), comVacinaAgora.includes(cnes) ? "Sim" : "Não",
      `${datas.length} de ${diasAberta}`, porcento(parte), datas.slice(0, 10).join(", ") + resto];
  });

  return moldura({
    titulo: "Números",
    cabeca: '<meta name="robots" content="noindex">',
    corpo: `<div class="texto numeros">
<p><a href="/">Voltar aos postos</a></p>
<h2>Aberturas por dia</h2>
${dias.length ? barras("Aberturas da página por dia, também na tabela Dia a dia", dias) : "<p>Nada registrado ainda.</p>"}
<h2>Onde já teve vacina</h2>
<p>Só contam os dias em que a unidade abriu. 24/12/2026, início do histórico, conta como o último dia em que abriram.</p>
${tabela(["Unidade", "Zona", "Tem agora", "Dias com vacina", "Consultas com vacina", "Datas"], unidades)}
<h2>Entradas e saídas da vacina</h2>
${tabela(["Quando", "Unidade", "Zona", "O que mudou"], mudancas.map(({ quando, nome, zona, disponivel }) =>
    [formatarData(quando), escapar(nome), escapar(capitalizar(zona)), disponivel ? "Apareceu" : "Acabou"]),
  "Nenhuma mudança desde 24/12/2026.")}
<h2>Unidades com vacina por zona</h2>
<p>Unidades com vacina, entre as que abriram no dia.</p>
${tabelaZonas(vacinaPorZona)}
<h2>Uso da página</h2>
${tabela(["", "Hoje", "7 dias", "Total", "A cada 100 aberturas"], uso)}
<h2>Unidades mais procuradas</h2>
${tabela(["Unidade", "Cliques", "Telefone", "Mapa"], procuradas.map((u) => [escapar(u.nome), u.card, u.telefone, u.mapa]))}
${tabelaVisitas("Ordenação escolhida", ordens.map((l) => ({ ...l, valor: Object.fromEntries(ORDENS)[l.valor] })))}
<h2>Horário das aberturas</h2>
${horas.length ? barras("Aberturas da página por hora do dia, em Brasília", porHora) : "<p>Nada registrado ainda.</p>"}
${tabelaVisitas("De onde vieram", origens)}
${tabelaVisitas("Lugar aproximado", lugares)}
${tabelaVisitas("Aparelho", aparelhos)}
<p>Origem, lugar e aparelho são contados desde 25/12/2026; horário, unidades mais procuradas, ordenação, localização e lista de falhas, desde 26/12/2026.</p>
<h2>Consulta à Prefeitura</h2>
<p>Última: ${consultadoEm ? formatarData(consultadoEm) : "nenhuma"}. Próxima: a partir de ${formatarData(proxima)}. Falhas seguidas: ${falhas}.</p>
${tabela(["Falha em", "Motivo"], ultimasFalhas.map((f) => [formatarData(f.quando), escapar(f.motivo)]), "Nenhuma falha registrada.")}
<h2>Dia a dia</h2>
${tabela(["Dia", "Aberturas da página", "Cliques em unidades", "Telefone", "Mapa", "Consultas"], porDia.map((d) =>
    [dataBr(d.dia), ...["visita", "card", "telefone", "mapa", "consulta"].map((evento) => d[evento] ?? 0)]))}
</div>`,
  });
}
