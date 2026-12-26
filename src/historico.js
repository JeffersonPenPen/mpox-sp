/**
 * Só vale consulta feita com a unidade aberta: fechada, a origem repete o último estoque, até em feriado.
 * Exceção: 24/12/2026, início do histórico, vale pelo último dia em que as unidades abriram.
 */
const ABERTA = `WITH aberta AS (
  SELECT * FROM historico WHERE fila NOT LIKE 'FORA DO HOR%' OR dia = '2026-12-24'
)`;

// ponytail: cada abertura de /numeros lê o histórico inteiro; resumir por dia se passar de um ano ou ficar lento.
export const VACINA_POR_UNIDADE = `${ABERTA}
  SELECT cnes, nome, zona, COUNT(DISTINCT dia) AS diasAberta, AVG(disponivel) AS parte,
    GROUP_CONCAT(DISTINCT IIF(disponivel = 1, dia, NULL)) AS dias
  FROM aberta JOIN unidade USING (cnes)
  GROUP BY cnes HAVING MAX(disponivel) = 1
  ORDER BY COUNT(DISTINCT IIF(disponivel = 1, dia, NULL)) DESC, nome`;

export const MUDANCAS = `${ABERTA}
  SELECT quando, nome, zona, disponivel FROM (
    SELECT *, LAG(disponivel) OVER (PARTITION BY cnes ORDER BY quando) AS antes FROM aberta
  ) JOIN unidade USING (cnes)
  WHERE antes <> disponivel ORDER BY quando DESC, nome LIMIT 30`;

export const VACINA_POR_ZONA = `${ABERTA}
  SELECT dia, zona, COUNT(DISTINCT IIF(disponivel = 1, cnes, NULL)) AS com, COUNT(DISTINCT cnes) AS abertas
  FROM aberta JOIN unidade USING (cnes)
  WHERE dia IN (SELECT DISTINCT dia FROM aberta ORDER BY dia DESC LIMIT 30)
  GROUP BY dia, zona ORDER BY dia DESC`;
