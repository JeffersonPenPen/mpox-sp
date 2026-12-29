/**
 * Só vale consulta feita com a unidade aberta: fechada, a origem repete o último estoque, até em feriado.
 * Exceção: 24/12/2026, início do histórico, vale pelo último dia em que as unidades abriram.
 */
const ABERTA = `WITH aberta AS (
  SELECT * FROM historico WHERE fila NOT LIKE 'FORA DO HOR%' OR dia = '2026-12-24'
)`;

/** Uma linha por consulta e dose. Dose 0 é "alguma, sem saber qual", como se gravava até 29/12/2026. */
const POR_DOSE = `${ABERTA}, por_dose AS (
  SELECT quando, dia, cnes, 1 AS dose, primeira AS tem, 1 AS sabida FROM aberta
  UNION ALL SELECT quando, dia, cnes, 2, segunda, 1 FROM aberta
  UNION ALL SELECT quando, dia, cnes, 0, disponivel, primeira IS NOT NULL AND segunda IS NOT NULL FROM aberta
)`;

// ponytail: cada abertura da aba Vacina lê o histórico inteiro; resumir por dia se passar de um ano ou ficar lento.
/** com1 e com2: consultas com a dose. sabe1 e sabe2: consultas em que se sabe se havia a dose. */
export const VACINA_POR_DIA = `${ABERTA}
  SELECT dia, cnes, nome, zona, COUNT(*) AS consultas,
    COALESCE(SUM(primeira), 0) AS com1, COUNT(primeira) AS sabe1,
    COALESCE(SUM(segunda), 0) AS com2, COUNT(segunda) AS sabe2
  FROM aberta JOIN unidade USING (cnes)
  GROUP BY dia, cnes ORDER BY dia, nome`;

/** As 30 últimas de cada dose. Na dose 0, só as mudanças em que não se sabe qual dose entrou ou saiu. */
export const MUDANCAS = `${POR_DOSE}
  SELECT dose, quando, nome, zona, tem FROM (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY dose ORDER BY quando DESC, cnes) AS ordem FROM (
      SELECT *, LAG(tem) OVER unidade_dose AS antes, LAG(sabida) OVER unidade_dose AS sabida_antes
      FROM por_dose WINDOW unidade_dose AS (PARTITION BY cnes, dose ORDER BY quando)
    ) WHERE antes <> tem AND (dose > 0 OR NOT (sabida AND sabida_antes))
  ) JOIN unidade USING (cnes)
  WHERE ordem <= 30 ORDER BY quando DESC, nome`;

export const ONDE_TEVE = `${POR_DOSE}
  SELECT dose, nome, zona, MIN(quando) AS primeira_vez, MAX(quando) AS ultima_vez, COUNT(DISTINCT dia) AS dias
  FROM por_dose JOIN unidade USING (cnes)
  WHERE dose > 0 AND tem = 1 GROUP BY dose, cnes ORDER BY ultima_vez DESC, nome`;

/** Sem vacina, faltavam as duas doses. Em 24/12/2026 a Prefeitura só listava a 1ª dose. */
export const MIGRAR_DOSES = [
  "ALTER TABLE historico ADD COLUMN primeira INTEGER",
  "ALTER TABLE historico ADD COLUMN segunda INTEGER",
  "UPDATE historico SET primeira = 0, segunda = 0 WHERE disponivel = 0",
  "UPDATE historico SET primeira = disponivel, segunda = 0 WHERE dia = '2026-12-24'",
];

/** Consultas que leram o mesmo informe da unidade tinham as mesmas doses. */
export const REPETIR_INFORME = `UPDATE historico AS h SET (primeira, segunda) = (
    SELECT c.primeira, c.segunda FROM historico AS c
    WHERE c.cnes = h.cnes AND c.informado_em = h.informado_em AND c.disponivel = 1 AND c.primeira IS NOT NULL LIMIT 1
  ) WHERE h.primeira IS NULL`;
