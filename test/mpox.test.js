import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { descreverHorario } from "../src/cadastro.js";
import { MUDANCAS, VACINA_POR_UNIDADE, VACINA_POR_ZONA } from "../src/historico.js";
import { paginaPostos } from "../src/pagina.js";
import { extrairUnidades, proximaConsulta } from "../src/prefeitura.js";
import { nomearAparelho, nomearLugar, nomearOrigem } from "../src/visita.js";

const unidade = (nome, zona, vacina, disponibilidade, extras = {}) => ({
  unidade: nome, cnes: "0", coordenadoria: zona, distrito: "D", endereco: "Rua <X>,  1",
  indice_fila: "SEM FILA", last_info: "23/12/2026 19:01",
  vacinas: JSON.stringify({ 1: { vacina, disponibilidade } }), ...extras,
});
const pagina = (dados) => paginaPostos({ unidades: extrairUnidades(dados), consultadoEm: 0, extras: {} });

test("só entram unidades com MPOX, e as disponíveis vêm primeiro", () => {
  const unidades = extrairUnidades([
    unidade("B", "CENTRO", "MPOX", 0),
    unidade("C", "SUL", "INFLUENZA", 1),
    unidade("D", "SUL", "MPOX", 2),
    unidade("A", "OESTE", "Mpox - 2ª dose", 1),
  ]);
  assert.deepEqual(unidades.map((u) => [u.nome, u.temVacina]), [["A", true], ["B", false], ["D", false]]);
});

test("resposta estranha vira erro, nunca 'nenhuma disponível'", () => {
  for (const ruim of [[], {}, null, [unidade("C", "SUL", "INFLUENZA", 1)]]) {
    assert.throws(() => extrairUnidades(ruim));
  }
});

test("texto vindo da API é escapado", () => {
  const html = pagina([unidade(`<img src=x onerror="a">'`, "SUL", "MPOX", 1)]);
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("Rua &lt;X&gt;, 1"));
});

test("a página traz descrição e endereço canônico para os buscadores", () => {
  const html = pagina([unidade("A", "SUL", "MPOX", 1)]);
  assert.match(html, /<meta name="description" content="[^"]{70,170}">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/mpox\.ia\.br\/">/);
});

test("unidade sem endereço não derruba a lista", () => {
  assert.match(pagina([unidade("A", "SUL", "MPOX", 1, { endereco: null })]), /<strong>A<\/strong>/);
});

test("fora do horário só ganha destaque quando há vacina", () => {
  const fechada = { indice_fila: "FORA DO HORÁRIO DE FUNCIONAMENTO DA UNIDADE" };
  assert.match(pagina([unidade("A", "SUL", "MPOX", 1, fechada)]), /<b class="fechada">Fora do horário/);
  assert.match(pagina([unidade("A", "SUL", "MPOX", 0, fechada)]), /<span>Fora do horário/);
});

test("com tudo fechado, a próxima consulta é em 3 horas ou às 7h; aberto, em uma hora", () => {
  const fechada = { fila: "FORA DO HORÁRIO DE FUNCIONAMENTO DA UNIDADE" };
  const proxima = (quando, ...unidades) =>
    new Date(proximaConsulta(Date.parse(`${quando}:00-03:00`), unidades)).toISOString();
  const casos = [
    ["2026-12-28T20:10", "2026-12-28T23:10"], // noite
    ["2026-12-28T23:10", "2026-12-29T02:10"], // vira o dia
    ["2026-12-29T05:10", "2026-12-29T07:00"], // não passa da abertura
    ["2026-12-29T07:00", "2026-12-29T08:00"], // abertura ainda não marcada
    ["2026-12-25T10:00", "2026-12-25T13:00"], // feriado
    ["2026-12-26T07:00", "2026-12-26T10:00"], // sábado
    ["2026-12-27T07:00", "2026-12-27T10:00"], // domingo
  ];
  for (const [quando, esperado] of casos) {
    assert.equal(proxima(quando, fechada, fechada), new Date(`${esperado}:00-03:00`).toISOString(), quando);
  }
  assert.equal(proxima("2026-12-28T19:10", fechada, { fila: "SEM FILA" }), new Date("2026-12-28T20:10:00-03:00").toISOString());
});

test("vacina só conta em dia com a unidade aberta; 24/12 vale pelo último dia aberto", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec(`CREATE TABLE unidade (cnes, nome, zona, distrito);
    CREATE TABLE historico (dia, quando, cnes, disponivel, fila, informado_em);
    INSERT INTO unidade VALUES ('1', 'A', 'NORTE', 'D'), ('2', 'B', 'SUL', 'D')`);
  const F = "FORA DO HORÁRIO DE FUNCIONAMENTO DA UNIDADE";
  const linhas = [
    ["2026-12-24", 1, "1", 1, F], ["2026-12-24", 1, "2", 0, F],
    ["2026-12-25", 2, "1", 1, F], ["2026-12-25", 2, "2", 0, F],
    ["2026-12-28", 3, "1", 1, F], ["2026-12-28", 4, "1", 1, "SEM FILA"], ["2026-12-28", 5, "1", 0, "SEM FILA"],
    ["2026-12-28", 4, "2", 0, "SEM FILA"], ["2026-12-29", 6, "1", 0, "FILA PEQUENA"],
  ];
  const inserir = banco.prepare("INSERT INTO historico VALUES (?, ?, ?, ?, ?, '')");
  const consultar = (sql) => banco.prepare(sql).all().map((l) => ({ ...l }));

  for (const l of linhas.slice(0, 4)) inserir.run(...l);
  assert.equal(consultar(VACINA_POR_UNIDADE)[0].dias, "2026-12-24"); // o feriado fechado não soma

  for (const l of linhas.slice(4)) inserir.run(...l);
  assert.deepEqual(consultar(VACINA_POR_UNIDADE), [
    { cnes: "1", nome: "A", zona: "NORTE", diasAberta: 3, parte: 0.5, dias: "2026-12-24,2026-12-28" },
  ]);
  assert.deepEqual(consultar(MUDANCAS), [{ quando: 5, nome: "A", zona: "NORTE", disponivel: 0 }]);
  assert.deepEqual(consultar(VACINA_POR_ZONA).map((l) => [l.dia, l.zona, l.com, l.abertas]).sort(), [
    ["2026-12-24", "NORTE", 1, 1], ["2026-12-24", "SUL", 0, 1],
    ["2026-12-28", "NORTE", 1, 1], ["2026-12-28", "SUL", 0, 1], ["2026-12-29", "NORTE", 0, 1],
  ]);
});

test("origem, lugar e aparelho viram nomes legíveis", () => {
  const origens = {
    "": "Direto ou não informado", "www.google.com.br": "Google", "com.google.android.googlequicksearchbox": "Google",
    "l.instagram.com": "Instagram", whatsapp: "WhatsApp", "t.co": "X (Twitter)", "t.me": "Telegram",
    "www.metropoles.com": "metropoles.com", "netflix.com": "netflix.com", "<script>": "Outros",
  };
  for (const [texto, nome] of Object.entries(origens)) assert.equal(nomearOrigem(texto), nome, texto);
  assert.equal(nomearLugar({ country: "BR", city: "São Paulo", regionCode: "SP" }), "São Paulo, SP");
  assert.equal(nomearLugar({ country: "PT", city: "Lisboa" }), "Portugal");
  assert.equal(nomearLugar({ country: "T1" }), "Não identificado");
  assert.equal(nomearLugar(undefined), "Não identificado");
  assert.equal(nomearAparelho("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0) Mobile/15E148"), "Celular ou tablet");
  assert.equal(nomearAparelho("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "Computador");
});

test("horários iguais em dias seguidos são agrupados", () => {
  const dia = (diaSemana, hrInicioAtendimento, hrFimAtendimento) => ({ diaSemana, hrInicioAtendimento, hrFimAtendimento });
  assert.equal(descreverHorario([
    dia("Segunda-Feira", "07:00", "19:00"),
    dia("Terça-Feira", "07:00", "19:00"),
    dia("Sábado", "08:00", "12:30"),
  ]), "Segunda a terça, 7h às 19h; Sábado, 8h às 12h30");
  assert.equal(descreverHorario([]), "Não informado");
});
