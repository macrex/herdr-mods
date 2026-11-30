import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarArquivos } from "./arquivos.ts";

test("lista_pastas_antes_de_arquivos", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ponte-arq-"));
  try {
    await mkdir(join(dir, "zeta"));
    await mkdir(join(dir, "Alfa"));
    await mkdir(join(dir, ".git"));
    await writeFile(join(dir, "b.txt"), "b");
    await writeFile(join(dir, "A.txt"), "a");
    const { listar } = criarArquivos();
    assert.deepEqual(await listar({ maquina: null, pasta: dir }), [
      { nome: "Alfa", pasta: true },
      { nome: "zeta", pasta: true },
      { nome: "A.txt", pasta: false },
      { nome: "b.txt", pasta: false },
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("le_arquivo_e_recusa_acima_de_1mb", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ponte-arq-"));
  try {
    await writeFile(join(dir, "ok.txt"), "olá, mundo ✓");
    await writeFile(join(dir, "grande.txt"), "x".repeat(1024 * 1024 + 1));
    const { ler } = criarArquivos();
    assert.deepEqual(await ler({ maquina: null, caminho: join(dir, "ok.txt") }), { texto: "olá, mundo ✓" });
    await assert.rejects(ler({ maquina: null, caminho: join(dir, "grande.txt") }), /1 MB/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
