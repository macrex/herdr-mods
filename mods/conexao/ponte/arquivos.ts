// Files: pastas e conteúdo de arquivos, nesta máquina ou noutra.
import { registrar } from "./despacho.ts";
import { maquinasReais, type Maquinas } from "./maquina.ts";

const MAXIMO = 500;

export function criarArquivos(m: Maquinas = maquinasReais) {
  // Pastas antes de arquivos, cada grupo em ordem alfabética (sem caixa), sem `.git`, até 500.
  async function listar({ maquina, pasta }: { maquina: string | null; pasta: string }) {
    if (!pasta) throw new Error("Falta a pasta");
    const entradas = (await m.listar(maquina ?? null, pasta)).filter((e) => e.nome !== ".git");
    entradas.sort((a, b) => Number(b.pasta) - Number(a.pasta) || a.nome.localeCompare(b.nome, undefined, { sensitivity: "base" }));
    return entradas.slice(0, MAXIMO);
  }

  async function ler({ maquina, caminho }: { maquina: string | null; caminho: string }) {
    if (!caminho) throw new Error("Falta o caminho");
    return { texto: await m.lerTexto(maquina ?? null, caminho) };
  }

  return { listar, ler };
}

export function registrarMetodosArquivos() {
  const a = criarArquivos();
  registrar("arquivos.listar", (p) => a.listar(p));
  registrar("arquivos.ler", (p) => a.ler(p));
}
