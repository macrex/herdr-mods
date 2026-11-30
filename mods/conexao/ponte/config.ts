import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

// desligado: gravado pelo mod quando o usuário clica "Desconectar"; o parear grava a config nova sem ele.
// contrasenha: só o hash (contrasenha.ts); parear de novo a mantém.
export type ConfigPonte = { servidor: string; computadorId: string; token: string; nome: string; erro?: string; desligado?: boolean; contrasenha?: { sal: string; hash: string } };

// HERDR_PONTE_CONFIG sobrescreve o caminho (usado nos testes).
export function caminhoConfig(): string {
  return process.env.HERDR_PONTE_CONFIG || join(homedir(), ".config", "herdr-app", "data", "conexao", "ponte.json");
}

export function lerConfig(arquivo = caminhoConfig()): ConfigPonte {
  return JSON.parse(readFileSync(arquivo, "utf8"));
}

export function gravarConfig(config: ConfigPonte, arquivo = caminhoConfig()): void {
  mkdirSync(dirname(arquivo), { recursive: true });
  writeFileSync(arquivo, JSON.stringify(config, null, 2));
}

export async function parearComputador(o: {
  servidor: string;
  codigo: string;
  nome: string;
  arquivo?: string;
}): Promise<ConfigPonte> {
  const servidor = o.servidor.replace(/\/+$/, "");
  const r = await fetch(`${servidor}/api/herdr/parear`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ codigo: o.codigo, nome: o.nome }),
  });
  const corpo: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corpo.erro ?? `Falha ao parear (HTTP ${r.status}).`);
  const config: ConfigPonte = { servidor, computadorId: corpo.computadorId, token: corpo.token, nome: o.nome };
  let contrasenha: ConfigPonte["contrasenha"];
  try {
    contrasenha = lerConfig(o.arquivo).contrasenha;
  } catch {} // sem config anterior
  if (contrasenha) config.contrasenha = contrasenha;
  gravarConfig(config, o.arquivo);
  return config;
}
