// Changes: arquivos alterados e diff de um arquivo, pelo git da pasta (nesta máquina ou noutra).
import { registrar } from "./despacho.ts";
import { LIMITE_LEITURA, maquinasReais, type Maquinas } from "./maquina.ts";

export type Mudanca = { arquivo: string; codigo: "A" | "M" | "D" | "U" };

function codigoDe(xy: string): Mudanca["codigo"] {
  if (xy.includes("U") || xy === "AA" || xy === "DD") return "U";
  if (xy === "??" || xy.includes("A")) return "A";
  if (xy.includes("D")) return "D";
  return "M";
}

// `git status --porcelain=v1 -z`: "XY caminho\0"; renomeado/copiado traz o caminho antigo no registro seguinte.
export function interpretarStatus(saida: string): Mudanca[] {
  const partes = saida.split("\0");
  const r: Mudanca[] = [];
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    if (p.length < 4) continue;
    const xy = p.slice(0, 2);
    if (/[RC]/.test(xy)) i++;
    r.push({ arquivo: p.slice(3), codigo: codigoDe(xy) });
  }
  return r;
}

// Como arquivos.ler: um diff acima disso passaria do maxPayload do servidor e derrubaria a ponte.
function limitado(diff: string) {
  if (Buffer.byteLength(diff, "utf8") > LIMITE_LEITURA) throw new Error("Diff maior que 1 MB");
  return { diff };
}

export function criarMudancas(m: Maquinas = maquinasReais) {
  const git = (maquina: string | null, pasta: string, args: string[]) =>
    m.exec(maquina, ["git", ...args], { cwd: pasta, timeout: 30 });

  async function listar({ maquina, pasta }: { maquina: string | null; pasta: string }): Promise<Mudanca[]> {
    if (!pasta) throw new Error("Falta a pasta");
    const r = await git(maquina ?? null, pasta, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "git status falhou");
    return interpretarStatus(r.stdout);
  }

  async function diff({ maquina, pasta, arquivo }: { maquina: string | null; pasta: string; arquivo: string }) {
    if (!pasta || !arquivo) throw new Error("Falta a pasta ou o arquivo");
    maquina = maquina ?? null;
    // O status devolve caminhos a partir da raiz do repositório: roda tudo lá, mesmo que `pasta` seja uma subpasta.
    const topo = await git(maquina, pasta, ["rev-parse", "--show-toplevel"]);
    if (topo.code !== 0) throw new Error(topo.stderr.trim() || "Não é um repositório git");
    const raiz = topo.stdout.trim();
    const rastreado = (await git(maquina, raiz, ["ls-files", "--error-unmatch", "--", arquivo])).code === 0;
    if (!rastreado) {
      // Arquivo novo (untracked): o conteúdo inteiro como adição. `--no-index` sai com 1 quando há diferença.
      const r = await git(maquina, raiz, ["diff", "--no-index", "--", "/dev/null", arquivo]);
      if (r.code !== 0 && r.code !== 1) throw new Error(r.stderr.trim() || "git diff falhou");
      return limitado(r.stdout);
    }
    let r = await git(maquina, raiz, ["diff", "HEAD", "--", arquivo]);
    if (r.code !== 0) r = await git(maquina, raiz, ["diff", "--", arquivo]); // repositório sem commits
    if (r.code !== 0) throw new Error(r.stderr.trim() || "git diff falhou");
    return limitado(r.stdout);
  }

  return { listar, diff };
}

export function registrarMetodosMudancas() {
  const g = criarMudancas();
  registrar("mudancas.listar", (p) => g.listar(p));
  registrar("mudancas.diff", (p) => g.diff(p));
}
