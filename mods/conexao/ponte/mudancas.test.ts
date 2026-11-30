import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarMudancas, interpretarStatus } from "./mudancas.ts";

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdio: "pipe" });

async function repo() {
  const dir = await mkdtemp(join(tmpdir(), "ponte-git-"));
  git(dir, "init", "-q");
  await writeFile(join(dir, "velho.txt"), "um\ndois\n");
  await writeFile(join(dir, "apagar.txt"), "x\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "inicial");
  await writeFile(join(dir, "velho.txt"), "um\ndois\ntrês\n");
  await writeFile(join(dir, "novo.txt"), "novo\n");
  await rm(join(dir, "apagar.txt"));
  return dir;
}

test("mudancas_lista_novo_e_alterado", async () => {
  const dir = await repo();
  try {
    const r = await criarMudancas().listar({ maquina: null, pasta: dir });
    assert.deepEqual(
      [...r].sort((a, b) => a.arquivo.localeCompare(b.arquivo)),
      [
        { arquivo: "apagar.txt", codigo: "D" },
        { arquivo: "novo.txt", codigo: "A" },
        { arquivo: "velho.txt", codigo: "M" },
      ],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("diff_de_um_arquivo", async () => {
  const dir = await repo();
  try {
    const m = criarMudancas();
    const alterado = (await m.diff({ maquina: null, pasta: dir, arquivo: "velho.txt" })).diff;
    assert.match(alterado, /\+três/);
    assert.doesNotMatch(alterado, /novo\.txt/);
    const novo = (await m.diff({ maquina: null, pasta: dir, arquivo: "novo.txt" })).diff;
    assert.match(novo, /\+novo/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("interpretarStatus_renomeado_conflito_e_removido", () => {
  const saida = ["R  novo.txt", "velho.txt", "UU conflito.txt", " D apagado.txt", "AA ambos.txt", "MM misto.txt", "?? solto.txt", ""].join("\0");
  assert.deepEqual(interpretarStatus(saida), [
    { arquivo: "novo.txt", codigo: "M" },
    { arquivo: "conflito.txt", codigo: "U" },
    { arquivo: "apagado.txt", codigo: "D" },
    { arquivo: "ambos.txt", codigo: "U" },
    { arquivo: "misto.txt", codigo: "M" },
    { arquivo: "solto.txt", codigo: "A" },
  ]);
});

test("diff_acima_de_1_mb_da_erro_claro", async () => {
  // Um diff maior que o maxPayload do servidor derrubaria a ponte (1009) e todos os fluxos.
  const grande = "+" + "x".repeat(1024 * 1024) + "\n";
  for (const rastreado of [true, false]) {
    const m = criarMudancas({
      async exec(_maq, argv) {
        if (argv.includes("rev-parse")) return { code: 0, stdout: "/repo\n", stderr: "" };
        if (argv.includes("ls-files")) return { code: rastreado ? 0 : 1, stdout: "", stderr: "" };
        return { code: rastreado ? 0 : 1, stdout: grande, stderr: "" };
      },
      listar: async () => [],
      lerTexto: async () => "",
    } as any);
    await assert.rejects(m.diff({ maquina: null, pasta: "/repo", arquivo: "a.bin" }), /maior que 1 MB/);
  }
});
