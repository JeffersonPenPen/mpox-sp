import { DurableObject } from "cloudflare:workers";
import { MIGRAR_DOSES, MUDANCAS, ONDE_TEVE, REPETIR_INFORME, VACINA_POR_DIA } from "./historico.js";
import { naMarca, proximaConsulta, situacaoDasDoses } from "./prefeitura.js";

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
    this.separarDoses();
  }

  /** Uma vez só: até 29/12/2026 o histórico guardava apenas se havia alguma dose. */
  separarDoses() {
    if (this.sql.exec("PRAGMA table_info(historico)").toArray().some((c) => c.name === "primeira")) return;
    for (const comando of MIGRAR_DOSES) this.sql.exec(comando);
    const dados = this.kv.get("dados");
    if (dados) this.registrarHistorico(dados.unidades, dados.consultadoEm);
    this.sql.exec(REPETIR_INFORME);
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
    for (const unidade of unidades) {
      const { cnes, nome, zona, distrito, temVacina, fila, informadoEm } = unidade;
      this.sql.exec("INSERT OR REPLACE INTO unidade VALUES (?, ?, ?, ?)", cnes, nome, zona, distrito);
      this.sql.exec(`INSERT OR REPLACE INTO historico
        (dia, quando, cnes, disponivel, fila, informado_em, primeira, segunda) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        diaBrasilia(agora), agora, cnes, Number(temVacina), fila, informadoEm, ...situacaoDasDoses(unidade));
    }
  }

  registrarFalha(motivo) {
    const falhas = (this.kv.get("falhas") ?? 0) + 1;
    this.kv.put("falhas", falhas);
    this.kv.put("proxima", naMarca(Date.now() + Math.min(4 ** (falhas - 2), 4) * HORA));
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

  situacaoConsulta() {
    return {
      consultadoEm: this.kv.get("dados")?.consultadoEm,
      proxima: this.kv.get("proxima") ?? 0,
      falhas: this.kv.get("falhas") ?? 0,
    };
  }

  /** O total por dia vem sempre desde o início; o detalhe, só dos últimos dias pedidos (sem valor, tudo). */
  acessos(dias) {
    const desde = dias ? diaBrasilia(Date.now() - (dias - 1) * DIA) : "";
    return {
      ...this.situacaoConsulta(),
      hoje: diaBrasilia(),
      desde,
      porDia: this.sql.exec("SELECT dia, JSON_GROUP_OBJECT(evento, n) AS eventos FROM total GROUP BY dia ORDER BY dia")
        .toArray().map(({ dia, eventos }) => ({ dia, ...JSON.parse(eventos) })),
      detalhes: this.sql.exec(`SELECT tipo, COALESCE(nome, valor) AS nome, SUM(n) AS n
        FROM visita LEFT JOIN unidade ON tipo = 'card' AND cnes = valor
        WHERE dia >= ? GROUP BY tipo, valor ORDER BY SUM(n) DESC, 2`, desde).toArray(),
    };
  }

  vacina() {
    return {
      ...this.situacaoConsulta(),
      unidades: this.kv.get("dados")?.unidades ?? [],
      porDia: this.sql.exec(VACINA_POR_DIA).toArray(),
      mudancas: this.sql.exec(MUDANCAS).toArray(),
      ondeTeve: this.sql.exec(ONDE_TEVE).toArray(),
      ultimasFalhas: this.sql.exec("SELECT quando, motivo FROM falha ORDER BY quando DESC LIMIT 20").toArray(),
    };
  }

  /** Todos os contadores, linha por linha, para guardar uma cópia fora daqui. */
  exportar() {
    return this.sql.exec(`SELECT dia, evento AS tipo, '' AS valor, n FROM total
      UNION ALL SELECT dia, tipo || ' (detalhe)', COALESCE(nome, valor), n
      FROM visita LEFT JOIN unidade ON tipo IN ('card', 'telefone', 'mapa') AND cnes = valor
      ORDER BY 1, 2, 3`).toArray();
  }
}
