// Ler o estado da ponte e ligá-la ou desligá-la, para o painel (main.js). O tabs-conversas guarda uma cópia
// mínima do que precisa (um mod não importa de fora da própria pasta): mantenha as duas em acordo.

import { hc, appHome, readTextFile, writeTextFile } from "herdr";

export const TERMINAL = "herdr-ponte";
export const PONTE = () => `${appHome()}/mods/conexao/ponte/principal.ts`;
const CONFIG = () => `${appHome()}/data/conexao/ponte.json`;

// ponte.json: {servidor, computadorId, token, nome, erro?, desligado?}; null se não existe ou está ilegível.
// desligado: o usuário clicou "Desconectar"; o tabs-conversas não religa a ponte até "Conectar" (ou novo pareamento).
export async function lerConfig() {
  try { return JSON.parse((await readTextFile(CONFIG())) ?? "null"); } catch { return null; }
}

// O terminal da ponte, ou null se não existe. state: "live" ou "finished".
export async function terminal() {
  const r = await hc(["get", TERMINAL, "--json"]).catch(() => null);
  if (!r || r.code !== 0) return null;
  try { const t = JSON.parse(r.stdout); return t?.state ? t : null; } catch { return null; }
}

// Grava ou tira o "desligado" do ponte.json, preservando o resto; sem pareamento não há o que marcar.
async function marcarDesligado(desligado) {
  const atual = await readTextFile(CONFIG());
  let c = null;
  try { c = JSON.parse(atual ?? "null"); } catch { return; }
  if (!c || typeof c !== "object" || Boolean(c.desligado) === desligado) return;
  if (desligado) c.desligado = true;
  else delete c.desligado;
  await writeTextFile(CONFIG(), JSON.stringify(c, null, 2), atual);
}

// Liga a ponte: tira o terminal terminado que sobrou (o nome precisa estar livre) e abre outro.
export async function ligar() {
  await marcarDesligado(false);
  const antigo = await terminal();
  if (antigo?.state === "live") return;
  if (antigo) await hc(["rm", TERMINAL]);
  const r = await hc(["run", "--bg", "--no-parent", "--name", TERMINAL, "--label", "herdr.ponte=1", "node", PONTE()]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || r.stdout.trim() || `hc run saiu com ${r.code}`);
}

// Desliga a ponte e grava "desligado" antes, para o tabs-conversas não religá-la no meio.
export async function desligar() {
  await marcarDesligado(true);
  const t = await terminal();
  if (!t) return;
  if (t.state === "live") await hc(["kill", TERMINAL]);
  await hc(["rm", TERMINAL]);
}
