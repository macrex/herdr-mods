<script setup lang="ts">
// Files: árvore da pasta do espaço (abrir/fechar pastas) e o texto do arquivo escolhido. Só leitura.
import { ref, watch } from "vue";
import { conexao } from "../../api/conexao";
import { juntar } from "./util";

type Entrada = { nome: string; pasta: boolean };
type No = Entrada & { caminho: string; aberto: boolean; carregando: boolean; filhos: No[] | null; nivel: number };

const props = defineProps<{ computador: string; maquina: string | null; pasta: string }>();

const raiz = ref<No[]>([]);
const erro = ref("");
const aberto = ref<{ caminho: string; texto: string } | null>(null);
const lista = ref<No[]>([]);
let vez = 0; // recarregar a raiz invalida tudo o que estava em andamento (listas e leituras)
let vezLer = 0;

const montar = (itens: Entrada[], base: string, nivel: number): No[] =>
  itens.map((e) => ({ ...e, caminho: juntar(base, e.nome), aberto: false, carregando: false, filhos: null, nivel }));

async function listar(pasta: string) {
  const r = await conexao.pedir(props.computador, "arquivos.listar", { maquina: props.maquina, pasta });
  return Array.isArray(r) ? (r as Entrada[]) : [];
}

async function carregarRaiz() {
  const minha = ++vez;
  vezLer++;
  erro.value = "";
  aberto.value = null;
  raiz.value = [];
  if (!props.pasta) return;
  try {
    const itens = await listar(props.pasta);
    if (minha === vez) raiz.value = montar(itens, props.pasta, 0);
  } catch (e) {
    if (minha === vez) erro.value = (e as Error).message;
  }
}
watch(() => [props.computador, props.maquina, props.pasta], carregarRaiz, { immediate: true });

/** A lista plana do que está visível: pastas abertas mostram os filhos logo abaixo. */
function achatar(nos: No[], saida: No[] = []): No[] {
  for (const n of nos) {
    saida.push(n);
    if (n.pasta && n.aberto && n.filhos) achatar(n.filhos, saida);
  }
  return saida;
}
watch(raiz, () => (lista.value = achatar(raiz.value)), { deep: true, immediate: true });

async function clicar(n: No) {
  erro.value = "";
  const geracao = vez;
  if (n.pasta) {
    n.aberto = !n.aberto;
    if (n.aberto && !n.filhos) {
      n.carregando = true;
      try {
        const filhos = montar(await listar(n.caminho), n.caminho, n.nivel + 1);
        if (geracao === vez) n.filhos = filhos;
      } catch (e) {
        if (geracao === vez) {
          n.aberto = false;
          erro.value = (e as Error).message;
        }
      } finally {
        n.carregando = false;
      }
    }
    return;
  }
  const minha = ++vezLer;
  try {
    const r = (await conexao.pedir(props.computador, "arquivos.ler", { maquina: props.maquina, caminho: n.caminho })) as { texto: string };
    if (minha === vezLer) aberto.value = { caminho: n.caminho, texto: r.texto };
  } catch (e) {
    if (minha === vezLer) erro.value = (e as Error).message;
  }
}
</script>

<template>
  <div class="files">
    <div class="topo">
      <p class="pasta" :title="pasta">{{ pasta || "Sem pasta" }}</p>
      <button data-atualizar title="Atualizar" aria-label="Atualizar" @click="carregarRaiz">↻</button>
    </div>
    <p v-if="erro" class="erro">{{ erro }}</p>
    <ul class="arvore">
      <li v-for="n in lista" :key="n.caminho">
        <button
          class="no"
          :style="{ paddingLeft: 8 + n.nivel * 14 + 'px' }"
          :data-pasta="n.pasta ? n.nome : undefined"
          :data-arquivo="n.pasta ? undefined : n.nome"
          :title="n.caminho"
          @click="clicar(n)"
        >
          <span class="seta">{{ n.pasta ? (n.carregando ? "…" : n.aberto ? "▾" : "▸") : "" }}</span>{{ n.nome }}
        </button>
      </li>
    </ul>
    <section v-if="aberto" class="visualizacao">
      <header>
        <span :title="aberto.caminho">{{ aberto.caminho }}</span>
        <button data-fechar-arquivo title="Fechar arquivo" aria-label="Fechar arquivo" @click="aberto = null">×</button>
      </header>
      <pre data-visualizacao>{{ aberto.texto }}</pre>
    </section>
  </div>
</template>

<style scoped>
.files { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.topo { display: flex; align-items: center; }
.topo button { border: 0; background: none; cursor: pointer; color: var(--muted); padding: 0 10px; }
.pasta { flex: 1; min-width: 0; margin: 0; padding: 6px 10px; color: var(--muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.erro { margin: 0; padding: 4px 10px; color: var(--blocked); }
.arvore { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; min-height: 60px; }
.no { display: block; width: 100%; text-align: left; border: 0; background: none; cursor: pointer; padding: 3px 8px; color: var(--foreground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.no:hover { background: var(--hover); }
.seta { display: inline-block; width: 14px; color: var(--muted); }
.visualizacao { flex: 1; min-height: 0; display: flex; flex-direction: column; border-top: 1px solid var(--border); }
.visualizacao header { display: flex; align-items: center; gap: 6px; padding: 4px 10px; color: var(--muted); font-size: 11px; }
.visualizacao header span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.visualizacao header button { border: 0; background: none; cursor: pointer; color: var(--muted); }
pre { margin: 0; padding: 8px 10px; overflow: auto; flex: 1; font-size: 12px; white-space: pre; user-select: text; }
</style>
