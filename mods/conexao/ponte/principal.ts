import { parseArgs } from "node:util";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { caminhoConfig, parearComputador } from "./config.ts";
import { criarGuarda, definirContrasenha, lerContrasenha } from "./contrasenha.ts";
import { definirGuarda } from "./despacho.ts";
import { executarPonte } from "./conexao.ts";
import { registrarMetodosTerminal } from "./terminal.ts";
import { registrarMetodosApp } from "./app.ts";
import { registrarMetodosArquivos } from "./arquivos.ts";
import { registrarMetodosMudancas } from "./mudancas.ts";
import { registrarMetodosConversas } from "./conversas.ts";

export { registrar, avisar } from "./despacho.ts";

if (import.meta.main) {
  const [comando, ...resto] = process.argv.slice(2);
  if (comando === "parear") {
    const { values } = parseArgs({
      args: resto,
      options: { servidor: { type: "string" }, codigo: { type: "string" }, nome: { type: "string" } },
    });
    if (!values.servidor || !values.codigo || !values.nome) {
      console.error("Uso: node principal.ts parear --servidor URL --codigo N --nome NOME");
      process.exitCode = 2;
    } else try {
      const c = await parearComputador({ servidor: values.servidor, codigo: values.codigo, nome: values.nome });
      console.log(`Pareado como "${c.nome}" (${c.computadorId}).`);
    } catch (e) {
      console.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    }
  } else if (comando === "contrasenha") {
    // A senha chega num arquivo temporário (nunca em argumento, que aparece na lista de processos);
    // o arquivo é apagado sempre, dê certo ou não.
    const { values } = parseArgs({ args: resto, options: { arquivo: { type: "string" } } });
    if (!values.arquivo) {
      console.error("Uso: node principal.ts contrasenha --arquivo CAMINHO");
      process.exitCode = 2;
    } else try {
      const senha = readFileSync(values.arquivo, "utf8").replace(/\r?\n$/, "");
      rmSync(values.arquivo, { force: true });
      await definirContrasenha(caminhoConfig(), senha);
      console.log("Contrasenha definida.");
    } catch (e) {
      if (existsSync(values.arquivo)) rmSync(values.arquivo, { force: true });
      console.error(e instanceof Error ? e.message : String(e));
      process.exit(1);
    }
  } else {
    const guarda = criarGuarda({ ler: () => lerContrasenha(caminhoConfig()) });
    definirGuarda(guarda);
    setInterval(() => guarda.varrer(), 60_000).unref();
    registrarMetodosTerminal(undefined, guarda.aoVencer);
    registrarMetodosApp();
    registrarMetodosArquivos();
    registrarMetodosMudancas();
    registrarMetodosConversas();
    process.exit(await executarPonte());
  }
}
