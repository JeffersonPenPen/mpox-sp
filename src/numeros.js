import { barra, colunas, linha } from "./graficos.js";
import { situacaoDasDoses, ZONAS } from "./prefeitura.js";

const DIA = 86_400_000;
const MAXIMO_COLUNAS = 62; // acima disso, o gráfico por dia vira por semana
const DIAS_NA_GRADE = 14;
const LINHAS_VISIVEIS = 8;

export const PERIODOS = {
  hoje: { nome: "Hoje", dias: 1 },
  7: { nome: "7 dias", dias: 7 },
  30: { nome: "30 dias", dias: 30 },
  tudo: { nome: "Tudo", dias: null },
};
export const PERIODO_PADRAO = "30";

const ACOES = {
  card: "Abrir uma unidade",
  ordem: "Trocar a ordenação",
  local: "Usar minha localização",
  telefone: "Tocar no telefone",
  mapa: "Abrir no mapa",
  link: "Abrir link importante",
  copiar: "Copiar",
  email: "Enviar por e-mail",
  partilhar: "Compartilhar",
};

const ORDENS = { distancia: "Distância", zona: "Zona", unidade: "Unidade", fila: "Fila" };
const ENTIDADES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };

const escapar = (texto) => String(texto).replace(/[&<>"']/g, (c) => ENTIDADES[c]);
const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1).toLowerCase();
const formatarData = (instante) => new Date(instante)
  .toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const dataBr = (dia) => dia.split("-").reverse().join("/");
const diaMes = (dia) => dataBr(dia).slice(0, 5);
const numero = (n) => n.toLocaleString("pt-BR");
const porcento = (parte) => (parte > 0 && parte < 0.01 ? "<1%" : `${Math.round(parte * 100)}%`);
const somar = (lista, campo) => lista.reduce((soma, item) => soma + (item[campo] ?? 0), 0);
const somarDias = (dia, n) => new Date(Date.parse(dia) + n * DIA).toISOString().slice(0, 10);

const MINUSCULAS = new Set(["Da", "Das", "De", "Do", "Dos", "E"]);
const nomeCurto = (nome) => nome.replace(/^SAE IST AIDS /, "").split(" ")
  .map((palavra) => (/^[IVX]+$/.test(palavra) ? palavra : capitalizar(palavra)))
  .map((palavra, i) => (i && MINUSCULAS.has(palavra) ? palavra.toLowerCase() : palavra)).join(" ");

const nomeComZona = (nome, zona) => `${escapar(nomeCurto(nome))}<small>${escapar(capitalizar(zona))}</small>`;

/** Todos os dias do início ao fim, com zero onde não houve registro, e o total acumulado. */
export function completarDias(porDia, hoje) {
  const registrados = new Map(porDia.map((d) => [d.dia, d]));
  const dias = [];
  let acumulado = 0;
  for (let dia = porDia[0]?.dia ?? hoje; dia <= hoje; dia = somarDias(dia, 1)) {
    const registro = { visita: 0, ...registrados.get(dia), dia };
    acumulado += registro.visita;
    dias.push({ ...registro, acumulado });
  }
  return dias;
}

/** Pontos do gráfico: um por dia ou, em períodos longos, um por semana começando na segunda. */
export function agrupar(dias) {
  if (dias.length <= MAXIMO_COLUNAS) {
    return dias.map((d) => ({ rotulo: diaMes(d.dia), nome: dataBr(d.dia), n: d.visita, acumulado: d.acumulado }));
  }
  const segunda = (dia) => somarDias(dia, -((new Date(dia).getUTCDay() + 6) % 7));
  return [...Map.groupBy(dias, (d) => segunda(d.dia))].map(([inicio, semana]) => ({
    rotulo: diaMes(inicio), nome: `Semana de ${dataBr(inicio)}`, n: somar(semana, "visita"), acumulado: semana.at(-1).acumulado,
  }));
}

function tabela(titulos, linhas, vazio = "Nada registrado ainda.") {
  if (!linhas.length) return `<p>${vazio}</p>`;
  const cabecalho = titulos.map((t) => `<th scope="col">${t}</th>`).join("");
  const corpo = linhas.map((l) => `<tr>${l.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("");
  return `<div class="rolar"><table><thead><tr>${cabecalho}</tr></thead><tbody>${corpo}</tbody></table></div>`;
}

const recolhido = (titulo, conteudo) => `<details><summary>${titulo}</summary>${conteudo}</details>`;
const bloco = (titulo, conteudo, nota = "") =>
  `<section class="bloco"><h2>${titulo}</h2>${nota && `<p class="nota">${nota}</p>`}${conteudo}</section>`;
const cartaoNumero = (rotulo, valor, detalhe = "") =>
  `<div class="numero"><span>${rotulo}</span><strong>${valor}</strong><small>${detalhe}</small></div>`;

/** Lista em barras, da maior para a menor. A base é o que vale 100%. */
function ranking(itens, base, coluna = "%", formatar = porcento) {
  if (!itens.length) return "<p>Nada registrado neste período.</p>";
  const maior = Math.max(1, ...itens.map((item) => item.n));
  const linhas = itens.map(({ nome, n }) => `<tr><th scope="row">${escapar(nome)}</th><td>${barra(n / maior)}</td>
<td>${numero(n)}</td><td>${base ? formatar(n / base) : ""}</td></tr>`);
  const montar = (parte) => `<table class="ranking"><thead><tr><th scope="col"><span class="oculto">Nome</span></th>
<td></td><th scope="col">Total</th><th scope="col">${coluna}</th></tr></thead><tbody>${parte.join("")}</tbody></table>`;
  const resto = linhas.slice(LINHAS_VISIVEIS);
  return montar(linhas.slice(0, LINHAS_VISIVEIS)) + (resto.length ? recolhido(`Ver mais ${resto.length}`, montar(resto)) : "");
}

function pagina(vista, { falhas, consultadoEm, proxima }, corpo) {
  const abas = [["", "Acessos"], ["vacina", "Vacina"]].map(([valor, nome]) =>
    `<a href="/numeros${valor && `?ver=${valor}`}"${valor === vista ? ' aria-current="page"' : ""}>${nome}</a>`);
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Números: mpox.ia.br</title>
<link rel="icon" href="/icone.svg" type="image/svg+xml">
<link rel="stylesheet" href="/numeros.css">
</head>
<body>
<header><h1>Números do mpox.ia.br</h1><a href="/">Ver o site</a></header>
<main>
<nav class="abas" aria-label="Seções">${abas.join("")}</nav>
${falhas ? `<p class="alerta" role="alert">A consulta à Prefeitura falhou ${falhas} ${falhas === 1 ? "vez" : "vezes seguidas"}. O site mostra os últimos dados.</p>` : ""}
${corpo}
<p class="nota">Consulta à Prefeitura: última ${consultadoEm ? `em ${formatarData(consultadoEm)}` : "ainda não feita"}, próxima a partir de ${formatarData(proxima)}.</p>
</main>
</body>
</html>`;
}

function resumo(dias) {
  const total = dias.at(-1).acumulado;
  const recorde = dias.reduce((maior, d) => (d.visita > maior.visita ? d : maior));
  const anteriores = dias.slice(-14, -7);
  return `<section class="destaque">
<div class="total"><span>Total de acessos</span><strong>${numero(total)}</strong><small>desde ${dataBr(dias[0].dia)}</small></div>
<div class="numeros-lado">
${cartaoNumero("Hoje", numero(dias.at(-1).visita), dias.length > 1 ? `ontem: ${numero(dias.at(-2).visita)}` : "")}
${cartaoNumero("Últimos 7 dias", numero(somar(dias.slice(-7), "visita")),
    anteriores.length === 7 ? `7 dias anteriores: ${numero(somar(anteriores, "visita"))}` : "")}
${cartaoNumero("Média por dia", numero(Math.round(total / dias.length)), "desde o início")}
${cartaoNumero("Melhor dia", numero(recorde.visita), dataBr(recorde.dia))}
</div></section>`;
}

const tabelaDias = (dias) => recolhido("Ver em tabela", tabela(
  ["Dia", "Acessos", "Total acumulado", "Unidades abertas", "Telefone", "Mapa"],
  [...dias].reverse().map((d) => [dataBr(d.dia), ...["visita", "acumulado", "card", "telefone", "mapa"].map((c) => numero(d[c] ?? 0))]),
));

export function paginaAcessos({ periodo, hoje, desde, porDia, detalhes, ...consulta }) {
  const todos = completarDias(porDia, hoje);
  const dias = todos.filter((d) => d.dia >= desde);
  const de = (tipo) => detalhes.filter((d) => d.tipo === tipo).map(({ nome, n }) => ({ nome, n }));
  const listar = (tipo) => {
    const itens = de(tipo);
    return ranking(itens, somar(itens, "n"));
  };

  const porHora = new Map(de("hora").map(({ nome, n }) => [Number(nome), n]));
  const horas = Array.from({ length: 24 }, (_, h) => ({ rotulo: `${h}h`, nome: `${h}h`, n: porHora.get(h) ?? 0 }));
  const acessos = somar(dias, "visita");
  const acoes = Object.entries(ACOES).map(([evento, nome]) => ({ nome, n: somar(dias, evento) }))
    .filter((acao) => acao.n).sort((a, b) => b.n - a.n);
  const ordens = de("ordem").map(({ nome, n }) => ({ nome: ORDENS[nome] ?? nome, n }));
  const unidades = de("card").map(({ nome, n }) => ({ nome: nomeCurto(nome), n }));
  const pontos = agrupar(dias);
  const porSemana = dias.length > MAXIMO_COLUNAS;
  const filtros = Object.entries(PERIODOS).sort(([, a], [, b]) => (a.dias ?? Infinity) - (b.dias ?? Infinity))
    .map(([valor, { nome }]) => `<a href="/numeros?periodo=${valor}"${valor === periodo ? ' aria-current="true"' : ""}>${nome}</a>`);

  return pagina("", consulta, `${resumo(todos)}
${bloco("Total acumulado", linha("Total de acessos acumulado desde o início",
    agrupar(todos).map((p) => ({ ...p, n: p.acumulado }))))}
<nav class="filtros" aria-label="Período"><span>Período dos dados abaixo</span>${filtros.join("")}</nav>
${periodo === "hoje" ? "" : bloco(porSemana ? "Acessos por semana" : "Acessos por dia",
    colunas(`Acessos por ${porSemana ? "semana" : "dia"}`, pontos) + tabelaDias(dias))}
${bloco("Acessos por hora do dia", colunas("Acessos por hora do dia, em Brasília", horas)
    + recolhido("Ver em tabela", tabela(["Hora", "Acessos"], horas.map((h) => [h.nome, numero(h.n)]))))}
<div class="dupla">
${bloco("De onde vieram", listar("origem"))}
${bloco("Aparelho", listar("aparelho"))}
${bloco("Lugar aproximado", listar("lugar"), "Acessos de fora do Brasil podem incluir robôs.")}
${bloco("Unidades mais procuradas", ranking(unidades, somar(unidades, "n")))}
${bloco("O que fazem na página", ranking(acoes, acessos, "Por 100 acessos", (parte) => numero(Math.round(parte * 100))))}
${bloco("Ordenação escolhida", ranking(ordens, somar(ordens, "n")))}
</div>
<p class="nota">Acesso é cada abertura da página: a mesma pessoa pode contar mais de uma vez. Origem, lugar e aparelho são contados desde 25/12/2026; hora, unidades e ordenação, desde 26/12/2026.</p>
<p><a href="/numeros?baixar=csv">Baixar todos os números (CSV)</a></p>`);
}

const MARCAS = { com: "Tinha", sem: "Aberta, sem a dose", incerta: "Tinha vacina, dose não registrada", fechada: "Não abriu" };
const SEM_REGISTRO = "<p>Nada registrado ainda.</p>";

function estadoNoDia(registro, dose) {
  if (!registro) return "fechada";
  if (registro[`com${dose}`]) return "com";
  return registro[`sabe${dose}`] < registro.consultas ? "incerta" : "sem";
}

const quandoCurto = (instante) => formatarData(instante).replace(/\/\d{4},/, "");

function gradeVacina(porDia, dose, temAgora) {
  const dias = [...new Set(porDia.map((l) => l.dia))].slice(-DIAS_NA_GRADE).reverse();
  const unidades = [...Map.groupBy(porDia, (l) => l.cnes).values()]
    .sort((a, b) => ZONAS.indexOf(a[0].zona) - ZONAS.indexOf(b[0].zona) || a[0].nome.localeCompare(b[0].nome));
  const linhas = unidades.map((registros) => {
    const { cnes, nome, zona } = registros[0];
    const estados = dias.map((dia) => {
      if (dia < registros[0].dia) return "<td></td>"; // ainda não estava na lista
      const estado = estadoNoDia(registros.find((r) => r.dia === dia), dose);
      return `<td><span class="quadrado ${estado}" title="${dataBr(dia)}: ${MARCAS[estado]}"><span class="oculto">${MARCAS[estado]}</span></span></td>`;
    });
    const sabidos = registros.map((r) => estadoNoDia(r, dose)).filter((estado) => estado !== "incerta");
    const consultas = somar(registros, `sabe${dose}`);
    return `<tr><th scope="row">${nomeComZona(nome, zona)}</th>
<td>${temAgora.has(cnes) ? "<b>Sim</b>" : "Não"}</td>${estados.join("")}
<td>${sabidos.filter((estado) => estado === "com").length} de ${sabidos.length}</td>
<td>${consultas ? porcento(somar(registros, `com${dose}`) / consultas) : ""}</td></tr>`;
  });
  const legenda = Object.entries(MARCAS).map(([estado, nome]) => `<span><i class="quadrado ${estado}"></i>${nome}</span>`);
  return `<p class="legenda-grade">${legenda.join("")}</p>
<div class="rolar"><table class="grade-vacina"><thead><tr><th scope="col">Unidade</th><th scope="col">Tem agora</th>
${dias.map((dia) => `<th scope="col">${diaMes(dia)}</th>`).join("")}
<th scope="col">Dias com a dose</th><th scope="col">Consultas com a dose</th></tr></thead><tbody>${linhas.join("")}</tbody></table></div>`;
}

/** Só dias em que se sabe a situação da dose em todas as unidades: contar os outros daria um número baixo demais. */
function graficoDaDose(porDia, dose) {
  const comDose = (lista) => lista.filter((l) => l[`com${dose}`]).length;
  const dias = [...Map.groupBy(porDia, (l) => l.dia)]
    .filter(([, doDia]) => doDia.every((l) => estadoNoDia(l, dose) !== "incerta"));
  if (!dias.length) return SEM_REGISTRO;
  const contar = (lista) => (lista.length ? `${comDose(lista)} de ${lista.length}` : "Não abriu");
  const pontos = dias.slice(-MAXIMO_COLUNAS).map(([dia, doDia]) => ({ rotulo: diaMes(dia), nome: dataBr(dia), n: comDose(doDia) }));
  const linhas = dias.reverse().map(([dia, doDia]) =>
    [dataBr(dia), ...ZONAS.map((zona) => contar(doDia.filter((l) => l.zona === zona))), contar(doDia)]);
  return colunas(`Unidades que tiveram a ${dose}ª dose em cada dia`, pontos, "unidades")
    + recolhido("Ver por zona, em tabela", tabela(["Dia", ...ZONAS.map(capitalizar), "Cidade"], linhas));
}

function tabelaMudancas(mudancas) {
  const titulos = ["Quando", "Unidade", "O que mudou"];
  const linhas = mudancas.map(({ quando, nome, zona, tem }) =>
    [quandoCurto(quando), nomeComZona(nome, zona), tem ? "<b>Apareceu</b>" : "Acabou"]);
  return tabela(titulos, linhas.slice(0, 10), "Nenhuma mudança registrada.")
    + (linhas.length > 10 ? recolhido(`Ver mais ${linhas.length - 10}`, tabela(titulos, linhas.slice(10))) : "");
}

function secaoDaDose(dose, { unidades, porDia, mudancas, ondeTeve }) {
  const temAgora = new Set(unidades.filter((u) => situacaoDasDoses(u)[dose - 1]).map((u) => u.cnes));
  const onde = ondeTeve.filter((l) => l.dose === dose).map((l) =>
    [nomeComZona(l.nome, l.zona), quandoCurto(l.primeira_vez), quandoCurto(l.ultima_vez), numero(l.dias)]);
  return `<h2 class="titulo-dose">${dose}ª dose</h2>
<div class="dupla">
${bloco(`Onde já teve ${dose}ª dose`, tabela(["Unidade", "Primeiro registro", "Último registro", "Dias"], onde, "Nenhuma unidade até agora."))}
${bloco(`Entradas e saídas da ${dose}ª dose`, tabelaMudancas(mudancas.filter((m) => m.dose === dose)))}
</div>
${bloco(`${dose}ª dose por unidade e por dia`, porDia.length ? gradeVacina(porDia, dose, temAgora) : SEM_REGISTRO,
    `Últimos ${DIAS_NA_GRADE} dias em que alguma unidade abriu, do mais recente para o mais antigo. As contas deixam de fora os dias e consultas sem a dose registrada.`)}
${bloco(`Unidades com ${dose}ª dose por dia`, graficoDaDose(porDia, dose),
    "Unidades que tiveram a dose em algum momento do dia. Dias sem a dose registrada em todas as unidades não aparecem.")}`;
}

export function paginaVacina({ ultimasFalhas, ...dados }) {
  const { unidades, mudancas } = dados;
  const contar = (lista, dose) => lista.filter((u) => situacaoDasDoses(u)[dose - 1]).length;
  const zonas = ZONAS.map((zona) => [zona, unidades.filter((u) => u.zona === zona)]);
  const semDose = mudancas.filter((m) => m.dose === 0);

  return pagina("vacina", dados, `<section class="destaque">
${[1, 2].map((dose) => `<div class="total"><span>${dose}ª dose agora</span><strong>${contar(unidades, dose)}</strong><small>de ${unidades.length} unidades na lista</small></div>`).join("\n")}
</section>
${bloco("Agora, por zona", tabela(["Zona", "1ª dose", "2ª dose", "Unidades na lista"],
    zonas.map(([zona, lista]) => [capitalizar(zona), contar(lista, 1), contar(lista, 2), lista.length])))}
<p class="nota">A dose é registrada desde 29/12/2026. Em 24/12/2026, início do histórico, a Prefeitura só listava a 1ª dose; esse dia conta como o último em que as unidades abriram. Em 28/12/2026 só se sabe que havia vacina, não qual dose.</p>
${secaoDaDose(1, dados)}
${secaoDaDose(2, dados)}
<h2 class="titulo-dose">Outros registros</h2>
${semDose.length ? bloco("Entradas e saídas sem a dose registrada", tabelaMudancas(semDose), "A vacina entrou ou saiu, mas não dá para saber qual dose.") : ""}
${bloco("Falhas na consulta à Prefeitura", tabela(["Quando", "Motivo"],
    ultimasFalhas.map((f) => [formatarData(f.quando), escapar(f.motivo)]), "Nenhuma falha registrada."))}`);
}

/** Tudo o que os contadores guardam. O BOM e o ponto e vírgula fazem o Excel em português abrir certo. */
export function csvNumeros(linhas) {
  const celula = (valor) => `"${String(valor).replaceAll('"', '""')}"`;
  return "\uFEFF" + [["dia", "tipo", "valor", "total"], ...linhas.map((l) => [l.dia, l.tipo, l.valor, l.n])]
    .map((linha) => linha.map(celula).join(";")).join("\r\n") + "\r\n";
}
