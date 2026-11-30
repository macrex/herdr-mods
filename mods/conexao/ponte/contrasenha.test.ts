import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarGuarda, definirContrasenha, lerContrasenha } from "./contrasenha.ts";

const pasta = mkdtempSync(join(tmpdir(), "contrasenha-teste-"));
after(() => rmSync(pasta, { recursive: true, force: true }));
let n = 0;
const novoConfig = () => {
  const arquivo = join(pasta, `ponte-${++n}.json`);
  writeFileSync(arquivo, JSON.stringify({ servidor: "http://x", computadorId: "c", token: "t", nome: "PC" }));
  return arquivo;
};
const MIN = 60_000;

function guarda(arquivo: string) {
  let t = 1_000_000;
  const g = criarGuarda({ ler: () => lerContrasenha(arquivo), agora: () => t });
  return { g, avancar: (ms: number) => (t += ms) };
}

test("sem_contrasenha_recusa_com_mensagem", async () => {
  const { g } = guarda(novoConfig());
  await assert.rejects(g.desbloquear("x"), { message: "Defina a contrasenha no painel Conexão." });
});

test("senha_certa_libera_e_errada_recusa", async () => {
  const arquivo = novoConfig();
  await definirContrasenha(arquivo, "segredo-forte");
  const { g } = guarda(arquivo);
  await assert.rejects(g.desbloquear("errada123"), { message: "Contrasenha incorreta." });
  const r = await g.desbloquear("segredo-forte");
  assert.equal(r.validadeMs, 1_800_000);
  assert.match(r.liberacao, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(typeof g.conferir(r.liberacao), "string");
  assert.throws(() => g.conferir(undefined), { message: "bloqueado" });
  assert.throws(() => g.conferir("inventada"), { message: "bloqueado" });
});

test("liberacao_vence_apos_30_min_sem_uso", async () => {
  const arquivo = novoConfig();
  await definirContrasenha(arquivo, "segredo-forte");
  const { g, avancar } = guarda(arquivo);
  const vencidas: string[] = [];
  g.aoVencer((h) => vencidas.push(h));
  const { liberacao } = await g.desbloquear("segredo-forte");
  avancar(20 * MIN);
  const hash = g.conferir(liberacao); // renova
  avancar(30 * MIN - 1);
  assert.equal(g.conferir(liberacao), hash); // renova de novo
  avancar(30 * MIN);
  g.varrer();
  assert.deepEqual(vencidas, [hash]);
  assert.throws(() => g.conferir(liberacao), { message: "bloqueado" });
});

test("cinco_erros_bloqueiam_por_5_min", async () => {
  const arquivo = novoConfig();
  await definirContrasenha(arquivo, "segredo-forte");
  const { g, avancar } = guarda(arquivo);
  for (let i = 0; i < 5; i++) await assert.rejects(g.desbloquear("errada123"), { message: "Contrasenha incorreta." });
  await assert.rejects(g.desbloquear("segredo-forte"), { message: "Muitas tentativas. Tente de novo em 5 min." });
  avancar(5 * MIN);
  assert.ok((await g.desbloquear("segredo-forte")).liberacao);
});

test("trocar_contrasenha_invalida_liberacoes", async () => {
  const arquivo = novoConfig();
  await definirContrasenha(arquivo, "segredo-forte");
  const { g } = guarda(arquivo);
  const vencidas: string[] = [];
  g.aoVencer((h) => vencidas.push(h));
  const { liberacao } = await g.desbloquear("segredo-forte");
  const hash = g.conferir(liberacao);
  await definirContrasenha(arquivo, "outra-senha-boa");
  assert.throws(() => g.conferir(liberacao), { message: "bloqueado" });
  assert.deepEqual(vencidas, [hash]);
});

test("bloquear_encerra_a_liberacao", async () => {
  const arquivo = novoConfig();
  await definirContrasenha(arquivo, "segredo-forte");
  const { g } = guarda(arquivo);
  const { liberacao } = await g.desbloquear("segredo-forte");
  g.bloquear(liberacao);
  assert.throws(() => g.conferir(liberacao), { message: "bloqueado" });
});

test("hash_nao_guarda_a_senha", async () => {
  const arquivo = novoConfig();
  await definirContrasenha(arquivo, "segredo-forte");
  const texto = readFileSync(arquivo, "utf8");
  assert.ok(!texto.includes("segredo-forte"));
  const c = JSON.parse(texto);
  assert.equal(c.token, "t"); // o resto do ponte.json fica
  assert.ok(c.contrasenha.sal && c.contrasenha.hash);
  await assert.rejects(definirContrasenha(arquivo, "curta"), { message: /8 caracteres/ });
});

test("cli_contrasenha_apaga_o_arquivo_mesmo_no_erro", () => {
  const arquivo = novoConfig();
  const tmp = join(pasta, "senha.tmp");
  const rodar = () =>
    execFileSync(process.execPath, [join(import.meta.dirname, "principal.ts"), "contrasenha", "--arquivo", tmp], {
      env: { ...process.env, HERDR_PONTE_CONFIG: arquivo },
      stdio: "pipe",
    });
  writeFileSync(tmp, "abc");
  assert.throws(rodar);
  assert.equal(existsSync(tmp), false);
  writeFileSync(tmp, "segredo-forte\n");
  rodar();
  assert.equal(existsSync(tmp), false);
  assert.ok(JSON.parse(readFileSync(arquivo, "utf8")).contrasenha.hash);
});

test("tentativas_simultaneas_nao_furam_o_limite", async () => {
  const arquivo = novoConfig();
  await definirContrasenha(arquivo, "segredo-forte");
  const { g } = guarda(arquivo);
  // 10 erradas de uma vez e a certa logo atrás: a certa já cai no bloqueio
  const erradas = Array.from({ length: 10 }, () => g.desbloquear("errada123").then(() => "ok", (e: Error) => e.message));
  const certa = g.desbloquear("segredo-forte").then(() => "ok", (e: Error) => e.message);
  const r = await Promise.all(erradas);
  assert.equal(r.filter((m) => m === "Contrasenha incorreta.").length, 5);
  assert.equal(r.filter((m) => m.startsWith("Muitas tentativas")).length, 5);
  assert.match(await certa, /^Muitas tentativas/);
});
