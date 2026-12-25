const ORIGENS = [
  ["Gmail", /^mail\.google\.|google\.android\.gm$/],
  ["Google", /(^|\.)google(\.|$)/],
  ["Bing", /(^|\.)bing(\.|$)/],
  ["Instagram", /(^|\.)instagram(\.|$)/],
  ["Facebook", /(^|\.)facebook(\.|$)|^fb\.me$/],
  ["WhatsApp", /(^|\.)whatsapp(\.|$)|^wa\.me$/],
  ["Telegram", /(^|\.)telegram(\.|$)|^t\.me$/],
  ["X (Twitter)", /(^|\.)twitter(\.|$)|^(x|x\.com|t\.co)$/],
  ["TikTok", /(^|\.)tiktok(\.|$)/],
  ["LinkedIn", /(^|\.)linkedin(\.|$)|^lnkd\.in$/],
];

/** Recebe só o domínio de origem ou a marca do link (?de=whatsapp); nunca o endereço completo. */
export function nomearOrigem(texto) {
  const origem = texto.trim().toLowerCase().replace(/^www\./, "");
  if (!origem) return "Direto ou não informado";
  const conhecida = ORIGENS.find(([, padrao]) => padrao.test(origem));
  if (conhecida) return conhecida[0];
  return /^[a-z0-9][a-z0-9.-]{0,59}$/.test(origem) ? origem : "Outros";
}

function nomearPais(codigo) {
  try {
    return new Intl.DisplayNames("pt-BR", { type: "region" }).of(codigo);
  } catch {
    return "Não identificado"; // a Cloudflare usa códigos próprios, como T1 para a rede Tor
  }
}

export function nomearLugar({ country, city, regionCode } = {}) {
  if (!country) return "Não identificado";
  if (country !== "BR") return nomearPais(country);
  return city ? [city, regionCode].filter(Boolean).join(", ") : "Brasil, cidade não identificada";
}

export const nomearAparelho = (navegador) =>
  /Mobi|Android|iPhone|iPad/i.test(navegador ?? "") ? "Celular ou tablet" : "Computador";
