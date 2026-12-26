import { DurableObject } from "cloudflare:workers";
import { proximaConsulta } from "./prefeitura.js";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
const MAXIMO_ORIGENS = 50; // por dia; impede que alguém encha o banco com origens inventadas

const diaBrasilia = (instante = Date.now()) => new Date(instante - 3 * HORA).toISOString().slice(0, 10);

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
    this.kv.put("ultimaFalha", { motivo, quando: Date.now() });
  }

  guardarCadastro(cnes, cadastro) {
    this.kv.put("extras", { ...this.kv.get("extras"), [cnes]: cadastro });
  }

  contar(evento) {
    this.sql.exec("INSERT INTO total VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1", diaBrasilia(), evento);
  }

  /** Soma cada característica em separado: não há como saber qual origem veio de qual lugar. */
  contarVisita({ origem, lugar, aparelho }) {
    this.contar("visita");
    const dia = diaBrasilia();
    const { cheio, repetida } = this.sql.exec(`SELECT COUNT(*) >= ? AS cheio, COALESCE(MAX(valor = ?), 0) AS repetida
      FROM visita WHERE dia = ? AND tipo = 'origem'`, MAXIMO_ORIGENS, origem, dia).one();
    const valores = { origem: cheio && !repetida ? "Outros" : origem, lugar, aparelho };
    for (const [tipo, valor] of Object.entries(valores)) {
      this.sql.exec("INSERT INTO visita VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1", dia, tipo, valor);
    }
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
      falhas: this.kv.get("falhas") ?? 0,
      ultimaFalha: this.kv.get("ultimaFalha"),
      diasConsultados: this.sql.exec("SELECT COUNT(DISTINCT dia) AS n FROM historico").one().n,
      diasComVacina: this.sql.exec(`SELECT nome, zona, GROUP_CONCAT(dia) AS dias FROM (
        SELECT DISTINCT cnes, dia FROM historico WHERE disponivel = 1 ORDER BY dia
      ) JOIN unidade USING (cnes) GROUP BY cnes ORDER BY COUNT(*) DESC, nome`).toArray(),
    };
  }
}
