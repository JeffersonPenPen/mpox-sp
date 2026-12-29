import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { descreverHorario } from "../src/cadastro.js";
import { escala } from "../src/graficos.js";
import { MIGRAR_DOSES, MUDANCAS, ONDE_TEVE, REPETIR_INFORME, VACINA_POR_DIA } from "../src/historico.js";
import { agrupar, completarDias, csvNumeros, paginaAcessos, paginaVacina } from "../src/numeros.js";
import { paginaPostos } from "../src/pagina.js";
import { extrairUnidades, proximaConsulta, situacaoDasDoses } from "../src/prefeitura.js";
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

test("o cartão mostra só as doses que há; o topo conta cada uma", () => {
  const doses = (primeira, segunda) => ({ vacinas: JSON.stringify({
    8: { vacina: "MPOX - 2ª DOSE - SERIVIÇOS DE REFERÊNCIA", disponibilidade: segunda },
    7: { vacina: "MPOX - 1ª DOSE - SERVIÇOS DE REFERÊNCIA", disponibilidade: primeira },
  }) });
  const cartao = (html) => [...html.matchAll(/class="dose">(.*?)<\/b>/g)].map((m) => m[1]);

  const soSegunda = pagina([unidade("A", "SUL", "", 0, doses(0, 1))]);
  assert.deepEqual(cartao(soSegunda), ["2ª dose"]);
  assert.match(soSegunda, /1ª dose disponível: <b>nenhuma unidade</);
  assert.match(soSegunda, /2ª dose disponível: <b>1 unidade</);

  const soPrimeira = pagina([unidade("A", "SUL", "", 0, doses(1, 2)), unidade("B", "SUL", "", 0, doses(1, 0))]);
  assert.deepEqual(cartao(soPrimeira), ["1ª dose", "1ª dose"]);
  assert.match(soPrimeira, /1ª dose disponível: <b>2 unidades</);
  assert.match(soPrimeira, /2ª dose disponível: <b>nenhuma unidade</);

  assert.deepEqual(cartao(pagina([unidade("A", "SUL", "", 0, doses(1, 1))])), ["1ª dose", "2ª dose"]);
  const nenhuma = pagina([unidade("A", "SUL", "", 0, doses(0, 0))]);
  assert.deepEqual(cartao(nenhuma), []);
  assert.match(nenhuma, /<span>Sem vacina<\/span>/);

  // Rótulo sem número da dose continua visível.
  assert.deepEqual(cartao(pagina([unidade("A", "SUL", "MPOX", 1)])), ["MPOX"]);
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

test("com tudo fechado, a próxima consulta é em 3 horas ou às 7h01; aberto, em 15 minutos", () => {
  const fechada = { fila: "FORA DO HORÁRIO DE FUNCIONAMENTO DA UNIDADE" };
  const proxima = (quando, ...unidades) =>
    new Date(proximaConsulta(Date.parse(`${quando}:00-03:00`), unidades)).toISOString();
  const casos = [
    ["2026-12-28T20:10", "2026-12-28T23:01"], // noite
    ["2026-12-28T23:10", "2026-12-29T02:01"], // vira o dia
    ["2026-12-29T05:10", "2026-12-29T07:01"], // não passa da abertura
    ["2026-12-29T07:01", "2026-12-29T07:16"], // abertura ainda não marcada
    ["2026-12-29T07:15", "2026-12-29T07:16"], // visita entre as marcas não atrasa a próxima
    ["2026-12-25T10:01", "2026-12-25T13:01"], // feriado
    ["2026-12-26T07:01", "2026-12-26T10:01"], // sábado
    ["2026-12-27T07:01", "2026-12-27T10:01"], // domingo
  ];
  for (const [quando, esperado] of casos) {
    assert.equal(proxima(quando, fechada, fechada), new Date(`${esperado}:00-03:00`).toISOString(), quando);
  }
  assert.equal(proximaConsulta(Date.parse("2026-12-29T07:01:03-03:00"), [fechada]), Date.parse("2026-12-29T07:16:00-03:00"));
  assert.equal(proxima("2026-12-28T19:10", fechada, { fila: "SEM FILA" }), new Date("2026-12-28T19:16:00-03:00").toISOString());
});

const F = "FORA DO HORÁRIO DE FUNCIONAMENTO DA UNIDADE";
const A = "SEM FILA";

/** Banco como era até 29/12/2026, já convertido. Linhas: dia, quando, cnes, disponível, fila, informado em. */
function bancoConvertido(antigas, novas = []) {
  const banco = new DatabaseSync(":memory:");
  banco.exec(`CREATE TABLE unidade (cnes, nome, zona, distrito);
    CREATE TABLE historico (dia, quando, cnes, disponivel, fila, informado_em);
    INSERT INTO unidade VALUES ('1', 'A', 'NORTE', 'D'), ('2', 'B', 'SUL', 'D')`);
  for (const l of antigas) banco.prepare("INSERT INTO historico VALUES (?, ?, ?, ?, ?, ?)").run(...l);
  for (const comando of MIGRAR_DOSES) banco.exec(comando);
  for (const l of novas) banco.prepare("INSERT INTO historico VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(...l);
  banco.exec(REPETIR_INFORME);
  return (sql) => banco.prepare(sql).all().map((l) => ({ ...l }));
}

test("vacina só conta em dia com a unidade aberta; 24/12 vale pelo último dia aberto e era 1ª dose", () => {
  const consultar = bancoConvertido([
    ["2026-12-24", 1, "1", 1, F, "a"], ["2026-12-24", 1, "2", 0, F, "a"],
    ["2026-12-25", 2, "1", 1, F, "b"], ["2026-12-25", 2, "2", 0, F, "b"],
    ["2026-12-28", 3, "1", 1, F, "c"], ["2026-12-28", 4, "1", 1, A, "d"], ["2026-12-28", 5, "1", 0, A, "e"],
    ["2026-12-28", 4, "2", 0, A, "d"],
  ]);
  // O feriado fechado (25/12) não aparece, nem a consulta de 28/12 feita antes de abrir.
  assert.deepEqual(consultar(VACINA_POR_DIA).map((l) => [l.dia, l.nome, l.consultas, l.com1, l.sabe1, l.com2, l.sabe2]), [
    ["2026-12-24", "A", 1, 1, 1, 0, 1], ["2026-12-24", "B", 1, 0, 1, 0, 1],
    ["2026-12-28", "A", 2, 0, 1, 0, 1], ["2026-12-28", "B", 1, 0, 1, 0, 1],
  ]);
  assert.deepEqual(consultar(MUDANCAS), [{ dose: 0, quando: 5, nome: "A", zona: "NORTE", tem: 0 }]);
  assert.deepEqual(consultar(ONDE_TEVE), [{ dose: 1, nome: "A", zona: "NORTE", primeira_vez: 1, ultima_vez: 1, dias: 1 }]);
});

test("entradas e saídas saem separadas por dose, sem inventar data para a dose desconhecida", () => {
  const consultar = bancoConvertido([
    ["2026-12-29", 6, "1", 0, A, "a"], ["2026-12-29", 7, "1", 1, A, "b"], ["2026-12-29", 8, "1", 1, A, "c"],
    ["2026-12-29", 6, "2", 1, A, "a"],
  ], [
    ["2026-12-29", 9, "1", 1, A, "c", 0, 1], // mesmo informe da consulta 8: aquela também era 2ª dose
    ["2026-12-29", 10, "1", 1, A, "d", 1, 1], ["2026-12-29", 11, "1", 1, A, "e", 1, 0],
    ["2026-12-29", 9, "2", 1, A, "x", 0, 1],
  ]);
  assert.deepEqual(consultar(MUDANCAS).map((m) => [m.dose, m.quando, m.nome, m.tem]), [
    [2, 11, "A", 0], [1, 10, "A", 1], [0, 7, "A", 1],
  ]);
  const [a, b] = consultar(VACINA_POR_DIA);
  assert.deepEqual([a.consultas, a.com1, a.sabe1, a.com2, a.sabe2], [6, 2, 5, 3, 5]);
  assert.deepEqual([b.consultas, b.com1, b.sabe1, b.com2, b.sabe2], [2, 0, 1, 1, 1]);
});

test("a situação das doses vem do rótulo; sem número na vacina disponível, não se sabe", () => {
  const doses = (...mpox) => situacaoDasDoses({ mpox: mpox.map(([nome, disponibilidade]) => ({ nome, disponibilidade })) });
  assert.deepEqual(doses(["MPOX - 1ª DOSE", 0], ["MPOX - 2ª DOSE", 1]), [0, 1]);
  assert.deepEqual(doses(["MPOX - 1ª DOSE", 1]), [1, 0]);
  assert.deepEqual(doses(["MPOX - 1ª DOSE", 2], ["MPOX - 2ª DOSE", 0]), [0, 0]);
  assert.deepEqual(doses(["MPOX", 1]), [null, null]);
  assert.deepEqual(doses(["MPOX", 0]), [0, 0]);
});

test("dias sem registro entram com zero e o acumulado soma tudo", () => {
  const dias = completarDias([{ dia: "2026-12-30", visita: 5 }, { dia: "2027-01-02", visita: 2 }], "2027-01-03");
  assert.deepEqual(dias.map((d) => [d.dia, d.visita, d.acumulado]), [
    ["2026-12-30", 5, 5], ["2026-12-31", 0, 5], ["2027-01-01", 0, 5], ["2027-01-02", 2, 7], ["2027-01-03", 0, 7],
  ]);
  assert.equal(completarDias([], "2027-01-03").length, 1);
});

test("período longo vira semana sem perder acesso", () => {
  const dias = completarDias([{ dia: "2026-12-24", visita: 3 }, { dia: "2027-03-31", visita: 4 }], "2027-03-31");
  const semanas = agrupar(dias);
  assert.equal(semanas[0].nome, "Semana de 21/12/2026");
  assert.equal(semanas.reduce((s, p) => s + p.n, 0), 7);
  assert.equal(semanas.at(-1).acumulado, 7);
  assert.equal(agrupar(dias.slice(0, 62)).length, 62);
});

test("o eixo cobre o maior valor com números redondos", () => {
  assert.deepEqual(escala(1), [0, 1]);
  assert.deepEqual(escala(51), [0, 20, 40, 60]);
  assert.deepEqual(escala(233), [0, 100, 200, 300]);
  for (const n of [3, 7, 99, 1234, 98765]) assert.ok(escala(n).at(-1) >= n && escala(n).length <= 5, String(n));
});

test("números: total de sempre não muda com o período, e texto de fora é escapado", () => {
  const dados = {
    hoje: "2026-12-28", falhas: 0, proxima: 0,
    porDia: [{ dia: "2026-12-24", visita: 1000 }, { dia: "2026-12-28", visita: 234 }],
    detalhes: [{ tipo: "origem", nome: "<b>x</b>", n: 2 }],
  };
  for (const [periodo, desde] of [["hoje", "2026-12-28"], ["tudo", ""]]) {
    const html = paginaAcessos({ ...dados, periodo, desde });
    assert.match(html, /Total de acessos<\/span><strong>1\.234</);
    assert.ok(html.includes("&lt;b&gt;x") && !html.includes("<b>x"));
    assert.ok(!/ style="|NaN|undefined/.test(html));
  }
  const vazia = paginaVacina({ unidades: [], porDia: [], mudancas: [], ondeTeve: [], ultimasFalhas: [], falhas: 2, proxima: 0 });
  assert.match(vazia, /falhou 2 vezes seguidas/);
});

test("CSV protege aspas e separador", () => {
  assert.equal(csvNumeros([{ dia: "2026-12-28", tipo: "lugar", valor: 'A;"B"', n: 1 }]),
    '\uFEFF"dia";"tipo";"valor";"total"\r\n"2026-12-28";"lugar";"A;""B""";"1"\r\n');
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
