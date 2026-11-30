// Contrasenha do acesso remoto: definida no PC (painel Conexão) e conferida só aqui, na ponte.
// O ponte.json guarda apenas scrypt(senha, sal). Quem a digita na página recebe uma liberação, que vale
// enquanto houver pedidos (30 min sem uso a encerram); trocar a contrasenha encerra todas.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt) as (senha: string, sal: Buffer, tamanho: number) => Promise<Buffer>;

export const VALIDADE_MS = 30 * 60_000;
const ERROS_PARA_BLOQUEAR = 5;
const BLOQUEIO_MS = 5 * 60_000;
const MINIMO = 8;

export type Contrasenha = { sal: string; hash: string };

/** A contrasenha gravada no ponte.json, ou null (sem arquivo, sem campo ou ilegível). */
export function lerContrasenha(arquivo: string): Contrasenha | null {
  try {
    const c = JSON.parse(readFileSync(arquivo, "utf8"))?.contrasenha;
    return c && typeof c.sal === "string" && typeof c.hash === "string" ? { sal: c.sal, hash: c.hash } : null;
  } catch {
    return null;
  }
}

/** Grava o hash da contrasenha no ponte.json, preservando o resto. A senha nunca vai para o disco. */
export async function definirContrasenha(arquivo: string, senha: string): Promise<void> {
  if (senha.length < MINIMO) throw new Error(`A contrasenha precisa de pelo menos ${MINIMO} caracteres.`);
  const config = JSON.parse(readFileSync(arquivo, "utf8"));
  const sal = randomBytes(16);
  const hash = await scryptAsync(senha, sal, 64);
  config.contrasenha = { sal: sal.toString("base64"), hash: hash.toString("base64") };
  writeFileSync(arquivo, JSON.stringify(config, null, 2));
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function criarGuarda({ ler, agora = Date.now }: { ler: () => Contrasenha | null; agora?: () => number }) {
  // hash da liberação -> último uso e a contrasenha (hash) em vigor quando ela foi dada
  const liberacoes = new Map<string, { ultimo: number; versao: string }>();
  const ouvintes: Array<(hash: string) => void> = [];
  let erros = 0;
  let bloqueadoAte = 0;

  function encerrar(hash: string) {
    if (!liberacoes.delete(hash)) return;
    for (const f of ouvintes) f(hash);
  }

  /** Encerra as liberações vencidas (30 min sem uso) ou dadas por uma contrasenha que já mudou. */
  function varrer() {
    const versao = ler()?.hash ?? null;
    const t = agora();
    for (const [hash, l] of [...liberacoes]) if (l.versao !== versao || t - l.ultimo >= VALIDADE_MS) encerrar(hash);
  }

  // As tentativas vão uma de cada vez: em paralelo, todas passariam pela conferência do bloqueio antes de
  // o primeiro erro ser contado, e o limite de 5 não valeria.
  let fila: Promise<unknown> = Promise.resolve();
  function desbloquear(senha: unknown): Promise<{ liberacao: string; validadeMs: number }> {
    const vez = fila.then(() => tentar(senha));
    fila = vez.catch(() => {});
    return vez;
  }

  async function tentar(senha: unknown): Promise<{ liberacao: string; validadeMs: number }> {
    const c = ler();
    if (!c) throw new Error("Defina a contrasenha no painel Conexão.");
    const falta = bloqueadoAte - agora();
    if (falta > 0) throw new Error(`Muitas tentativas. Tente de novo em ${Math.ceil(falta / 60_000)} min.`);
    const esperado = Buffer.from(c.hash, "base64");
    const obtido = await scryptAsync(typeof senha === "string" ? senha : "", Buffer.from(c.sal, "base64"), esperado.length);
    if (!timingSafeEqual(obtido, esperado)) {
      if (++erros >= ERROS_PARA_BLOQUEAR) {
        erros = 0;
        bloqueadoAte = agora() + BLOQUEIO_MS;
      }
      throw new Error("Contrasenha incorreta.");
    }
    erros = 0;
    const liberacao = randomBytes(32).toString("base64url");
    liberacoes.set(sha256(liberacao), { ultimo: agora(), versao: c.hash });
    return { liberacao, validadeMs: VALIDADE_MS };
  }

  /** Confere e renova a liberação; devolve o hash dela (o que a ponte guarda) ou lança "bloqueado". */
  function conferir(liberacao: unknown): string {
    varrer();
    const hash = typeof liberacao === "string" ? sha256(liberacao) : "";
    const l = liberacoes.get(hash);
    if (!l) throw new Error("bloqueado");
    l.ultimo = agora();
    return hash;
  }

  function bloquear(liberacao: unknown) {
    if (typeof liberacao === "string") encerrar(sha256(liberacao));
  }

  return { desbloquear, conferir, bloquear, varrer, aoVencer: (fn: (hash: string) => void) => void ouvintes.push(fn) };
}

export type Guarda = ReturnType<typeof criarGuarda>;
