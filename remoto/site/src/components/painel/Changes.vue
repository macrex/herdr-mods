<script setup lang="ts">
// Changes: arquivos alterados do repositório da pasta e o diff do escolhido (+ verde, - vermelho). Só leitura.
import { computed, ref, watch } from "vue";
import { conexao } from "../../api/conexao";

type Mudanca = { arquivo: string; codigo: string };

const props = defineProps<{ computador: string; maquina: string | null; pasta: string }>();

const lista = ref<Mudanca[]>([]);
const escolhido = ref("");
const diff = ref("");
const erro = ref("");
const carregando = ref(false);
let vez = 0;

async function carregar() {
  const minha = ++vez;
  erro.value = "";
  escolhido.value = "";
  diff.value = "";
  lista.value = [];
  if (!props.pasta) return;
  carregando.value = true;
  try {
    const r = await conexao.pedir(props.computador, "mudancas.listar", { maquina: props.maquina, pasta: props.pasta });
    if (minha === vez) lista.value = Array.isArray(r) ? (r as Mudanca[]) : [];
  } catch (e) {
    if (minha === vez) erro.value = (e as Error).message;
  } finally {
    if (minha === vez) carregando.value = false;
  }
}
watch(() => [props.computador, props.maquina, props.pasta], carregar, { immediate: true });

// A leitura do diff tem contador próprio: não derruba a lista que acabou de chegar.
let vezDiff = 0;
async function ver(arquivo: string) {
  const minha = ++vezDiff;
  escolhido.value = arquivo;
  diff.value = "";
  erro.value = "";
  try {
    const r = (await conexao.pedir(props.computador, "mudancas.diff", { maquina: props.maquina, pasta: props.pasta, arquivo })) as { diff: string };
    if (minha === vezDiff) diff.value = r.diff;
  } catch (e) {
    if (minha === vezDiff) erro.value = (e as Error).message;
  }
}

// Cabeçalhos "---"/"+++" do diff não são linhas adicionadas nem removidas.
const linhas = computed(() =>
  diff.value.split("\n").map((texto) => {
    const cabecalho = texto.startsWith("+++") || texto.startsWith("---");
    const tipo = cabecalho ? "cab" : texto.startsWith("+") ? "mais" : texto.startsWith("-") ? "menos" : texto.startsWith("@@") ? "bloco" : "";
    return { texto, tipo };
  }),
);
const rotulo: Record<string, string> = { A: "Novo", M: "Alterado", D: "Removido", U: "Conflito" };
</script>

<template>
  <div class="changes">
    <div class="topo">
      <span>{{ lista.length }} alterado(s)</span>
      <button data-atualizar title="Atualizar" aria-label="Atualizar" @click="carregar">{{ carregando ? "…" : "↻" }}</button>
    </div>
    <p v-if="erro" class="erro">{{ erro }}</p>
    <p v-else-if="!carregando && !lista.length" class="vazio">Nenhuma mudança.</p>
    <ul class="lista">
      <li v-for="m in lista" :key="m.arquivo">
        <button class="item" :class="{ ativo: m.arquivo === escolhido }" :data-mudanca="m.arquivo" :title="m.arquivo" @click="ver(m.arquivo)">
          <span class="codigo" :data-codigo="m.codigo" :title="rotulo[m.codigo] ?? m.codigo">{{ m.codigo }}</span>{{ m.arquivo }}
        </button>
      </li>
    </ul>
    <div v-if="escolhido" class="diff" data-diff>
      <span v-for="(l, i) in linhas" :key="i" class="linha" :class="l.tipo">{{ l.texto }}</span>
    </div>
  </div>
</template>

<style scoped>
.changes { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.topo { display: flex; justify-content: space-between; padding: 6px 10px; color: var(--muted); font-size: 11px; }
.topo button { border: 0; background: none; cursor: pointer; color: var(--muted); }
.erro { margin: 0; padding: 4px 10px; color: var(--blocked); }
.vazio { margin: 0; padding: 8px 10px; color: var(--muted); }
.lista { list-style: none; margin: 0; padding: 0; overflow: auto; max-height: 40%; flex: none; }
.item { display: block; width: 100%; text-align: left; border: 0; background: none; cursor: pointer; padding: 3px 10px; color: var(--foreground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item:hover { background: var(--hover); }
.item.ativo { background: var(--selected); }
.codigo { display: inline-block; width: 18px; font-weight: 600; color: var(--muted); }
.codigo[data-codigo="A"], .codigo[data-codigo="U"] { color: var(--ansi2); }
.codigo[data-codigo="M"] { color: var(--ansi3); }
.codigo[data-codigo="D"] { color: var(--ansi1); }
.diff { flex: 1; min-height: 0; overflow: auto; border-top: 1px solid var(--border); padding: 6px 0; font-family: ui-monospace, Consolas, monospace; font-size: 12px; user-select: text; }
.linha { display: block; padding: 0 10px; white-space: pre; min-height: 1em; }
.mais { background: color-mix(in srgb, var(--ansi2) 18%, transparent); color: var(--ansi10); }
.menos { background: color-mix(in srgb, var(--ansi1) 18%, transparent); color: var(--ansi9); }
.bloco { color: var(--ansi6); }
.cab { color: var(--muted); }
</style>
