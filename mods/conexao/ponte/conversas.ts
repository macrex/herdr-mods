// Painel Conversas: lista, últimas falas, renomear e retomar conversas do Claude Code e do Codex.
// Roda o conversas.py do mod `conversas`: direto no PC, ou por `python3 -c <script>` noutra máquina.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { executorReal, type Executor } from "./app.ts";
import { registrar } from "./despacho.ts";
import { chamar } from "./core.ts";
import { executarPython, maquinasReais, type Maquinas } from "./maquina.ts";

export const SCRIPT_INSTALADO = join(homedir(), ".config", "herdr-app", "mods", "conversas", "conversas.py");

// terminal (endereço, o mesmo do `ls`) -> pasta atual. O `herdr-app ls` não traz o cwd dos painéis; o core, sim.
export type Cwds = () => Promise<Map<string, string>>;

export async function cwdsDoCore(
  chamarCore: (metodo: string, params: object) => Promise<any> = chamar,
  log: (linha: string) => void = console.log,
): Promise<Map<string, string>> {
  try {
    const r: any = await chamarCore("terminal.list", {});
    // `address` é o mesmo texto do `terminal` do `herdr-app ls`, inclusive nas remotas (`fedora/t1`).
    return new Map<string, string>((r.terminals ?? []).filter((t: any) => t.cwd).map((t: any) => [t.address, t.cwd]));
  } catch (e) {
    log(`terminal.list falhou (${e instanceof Error ? e.message : e}); retomar vai usar só a pasta do espaço`);
    return new Map();
  }
}

type Opcoes = { script?: string; exec?: Executor; maquinas?: Maquinas; cwds?: Cwds };

// Mesma normalização do mod: sem barra final, `/` vira `\`, sem caixa.
const norm = (p: string) => (p ?? "").replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();

export function criarConversas({ script = SCRIPT_INSTALADO, exec = executorReal, maquinas = maquinasReais, cwds = () => cwdsDoCore() }: Opcoes = {}) {
  // Local: `python conversas.py args`. Remota: o texto do script vai em `-c` (não depende do herdr-mods lá).
  async function rodar(args: string[], maquina: string | null, timeout: number): Promise<string> {
    maquina = maquina ?? null;
    if (!maquina) {
      const r = await maquinas.exec(null, [process.platform === "win32" ? "python" : "python3", script, ...args], { timeout });
      if (r.code !== 0) throw new Error(r.stderr.trim() || `conversas.py terminou com código ${r.code}`);
      return r.stdout;
    }
    return executarPython(maquinas, maquina, await readFile(script, "utf8"), args, timeout);
  }

  const listar = async ({ maquina }: { maquina: string | null }) =>
    JSON.parse(await rodar(["--listar", "--limite", "50"], maquina, 60));

  const ultimas = async ({ maquina, id }: { maquina: string | null; id: string }) => {
    if (!id) throw new Error("Falta o id");
    return JSON.parse(await rodar(["--ultimas", id], maquina, 30));
  };

  async function renomear({ maquina, id, nome }: { maquina: string | null; id: string; nome: string }) {
    if (!id || !nome) throw new Error("Falta o id ou o nome");
    await rodar(["--renomear", id, nome], maquina, 30);
    return {};
  }

  // Aba nova no espaço daquela máquina que já está na pasta; senão, espaço novo lá. Nunca muda o foco do PC.
  // `agente` vem de cada conversa da lista; página antiga, sem ele, é Claude.
  async function retomar({ maquina, id, cwd, titulo, agente }: { maquina: string | null; id: string; cwd: string; titulo: string; agente?: string }) {
    if (!id || !cwd) throw new Error("Falta o id ou a pasta");
    maquina = maquina ?? null;
    const argv = JSON.stringify(agente === "codex" ? ["codex", "resume", id] : ["claude", "--dangerously-skip-permissions", "--resume", id]);
    const ls: any = JSON.parse(await exec(["ls"]));
    const alvo = norm(cwd);
    const daMaquina = (ls.spaces ?? []).filter((s: any) => (s.machine ?? null) === maquina);
    // Mesma regra do mod: primeiro o espaço de um painel que já está nessa pasta, depois o espaço cuja pasta é ela.
    const pastas = await cwds();
    const porPainel = daMaquina.find((s: any) =>
      s.tabs.some((t: any) => (t.terminals ?? []).some((x: any) => norm(pastas.get(x.terminal) ?? "") === alvo && pastas.has(x.terminal))));
    const espaco = porPainel ?? daMaquina.find((s: any) => norm(s.folder) === alvo);
    if (espaco) {
      await exec(["do", "tab.new", "--space", espaco.id, "--folder", cwd, "--argv", argv, "--name", (titulo ?? "").slice(0, 24), "--focus", "false"]);
    } else {
      await exec(["do", "space.new", "--folder", cwd, "--argv", argv, ...(maquina ? ["--machine", maquina] : []), "--focus", "false"]);
    }
    return {};
  }

  return { listar, ultimas, renomear, retomar };
}

export function registrarMetodosConversas() {
  const c = criarConversas();
  registrar("conversas.listar", (p) => c.listar(p));
  registrar("conversas.ultimas", (p) => c.ultimas(p));
  registrar("conversas.renomear", (p) => c.renomear(p));
  registrar("conversas.retomar", (p) => c.retomar(p));
}
