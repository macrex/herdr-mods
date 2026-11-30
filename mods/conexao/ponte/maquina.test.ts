import { test } from "node:test";
import assert from "node:assert/strict";
import { criarArquivos } from "./arquivos.ts";
import { ErroCore } from "./core.ts";
import { criarMaquinas } from "./maquina.ts";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const exec = (stdout: string, code = 0) => ({ code, stdout: b64(stdout), stderr: b64(""), truncated: false, timed_out: false, ms: 1 });

test("arquivos_listar_remoto_pelo_core", async () => {
  const chamadas: [string, any][] = [];
  const core = async (metodo: string, params: any) => {
    chamadas.push([metodo, params]);
    return exec(JSON.stringify([["b.txt", false], [".git", true], ["Zeta", true], ["alfa", true]]));
  };
  const lista = await criarArquivos(criarMaquinas(core)).listar({ maquina: "fedora", pasta: "/home/u" });
  assert.deepEqual(lista, [{ nome: "alfa", pasta: true }, { nome: "Zeta", pasta: true }, { nome: "b.txt", pasta: false }]);
  assert.equal(chamadas[0][0], "machine.exec");
  assert.equal(chamadas[0][1].on, "fedora");
  assert.deepEqual(chamadas[0][1].argv.slice(0, 2), ["python3", "-c"]);
  assert.equal(chamadas[0][1].argv.at(-1), "/home/u");
});

test("arquivos_listar_remoto_cai_para_python_se_python3_nao_existe", async () => {
  const usados: string[] = [];
  const core = async (_m: string, p: any) => {
    usados.push(p.argv[0]);
    if (p.argv[0] === "python3") throw new ErroCore("cannot start python3: No such file or directory (os error 2)", "spawn_failed");
    return exec(JSON.stringify([["a", true]]));
  };
  assert.deepEqual(await criarArquivos(criarMaquinas(core)).listar({ maquina: "win", pasta: "C:\\x" }), [{ nome: "a", pasta: true }]);
  assert.deepEqual(usados, ["python3", "python"]);
});

test("arquivos_ler_remoto_pelo_core_e_recusa_acima_de_1mb", async () => {
  let texto = "olá ✓";
  const chamadas: [string, any][] = [];
  const core = async (metodo: string, params: any) => { chamadas.push([metodo, params]); return { text: texto, first: 1, last: 1, lines: 1 }; };
  const a = criarArquivos(criarMaquinas(core));
  assert.deepEqual(await a.ler({ maquina: "fedora", caminho: "/etc/x" }), { texto: "olá ✓" });
  assert.deepEqual(chamadas[0], ["file.read", { path: "/etc/x", on: "fedora" }]);
  texto = "x".repeat(1024 * 1024 + 1);
  await assert.rejects(a.ler({ maquina: "fedora", caminho: "/etc/y" }), /1 MB/);
});
