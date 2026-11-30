// Acesso a uma máquina do herdr para os métodos de arquivos, mudanças e conversas.
// `maquina` null = este computador (Node direto: o ambiente do processo vale, e dá para testar sem o core);
// `maquina` com nome = outra máquina, pelo herdr-core (`machine.exec` e `file.read` com `on`).
import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { chamar, ErroCore } from "./core.ts";

export type Resultado = { code: number | null; stdout: string; stderr: string };
export type Entrada = { nome: string; pasta: boolean };
export type Opcoes = { cwd?: string; timeout?: number }; // timeout em segundos
export const LIMITE_LEITURA = 1024 * 1024;

// O programa pedido não existe na máquina (o core responde spawn_failed; localmente, ENOENT).
export class ErroProgramaAusente extends Error {
  constructor(programa: string) {
    super(`${programa} não encontrado`);
  }
}

export type Maquinas = {
  exec(maquina: string | null, argv: string[], opcoes?: Opcoes): Promise<Resultado>;
  listar(maquina: string | null, pasta: string): Promise<Entrada[]>;
  lerTexto(maquina: string | null, caminho: string): Promise<string>;
};

export type ChamarCore = (metodo: string, params: object) => Promise<any>;

const b64 = (s: string) => Buffer.from(s, "base64").toString("utf8");

// Listagem de pasta na outra máquina: Python (já exigido pelo mod conversas), o mesmo no Linux e no Windows.
const LISTAR_PY =
  "import os,sys,json\n" +
  "def d(e):\n" +
  "  try: return e.is_dir()\n" +
  "  except OSError: return False\n" +
  "print(json.dumps([[e.name,d(e)] for e in os.scandir(sys.argv[1])]))";

export function exigirCodigo(r: Resultado, o: string): string {
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${o} terminou com código ${r.code}`);
  return r.stdout;
}

// `python -c <codigo> args...` na máquina: local usa o interpretador da plataforma; remota tenta
// python3 e só cai para python (máquina Windows) se python3 não existir; qualquer outro erro do
// python3 sobe como está (rodar de novo repetiria efeitos, como o renomear, e esconderia a causa).
export async function executarPython(m: Maquinas, maquina: string | null, codigo: string, args: string[], timeout = 30): Promise<string> {
  if (!maquina) return exigirCodigo(await m.exec(null, [process.platform === "win32" ? "python" : "python3", "-c", codigo, ...args], { timeout }), "python");
  let r: Resultado;
  try {
    r = await m.exec(maquina, ["python3", "-c", codigo, ...args], { timeout });
    if (r.code !== 127) return exigirCodigo(r, "python3");
  } catch (e) {
    if (!(e instanceof ErroProgramaAusente)) throw e;
  }
  return exigirCodigo(await m.exec(maquina, ["python", "-c", codigo, ...args], { timeout }), "python");
}

// `chamarCore` injetável: os testes trocam o herdr-core por um falso.
export function criarMaquinas(chamarCore: ChamarCore = chamar): Maquinas {
  const m: Maquinas = {
    async exec(maquina, argv, { cwd, timeout = 30 } = {}) {
      if (maquina) {
        let r: any;
        try {
          r = await chamarCore("machine.exec", { argv, cwd: cwd ?? null, on: maquina, timeout });
        } catch (e) {
          if (e instanceof ErroCore && e.tipo === "spawn_failed" && /No such file|not found/i.test(e.message)) throw new ErroProgramaAusente(argv[0]);
          throw e;
        }
        if (r.timed_out) throw new Error(`${argv[0]} demorou mais de ${timeout} s`);
        return { code: r.code, stdout: b64(r.stdout), stderr: b64(r.stderr) };
      }
      return new Promise((ok, falha) => {
        execFile(
          argv[0], argv.slice(1),
          { cwd, timeout: timeout * 1000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
          (erro: any, stdout, stderr) => {
            if (erro?.code === "ENOENT") return falha(new ErroProgramaAusente(argv[0]));
            if (erro?.killed) return falha(new Error(`${argv[0]} demorou mais de ${timeout} s`));
            ok({ code: erro ? (typeof erro.code === "number" ? erro.code : 1) : 0, stdout, stderr });
          },
        );
      });
    },

    async listar(maquina, pasta) {
      if (!maquina) {
        const lista = await readdir(pasta, { withFileTypes: true });
        // Link simbólico para pasta conta como pasta (como o is_dir() do Python); link quebrado, como arquivo.
        return Promise.all(lista.map(async (e) => ({
          nome: e.name,
          pasta: e.isSymbolicLink() ? await stat(join(pasta, e.name)).then((s) => s.isDirectory(), () => false) : e.isDirectory(),
        })));
      }
      const dados = await executarPython(m, maquina, LISTAR_PY, [pasta]);
      return (JSON.parse(dados) as [string, boolean][]).map(([nome, eh]) => ({ nome, pasta: eh }));
    },

    async lerTexto(maquina, caminho) {
      if (!maquina) {
        if ((await stat(caminho)).size > LIMITE_LEITURA) throw new Error("Arquivo maior que 1 MB");
        return readFile(caminho, "utf8");
      }
      const r: any = await chamarCore("file.read", { path: caminho, on: maquina });
      if (Buffer.byteLength(r.text, "utf8") > LIMITE_LEITURA) throw new Error("Arquivo maior que 1 MB");
      return r.text;
    },
  };
  return m;
}

export const maquinasReais: Maquinas = criarMaquinas();
