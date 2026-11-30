import { defineStore } from "pinia";
import { ref } from "vue";
import type { CodigoPareamento, Computador } from "../../../protocolo";
import { conexao } from "../api/conexao";
import * as rest from "../api/rest";

export const useComputadoresStore = defineStore("computadores", () => {
  const lista = ref<Computador[]>([]);
  const carregado = ref(false);
  const erro = ref("");
  const codigo = ref<CodigoPareamento | null>(null);
  let iniciado = false;

  async function carregar() {
    try {
      const antes = new Set(lista.value.map((c) => c.id));
      lista.value = await rest.listarComputadores();
      // Apareceu computador novo com um código na tela: foi o pareamento, o código já não serve.
      if (codigo.value && carregado.value && lista.value.some((c) => !antes.has(c.id))) codigo.value = null;
      erro.value = "";
    } catch (e) {
      erro.value = (e as Error).message;
    } finally {
      carregado.value = true;
    }
  }

  /** Atualiza a lista quando uma ponte entra ou sai e acompanha o app aberto/fechado pelos avisos de estado. */
  function iniciar() {
    if (iniciado) return;
    iniciado = true;
    conexao.ouvir("ponte.online", () => void carregar());
    conexao.ouvir("ponte.offline", () => void carregar());
    conexao.ouvir("estado.mudou", (a) => {
      const c = lista.value.find((x) => x.id === a.computador);
      if (c) c.appAberto = (a.dados as { herdrApp?: string } | undefined)?.herdrApp === "aberto";
    });
    conexao.aoConectar(() => void carregar());
  }

  async function novoCodigo() {
    erro.value = "";
    try {
      codigo.value = await rest.criarCodigo();
    } catch (e) {
      erro.value = (e as Error).message;
    }
  }

  async function revogar(id: string) {
    try {
      await rest.revogarComputador(id);
      await carregar();
    } catch (e) {
      erro.value = (e as Error).message;
    }
  }

  return { lista, carregado, erro, codigo, carregar, iniciar, novoCodigo, revogar };
});
