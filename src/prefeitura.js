export const API = "https://deolhonafila-api.smsprefeiturasp.com.br/api/dados";
export const ZONAS = ["CENTRO", "NORTE", "SUL", "LESTE", "OESTE"];

const HORA = 3_600_000;
const INTERVALO = HORA / 4;
const ATRASO = HORA / 60; // boa parte dos postos informa no minuto seguinte à hora cheia (7:01, 19:01)
const ABERTURA = 7;

export const estaFechada = ({ fila }) => fila.startsWith("FORA DO HOR");

/** Recua para :01, :16, :31 ou :46, os horários em que o Mac mini abre o site. */
export const naMarca = (instante) => Math.floor((instante - ATRASO) / INTERVALO) * INTERVALO + ATRASO;

/** A cada 15 minutos com postos abertos; com todos fechados, a cada 3 horas, sem passar das 7h01 (horário de Brasília). */
export function proximaConsulta(agora, unidades) {
  const local = new Date(agora - 3 * HORA);
  const hora = local.getUTCHours();
  const diaUtil = local.getUTCDay() % 6 !== 0;
  // De manhã a origem pode demorar a marcar a abertura; tudo fechado às 10h é feriado.
  const abrindo = diaUtil && hora >= ABERTURA && hora < 10;
  if (abrindo || !unidades.every(estaFechada)) return naMarca(agora + INTERVALO);
  local.setUTCHours(ABERTURA + (hora >= ABERTURA ? 24 : 0), 0, 0, 0);
  return Math.min(naMarca(agora + 3 * HORA), local.getTime() + 3 * HORA + ATRASO);
}

const posicao = (zona) => (ZONAS.indexOf(zona) + 1) || ZONAS.length + 1;
const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** "MPOX - 1ª DOSE - SERVIÇOS…" devolve 1; rótulo sem número devolve undefined. */
export const numeroDaDose = (nome) => Number(nome.match(/(\d)\s*[ªºa°]?\s*DOSE/i)?.[1]) || undefined;

/** Se há 1ª e 2ª dose: 1, 0 ou null (há vacina, mas o rótulo não diz a dose). */
export function situacaoDasDoses({ mpox }) {
  const disponiveis = mpox.filter((v) => v.disponibilidade === 1).map((v) => numeroDaDose(v.nome));
  return [1, 2].map((dose) => (disponiveis.includes(dose) ? 1 : disponiveis.includes(undefined) ? null : 0));
}

export function extrairUnidades(dados) {
  if (!Array.isArray(dados) || !dados.length) throw new Error("a API não devolveu nenhuma unidade");

  const unidades = [];
  for (const u of dados) {
    // A API manda as vacinas como JSON dentro de string.
    const vacinas = typeof u.vacinas === "string" ? JSON.parse(u.vacinas) : u.vacinas;
    const mpox = Object.values(vacinas ?? {})
      .filter((v) => v.vacina.toUpperCase().includes("MPOX"))
      .map((v) => ({ nome: v.vacina, disponibilidade: v.disponibilidade }));
    if (!mpox.length) continue;
    unidades.push({
      cnes: String(u.cnes),
      nome: u.unidade,
      zona: u.coordenadoria,
      distrito: u.distrito,
      endereco: (u.endereco ?? "").trim().replace(/\s+/g, " "),
      fila: u.indice_fila,
      informadoEm: u.last_info,
      mpox,
      temVacina: mpox.some((v) => v.disponibilidade === 1),
    });
  }
  // Zero unidades é rótulo alterado na origem, não falta de vacina.
  if (!unidades.length) throw new Error("nenhuma unidade lista MPOX");

  return unidades.sort((a, b) =>
    b.temVacina - a.temVacina ||
    posicao(a.zona) - posicao(b.zona) ||
    comparar(a.distrito, b.distrito) ||
    comparar(a.nome, b.nome));
}
