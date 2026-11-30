import type { CodigoPareamento, Computador } from "../../../protocolo";

async function chamar<T>(caminho: string, metodo = "GET", corpo?: unknown): Promise<T> {
  const r = await fetch(caminho, {
    method: metodo,
    headers: corpo ? { "content-type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro ?? `Erro ${r.status}`);
  return dados as T;
}

export const listarComputadores = () => chamar<Computador[]>("/api/herdr/computadores");
export const criarCodigo = () => chamar<CodigoPareamento>("/api/herdr/codigos", "POST");
export const revogarComputador = (id: string) => chamar<{ ok: true }>(`/api/herdr/computadores/${encodeURIComponent(id)}`, "DELETE");
