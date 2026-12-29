/** Gráficos em SVG puro: a política de segurança do site não aceita estilo embutido nem script de fora. */

const TOPO = 34; // espaço do valor lido ao passar o mouse ou tocar
const ALTURA = 170;
const BASE = TOPO + ALTURA;

/** Marcas do eixo em números redondos, de zero até cobrir o maior valor. */
export function escala(maximo) {
  let passo = 1;
  for (let i = 0; passo * 4 < maximo; i++) passo = [1, 2, 5][i % 3] * 10 ** Math.floor(i / 3);
  const marcas = Math.max(1, Math.ceil(maximo / passo));
  return Array.from({ length: marcas + 1 }, (_, i) => i * passo);
}

const numero = (n) => n.toLocaleString("pt-BR");

/** Só o que é igual nos dois gráficos: grade, rótulos dos eixos e a faixa invisível que mostra o valor. */
function quadro({ descricao, pontos, unidade, desenho, marcas }) {
  const teto = marcas.at(-1);
  const largura = 100 / pontos.length;
  const pulo = Math.ceil(pontos.length / 6);
  const grade = marcas.map((marca) => {
    const y = BASE - marca / teto * ALTURA;
    return `<line x1="0" x2="100%" y1="${y}" y2="${y}"/><text class="marca" x="-8" y="${y + 4}">${numero(marca)}</text>`;
  });
  const faixas = pontos.map(({ rotulo, nome, n }, i) => {
    const eixo = (pontos.length - 1 - i) % pulo ? "" : `<text class="eixo" x="${(i + 0.5) * largura}%" y="${BASE + 20}">${rotulo}</text>`;
    return `<g class="faixa" tabindex="0" role="img" aria-label="${nome}: ${numero(n)} ${unidade}">
<rect x="${i * largura}%" y="0" width="${largura}%" height="${BASE}"/>
<text class="lido" x="100%" y="16">${nome}: ${numero(n)}</text></g>${eixo}`;
  });
  return `<div class="grafico"><svg role="group" aria-label="${descricao}" width="100%" height="${BASE + 28}">
${grade.join("")}${desenho}${faixas.join("")}</svg></div>`;
}

const densidade = (total) => (total <= 12 ? "poucas" : total <= 31 ? "medias" : "muitas");

export function colunas(descricao, pontos, unidade = "acessos") {
  const maximo = Math.max(1, ...pontos.map((p) => p.n));
  const marcas = escala(maximo);
  const teto = marcas.at(-1);
  const largura = 100 / pontos.length;
  const maior = pontos.findIndex((p) => p.n === maximo);
  // O svg interno corta a parte de baixo: só a ponta da coluna fica arredondada.
  const formas = pontos.map(({ n }, i) => {
    if (!n) return "";
    const h = Math.max(3, n / teto * ALTURA);
    return `<rect class="coluna" x="${(i + 0.5) * largura}%" y="${BASE - h}" height="${h + 4}" rx="4"/>`;
  });
  const valores = pontos.map(({ n }, i) => (n && (i === maior || i === pontos.length - 1)
    ? `<text class="valor" x="${(i + 0.5) * largura}%" y="${BASE - n / teto * ALTURA - 6}">${numero(n)}</text>` : ""));
  return quadro({
    descricao, pontos, unidade, marcas,
    desenho: `<svg class="${densidade(pontos.length)}" width="100%" height="${BASE}">${formas.join("")}</svg>${valores.join("")}`,
  });
}

export function linha(descricao, pontos, unidade = "acessos") {
  const marcas = escala(Math.max(1, ...pontos.map((p) => p.n)));
  const teto = marcas.at(-1);
  const x = (i) => (i + 0.5) / pontos.length * 100;
  const y = (n) => 100 - n / teto * 100;
  const caminho = pontos.map((p, i) => `${x(i)},${y(p.n)}`).join(" ");
  const fim = pontos.length - 1;
  return quadro({
    descricao, pontos, unidade, marcas,
    desenho: `<svg y="${TOPO}" width="100%" height="${ALTURA}" viewBox="0 0 100 100" preserveAspectRatio="none">
<polygon class="area" points="${x(0)},100 ${caminho} ${x(fim)},100"/><polyline class="traco" points="${caminho}"/></svg>
<circle class="ponta" cx="${x(fim)}%" cy="${BASE - pontos[fim].n / teto * ALTURA}" r="5"/>`,
  });
}

/** Barra horizontal de uma linha de tabela; o número fica escrito ao lado. */
export const barra = (parte) =>
  `<svg class="barra-h" width="100%" height="12" aria-hidden="true"><rect width="${Math.max(parte * 100, 0.5)}%" height="12" rx="4"/></svg>`;
