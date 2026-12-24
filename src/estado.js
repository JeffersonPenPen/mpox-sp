import { DurableObject } from "cloudflare:workers";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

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
  }

  ler() {
    return {
      ...this.kv.get("dados"),
      extras: this.kv.get("extras") ?? {},
      proxima: this.kv.get("proxima") ?? 0,
    };
  }

  reservarConsulta() {
    if (Date.now() < (this.kv.get("proxima") ?? 0)) return false;
    // Prazo curto: se quem reservou não responder, outra visita assume.
    this.kv.put("proxima", Date.now() + 2 * MINUTO);
    this.contar("consulta");
    return true;
  }

  guardar(unidades) {
    this.kv.put("dados", { unidades, consultadoEm: Date.now() });
    this.kv.put("proxima", Date.now() + HORA);
    this.kv.put("falhas", 0);
    return this.ler();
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

  numeros() {
    const somar = (desde) => Object.fromEntries(
      this.sql.exec("SELECT evento, SUM(n) AS n FROM total WHERE dia >= ? GROUP BY evento", desde)
        .toArray()
        .map((linha) => [linha.evento, linha.n]));
    return {
      hoje: somar(diaBrasilia()),
      semana: somar(diaBrasilia(Date.now() - 6 * DIA)),
      total: somar(""),
      falhas: this.kv.get("falhas") ?? 0,
      ultimaFalha: this.kv.get("ultimaFalha"),
    };
  }
}
