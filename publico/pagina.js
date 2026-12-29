const $ = (id) => document.getElementById(id);
const area = $("cards");
const cards = [...area.querySelectorAll(".card")];
const contar = (evento) => navigator.sendBeacon("/c", evento);

for (const card of cards) {
  card.km = Infinity;
  card.nome = card.querySelector("strong").textContent;
}

// Abrir e fixar cards

const semMouse = matchMedia("(hover: none)");
let fixo = null;
let selecionando = false;

function abrir(card, aberto) {
  card.classList.toggle("aberto", aberto);
  card.querySelector("button").setAttribute("aria-expanded", aberto);
}

function fixar(card) {
  if (fixo && fixo !== card) {
    fixo.classList.remove("fixo");
    abrir(fixo, false);
  }
  fixo = card;
  if (card) {
    card.classList.add("fixo");
    abrir(card, true);
  }
}

for (const card of cards) {
  card.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "mouse" && !fixo && !selecionando) abrir(card, true);
  });
  card.addEventListener("pointerleave", () => {
    if (card !== fixo) abrir(card, false);
  });
}

document.addEventListener("click", (e) => {
  const card = e.target.closest(".card");
  if (selecionando) {
    if (card) {
      card.classList.toggle("marcado");
      atualizarSelecao();
    }
    return;
  }
  const peloTeclado = e.detail === 0 && e.target.closest("button");
  const peloToque = semMouse.matches && !e.target.closest("a");
  if (card && !(card === fixo && (peloTeclado || peloToque))) {
    if (card !== fixo) contar(`card ${card.dataset.cnes}`);
    fixar(card);
  } else if (peloTeclado || !String(getSelection())) {
    // Com texto selecionado, o clique é só o fim da seleção.
    fixar(null);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  fixar(null);
  selecionar(false);
});

// Links

document.addEventListener("click", (e) => {
  const link = e.target.closest("a");
  if (!link) return;
  if (!selecionando) {
    const cnes = link.closest(".card")?.dataset.cnes;
    if (link.protocol === "tel:") contar(`telefone ${cnes}`);
    else if (link.closest(".detalhe")) contar(`mapa ${cnes}`);
    else if (link.closest(".notas")) contar("link");
  }
  if (link.target !== "_blank" || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  const largura = Math.min(960, screen.availWidth);
  const altura = Math.min(760, screen.availHeight);
  const esquerda = (screen.availWidth - largura) / 2;
  const topo = (screen.availHeight - altura) / 2;
  open(link.href, "_blank",
    `popup,noopener,noreferrer,width=${largura},height=${altura},left=${esquerda},top=${topo}`);
});

// Ordenação

const semVacina = (card) => card.classList.contains("sem");
const porDistancia = (a, b) => (a.km === b.km ? 0 : a.km - b.km);
const criterios = {
  distancia: porDistancia,
  zona: porDistancia,
  unidade: (a, b) => a.nome.localeCompare(b.nome, "pt"),
  fila: (a, b) => a.dataset.fila - b.dataset.fila || porDistancia(a, b),
};

function grade(lista) {
  const ul = document.createElement("ul");
  ul.className = "grade";
  ul.append(...lista);
  return ul;
}

function secaoDaZona(zona, lista) {
  const titulo = document.createElement("h2");
  titulo.className = "z-" + zona.toLowerCase();
  const cor = document.createElement("i");
  cor.className = "cor";
  cor.ariaHidden = "true";
  titulo.append(cor, zona);
  return [titulo, grade(lista)];
}

function organizar() {
  const modo = document.querySelector("[name=ordem]:checked").value;
  const lista = [...cards].sort((a, b) => semVacina(a) - semVacina(b) || criterios[modo](a, b));
  if (modo !== "zona") {
    area.replaceChildren(grade(lista));
    return;
  }
  const porZona = Map.groupBy(lista, (card) => card.dataset.zona);
  const zonas = new Set(["Centro", "Norte", "Sul", "Leste", "Oeste", ...porZona.keys()]);
  area.replaceChildren(...[...zonas].flatMap((zona) =>
    porZona.has(zona) ? secaoDaZona(zona, porZona.get(zona)) : []));
}

document.querySelector("fieldset").addEventListener("change", (e) => {
  contar(`ordem ${e.target.value}`);
  organizar();
});

// Distância

function distanciaKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const h = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Ao abrir a página tenta em silêncio; só avisa quando a pessoa clica no botão.
function localizar(evento) {
  const avisar = (texto) => {
    if (evento) $("aviso").textContent = texto;
  };
  if (!navigator.geolocation) {
    avisar("Este navegador não informa localização.");
    return;
  }
  avisar("Buscando sua localização…");
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    for (const card of cards) {
      const { lat, lon } = card.dataset;
      if (!lat) continue;
      card.km = distanciaKm(coords.latitude, coords.longitude, Number(lat), Number(lon));
      card.querySelector(".dist").textContent = card.km.toFixed(1).replace(".", ",") + " km";
    }
    avisar("");
    organizar();
  }, (erro) => {
    avisar(erro.code === erro.PERMISSION_DENIED
      ? "A localização está bloqueada neste navegador."
      : "Não consegui obter sua localização. Tente de novo.");
  }, { timeout: 15_000, maximumAge: 300_000 });
}

$("local").addEventListener("click", (e) => {
  contar("local");
  localizar(e);
});

// Seleção e envio

const LIMITE_MAILTO = 1800; // o Windows corta links mailto longos
const acoes = $("acoes");
const conta = acoes.querySelector("span");
const marcados = () => [...area.querySelectorAll(".card.marcado")];

function textoSelecionado() {
  const unidades = marcados().map((card) => {
    const campos = [...card.querySelectorAll("dt")]
      .map((dt) => `${dt.textContent}: ${dt.nextElementSibling.textContent}`);
    return [card.nome, ...campos].join("\n");
  });
  return [...unidades, `Ligue antes de ir.\n${location.origin}`].join("\n\n");
}

function atualizarSelecao() {
  const total = marcados().length;
  for (const botao of acoes.querySelectorAll(".enviar")) botao.disabled = !total;
  conta.textContent = total === 0 ? "Clique nas unidades que você quer enviar"
    : total === 1 ? "1 unidade selecionada" : `${total} unidades selecionadas`;
  for (const card of cards) {
    const botao = card.querySelector("button");
    if (selecionando) botao.setAttribute("aria-pressed", card.classList.contains("marcado"));
    else botao.removeAttribute("aria-pressed");
  }
}

function selecionar(ativo) {
  if (ativo === selecionando) return;
  fixar(null);
  selecionando = ativo;
  acoes.hidden = !ativo;
  $("selecionar").setAttribute("aria-pressed", ativo);
  for (const card of cards) card.classList.remove("marcado");
  atualizarSelecao();
}

async function copiar(mensagem) {
  try {
    await navigator.clipboard.writeText(textoSelecionado());
    conta.textContent = mensagem;
    return true;
  } catch {
    conta.textContent = "O navegador não deixou copiar. Abra o card e copie o texto.";
    return false;
  }
}

async function enviarPorEmail() {
  let corpo = encodeURIComponent(textoSelecionado().replaceAll("\n", "\r\n"));
  if (corpo.length > LIMITE_MAILTO) {
    if (!await copiar("Lista copiada: cole no e-mail")) return;
    corpo = encodeURIComponent("Cole aqui a lista copiada.");
  }
  location.href = `mailto:?subject=${encodeURIComponent("Postos de vacinação MPOX")}&body=${corpo}`;
}

$("selecionar").addEventListener("click", () => selecionar(!selecionando));
$("cancelar").addEventListener("click", () => selecionar(false));
$("copiar").addEventListener("click", () => {
  contar("copiar");
  copiar("Copiado");
});
$("email").addEventListener("click", () => {
  contar("email");
  enviarPorEmail();
});
$("partilhar").hidden = !navigator.share;
$("partilhar").addEventListener("click", () => {
  contar("partilhar");
  navigator.share({ title: document.title, text: textoSelecionado() }).catch(() => {});
});

// Aviso de dados antigos

function avisarIdade() {
  const horas = Math.floor((Date.now() - $("velho").dataset.quando) / 3_600_000);
  $("velho").hidden = Date.now() < $("velho").dataset.limite; // uma hora depois da próxima consulta prevista
  $("velho").textContent = `Atenção: estes dados têm ${horas} ${horas === 1 ? "hora" : "horas"} e podem ter mudado.`;
}

setInterval(avisarIdade, 60_000);
avisarIdade();
organizar();
localizar();

// Só o domínio de origem ou a marca do link (/?de=whatsapp) é enviado, nunca o endereço completo.
function origem() {
  const marca = new URLSearchParams(location.search).get("de");
  if (marca) {
    history.replaceState(null, "", location.pathname); // quem copiar o endereço não leva a marca junto
    return marca;
  }
  return URL.canParse(document.referrer) ? new URL(document.referrer).hostname : "";
}

contar(`visita ${origem().replaceAll(" ", "").slice(0, 60)}`.trim());
