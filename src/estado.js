import { DurableObject } from "cloudflare:workers";
import { MUDANCAS, VACINA_POR_UNIDADE, VACINA_POR_ZONA } from "./historico.js";
import { proximaConsulta } from "./prefeitura.js";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const MAXIMO_ORIGENS = 50; // por dia; impede que alguém encha o banco com origens inventadas

const ORDENS = new Set(["distancia", "zona", "unidade", "fila"]);

const emBrasilia = (instante) => new Date(instante - 3 * HORA).toISOString();
const diaBrasilia = (instante = Date.now()) => emBrasilia(instante).slice(0, 10);
const horaBrasilia = () => emBrasilia(Date.now()).slice(11, 13);

/** Instância única: guarda a última consulta, controla quando repetir e soma os contadores. */
export class Estado extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.kv = ctx.storage.kv;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS total (
      dia TEXT, evento TEXT, n INTEGER, PRIMARY KEY (dia, evento)
    ) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS visita (
      dia TEXT, tipo TEXT, valor TEXT, n INTEGER, PRIMARY KEY (dia, tipo, valor)
    ) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS unidade (
      cnes TEXT PRIMARY KEY, nome TEXT, zona TEXT, distrito TEXT
    ) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS historico (
      dia TEXT, quando INTEGER, cnes TEXT, disponivel INTEGER, fila TEXT, informado_em TEXT,
      PRIMARY KEY (dia, quando, cnes)
    ) WITHOUT ROWID`);
    this.sql.exec("CREATE TABLE IF NOT EXISTS falha (quando INTEGER, motivo TEXT)");
  }

  ler() {
    return {
      ...this.kv.get("dados"),
      extras: this.kv.get("extras") ?? {},
      proxima: this.kv.get("proxima") ?? 0,
    };
  }

  reservarConsulta(forcar = false) {
    if (!forcar && Date.now() < (this.kv.get("proxima") ?? 0)) return false;
    // Prazo curto: se quem reservou não responder, outra visita assume.
    this.kv.put("proxima", Date.now() + 2 * MINUTO);
    this.contar("consulta");
    return true;
  }

  guardar(unidades) {
    const agora = Date.now();
    this.kv.put("dados", { unidades, consultadoEm: agora });
    this.registrarHistorico(unidades, agora);
    this.kv.put("proxima", proximaConsulta(agora, unidades));
    this.kv.put("falhas", 0);
    return this.ler();
  }

  registrarHistorico(unidades, agora) {
    for (const { cnes, nome, zona, distrito, temVacina, fila, informadoEm } of unidades) {
      this.sql.exec("INSERT OR REPLACE INTO unidade VALUES (?, ?, ?, ?)", cnes, nome, zona, distrito);
      this.sql.exec("INSERT OR REPLACE INTO historico VALUES (?, ?, ?, ?, ?, ?)",
        diaBrasilia(agora), agora, cnes, Number(temVacina), fila, informadoEm);
    }
  }

  registrarFalha(motivo) {
    const falhas = (this.kv.get("falhas") ?? 0) + 1;
    this.kv.put("falhas", falhas);
    this.kv.put("proxima", Date.now() + Math.min(2 ** (falhas - 1), 4) * HORA);
    this.sql.exec("INSERT INTO falha VALUES (?, ?)", Date.now(), motivo);
  }

  guardarCadastro(cnes, cadastro) {
    this.kv.put("extras", { ...this.kv.get("extras"), [cnes]: cadastro });
  }

  contar(evento) {
    this.sql.exec("INSERT INTO total VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1", diaBrasilia(), evento);
  }

  somarDetalhe(tipo, valor) {
    this.sql.exec("INSERT INTO visita VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1",
      diaBrasilia(), tipo, valor);
  }

  /** O valor vem do navegador: só entra código de unidade conhecida ou ordenação que existe. */
  contarClique(evento, valor) {
    this.contar(evento);
    const conhecido = evento === "ordem"
      ? ORDENS.has(valor)
      : this.sql.exec("SELECT 1 FROM unidade WHERE cnes = ?", valor).toArray().length;
    if (conhecido) this.somarDetalhe(evento, valor);
  }

  /** Soma cada característica em separado: não há como saber qual origem veio de qual lugar. */
  contarVisita({ origem, lugar, aparelho }) {
    this.contar("visita");
    const dia = diaBrasilia();
    const { cheio, repetida } = this.sql.exec(`SELECT COUNT(*) >= ? AS cheio, COALESCE(MAX(valor = ?), 0) AS repetida
      FROM visita WHERE dia = ? AND tipo = 'origem'`, MAXIMO_ORIGENS, origem, dia).one();
    const valores = { origem: cheio && !repetida ? "Outros" : origem, lugar, aparelho, hora: horaBrasilia() };
    for (const [tipo, valor] of Object.entries(valores)) this.somarDetalhe(tipo, valor);
  }

  visitasPor(tipo) {
    return this.sql.exec(`SELECT valor, SUM(IIF(dia >= ?, n, 0)) AS hoje, SUM(IIF(dia >= ?, n, 0)) AS semana,
      SUM(n) AS total FROM visita WHERE tipo = ? GROUP BY valor ORDER BY total DESC, valor LIMIT 50`,
    diaBrasilia(), diaBrasilia(Date.now() - 6 * DIA), tipo).toArray();
  }

  numeros() {
    const somar = (desde) => Object.fromEntries(
      this.sql.exec("SELECT evento, SUM(n) AS n FROM total WHERE dia >= ? GROUP BY evento", desde)
        .toArray()
        .map((linha) => [linha.evento, linha.n]));
    return {
      hoje: somar(diaBrasilia()),
      semana: somar(diaBrasilia(Date.now() - 6 * DIA)),
      total: somar(""),
      origens: this.visitasPor("origem"),
      lugares: this.visitasPor("lugar"),
      aparelhos: this.visitasPor("aparelho"),
      horas: this.visitasPor("hora"),
      ordens: this.visitasPor("ordem"),
      procuradas: this.sql.exec(`SELECT nome, SUM(IIF(tipo = 'card', n, 0)) AS card,
        SUM(IIF(tipo = 'telefone', n, 0)) AS telefone, SUM(IIF(tipo = 'mapa', n, 0)) AS mapa
        FROM visita JOIN unidade ON cnes = valor WHERE tipo IN ('card', 'telefone', 'mapa')
        GROUP BY cnes ORDER BY SUM(n) DESC, nome`).toArray(),
      porDia: this.sql.exec(`SELECT dia, JSON_GROUP_OBJECT(evento, n) AS eventos
        FROM total GROUP BY dia ORDER BY dia DESC LIMIT 30`).toArray()
        .map(({ dia, eventos }) => ({ dia, ...JSON.parse(eventos) })),
      consultadoEm: this.kv.get("dados")?.consultadoEm,
      proxima: this.kv.get("proxima") ?? 0,
      falhas: this.kv.get("falhas") ?? 0,
      ultimasFalhas: this.sql.exec("SELECT quando, motivo FROM falha ORDER BY quando DESC LIMIT 20").toArray(),
      comVacinaAgora: (this.kv.get("dados")?.unidades ?? []).filter((u) => u.temVacina).map((u) => u.cnes),
      vacinaPorUnidade: this.sql.exec(VACINA_POR_UNIDADE).toArray(),
      mudancas: this.sql.exec(MUDANCAS).toArray(),
      vacinaPorZona: this.sql.exec(VACINA_POR_ZONA).toArray(),
    };
  }
}
