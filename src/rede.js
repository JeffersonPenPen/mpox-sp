export async function buscarJson(url, headers = {}) {
  const resposta = await fetch(url, {
    headers: { "User-Agent": "mpox-sp/1.0", ...headers },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return resposta.json();
}
