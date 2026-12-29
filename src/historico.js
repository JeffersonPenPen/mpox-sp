/**
 * Só vale consulta feita com a unidade aberta: fechada, a origem repete o último estoque, até em feriado.
 * Exceção: 24/12/2026, início do histórico, vale pelo último dia em que as unidades abriram.
 */
const ABERTA = `WITH aberta AS (
  SELECT * FROM historico WHERE fila NOT LIKE 'FORA DO HOR%' OR dia = '2026-12-24'
)`;

// ponytail: cada abertura da aba Vacina lê o histórico inteiro; resumir por dia se passar de um ano ou ficar lento.
export const VACINA_POR_DIA = `${ABERTA}
  SELECT dia, cnes, nome, zona, SUM(disponivel) AS com, COUNT(*) AS consultas
  FROM aberta JOIN unidade USING (cnes)
  GROUP BY dia, cnes ORDER BY dia, nome`;

export const MUDANCAS = `${ABERTA}
  SELECT quando, nome, zona, disponivel FROM (
    SELECT *, LAG(disponivel) OVER (PARTITION BY cnes ORDER BY quando) AS antes FROM aberta
  ) JOIN unidade USING (cnes)
  WHERE antes <> disponivel ORDER BY quando DESC, nome LIMIT 30`;
