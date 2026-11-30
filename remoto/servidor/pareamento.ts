import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { CodigoPareamento, ResultadoPareamento } from "../protocolo.ts";

export const VALIDADE_CODIGO_MS = 10 * 60 * 1000;
export const MAX_ERROS = 5;
export const BLOQUEIO_MS = 60 * 1000;

type Registro = { id: string; nome: string; tokenHash: string; criadoEm: number; vistoEm: number | null };
type Dados = { computadores: Registro[] };

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

export function criarPareamento(opcoes: { arquivoDados: string; agora: () => number }) {
  const { arquivoDados, agora } = opcoes;
  const codigos = new Map<string, number>(); // código -> expiraEm (uso único, só em memória)
  let dados: Dados = { computadores: [] };
  let erros = 0;
  let bloqueadoAte = 0;

  if (existsSync(arquivoDados)) {
    try {
      dados = JSON.parse(readFileSync(arquivoDados, "utf8"));
    } catch {
      // arquivo corrompido: começa vazio, o próximo salvar o recria
    }
  }

  function salvar() {
    mkdirSync(dirname(arquivoDados), { recursive: true });
    const temporario = `${arquivoDados}.tmp`;
    writeFileSync(temporario, JSON.stringify(dados, null, 2));
    renameSync(temporario, arquivoDados);
  }

  return {
    criarCodigo(): CodigoPareamento {
      const agoraMs = agora();
      for (const [c, expira] of codigos) if (expira < agoraMs) codigos.delete(c);
      let codigo: string;
      do codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
      while (codigos.has(codigo));
      const expiraEm = agoraMs + VALIDADE_CODIGO_MS;
      codigos.set(codigo, expiraEm);
      return { codigo, expiraEm };
    },

    /** True durante o bloqueio por excesso de códigos errados. */
    bloqueado(): boolean {
      return agora() < bloqueadoAte;
    },

    /** Consome o código; devolve null se for inválido, expirado ou já usado. */
    parear(codigo: string, nome: string): ResultadoPareamento | null {
      const expiraEm = codigos.get(codigo);
      codigos.delete(codigo);
      if (expiraEm === undefined || expiraEm < agora()) {
        if (++erros >= MAX_ERROS) {
          erros = 0;
          bloqueadoAte = agora() + BLOQUEIO_MS;
        }
        return null;
      }
      erros = 0;
      const token = randomBytes(32).toString("hex");
      const registro: Registro = {
        id: randomUUID(),
        nome: nome || "Computador",
        tokenHash: sha256(token),
        criadoEm: agora(),
        vistoEm: null,
      };
      dados.computadores.push(registro);
      salvar();
      return { computadorId: registro.id, token };
    },

    /** Id do computador dono do token, ou null. */
    computadorDoToken(token: string): string | null {
      const hash = sha256(token);
      return dados.computadores.find((c) => c.tokenHash === hash)?.id ?? null;
    },

    existe(id: string): boolean {
      return dados.computadores.some((c) => c.id === id);
    },

    listar(): { id: string; nome: string; vistoEm: number | null }[] {
      return dados.computadores.map(({ id, nome, vistoEm }) => ({ id, nome, vistoEm }));
    },

    marcarVisto(id: string) {
      const c = dados.computadores.find((x) => x.id === id);
      if (!c) return;
      c.vistoEm = agora();
      salvar();
    },

    remover(id: string): boolean {
      const antes = dados.computadores.length;
      dados.computadores = dados.computadores.filter((c) => c.id !== id);
      if (dados.computadores.length === antes) return false;
      salvar();
      return true;
    },
  };
}

export type Pareamento = ReturnType<typeof criarPareamento>;
