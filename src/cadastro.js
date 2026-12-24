import conhecidas from "./cadastro.json" with { type: "json" };
import { buscarJson } from "./rede.js";

const SEM_CADASTRO = { lat: null, lon: null, telefone: "", horario: "Ainda não localizado; ligue antes de ir" };

export const ehNova = (cnes) => !(cnes in conhecidas);
export const cadastroDe = (cnes, extras) => conhecidas[cnes] ?? extras[cnes] ?? SEM_CADASTRO;
export const ruaDe = (endereco) => endereco.split(/\s*-?\s*(?:CEP|Tel)/i)[0];

const semAcento = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const formatarHora = (h) => (h === "00:00" ? "0h" : h.replace(/^0/, "").replace(":00", "h").replace(":", "h"));

export function descreverHorario(dias) {
  const grupos = [];
  for (const d of dias) {
    const faixa = `${formatarHora(d.hrInicioAtendimento)} às ${formatarHora(d.hrFimAtendimento)}`;
    const dia = d.diaSemana.split("-")[0].toLowerCase();
    const ultimo = grupos.at(-1);
    if (ultimo?.faixa === faixa) ultimo.dias.push(dia);
    else grupos.push({ faixa, dias: [dia] });
  }
  const texto = grupos.map(({ faixa, dias }) => {
    const periodo = dias.length === 1 ? dias[0] : `${dias[0]} a ${dias.at(-1)}`;
    return `${periodo[0].toUpperCase()}${periodo.slice(1)}, ${faixa}`;
  });
  return texto.join("; ") || "Não informado";
}

export async function buscarCadastro(unidade) {
  const cnes = encodeURIComponent(unidade.cnes);
  const rua = ruaDe(unidade.endereco).split(" - ")[0].split(",").slice(0, 2).join(",");
  const busca = encodeURIComponent(`${rua}, ${unidade.distrito}, São Paulo`);

  const [estabelecimento, dias, lugares] = await Promise.all([
    buscarJson(`https://apidadosabertos.saude.gov.br/cnes/estabelecimentos/${cnes}`),
    buscarJson(`https://cnes.datasus.gov.br/services/estabelecimentos/atendimento/355030${cnes}`, {
      Referer: "https://cnes.datasus.gov.br/",
    }),
    buscarJson(`https://nominatim.openstreetmap.org/search?format=json&limit=3&countrycodes=br&q=${busca}`),
  ]);
  // As coordenadas do CNES erram muito; do OpenStreetMap, só vale a que cita o distrito certo.
  const lugar = lugares.find((l) => semAcento(l.display_name).includes(semAcento(unidade.distrito)));
  return {
    lat: lugar ? Number(lugar.lat) : null,
    lon: lugar ? Number(lugar.lon) : null,
    telefone: estabelecimento.numero_telefone_estabelecimento || "",
    horario: descreverHorario(dias),
  };
}
