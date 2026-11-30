<script setup lang="ts">
import { ref } from "vue";
import type { Aba } from "../stores/computador";
import { iconeDoApp, svgDe } from "./icones";

defineProps<{ abas: Aba[]; ativa: string }>();
const emit = defineEmits<{ escolher: [id: string]; nova: []; fechar: [id: string] }>();

// Como no herdr-app: a aba com o agente mostra o ícone do programa, e a de nome automático ("1", "2")
// mostra o título do agente no lugar do número.
const agenteDe = (a: Aba) => a.terminals?.find((t) => t.app);
const rotulo = (a: Aba) => {
  const ag = agenteDe(a);
  return /^\d+$/.test(a.name) && ag ? ag.name || ag.app || a.name : a.name;
};
const icone = (a: Aba) => {
  const ag = agenteDe(a);
  return ag ? iconeDoApp(ag.app) : "";
};

// Fechar uma aba com terminais encerra os terminais no PC: pede confirmação, como o herdr-app.
const pendente = ref("");
function pedirFechar(a: Aba) {
  if (a.terminals?.length) pendente.value = a.id;
  else emit("fechar", a.id);
}
function confirmar() {
  emit("fechar", pendente.value);
  pendente.value = "";
}
</script>

<template>
  <div class="barra-abas">
    <div
      v-for="a in abas"
      :key="a.id"
      class="aba"
      :class="{ ativa: a.id === ativa }"
      :data-aba="a.id"
      :data-ativo="String(a.id === ativa)"
    >
      <span v-if="icone(a)" class="icone" :data-icone="icone(a)" aria-hidden="true" @click="$emit('escolher', a.id)" v-html="svgDe(icone(a))"></span>
      <button class="nome" data-aba-nome @click="$emit('escolher', a.id)">{{ rotulo(a) }}</button>
      <button class="fechar" data-aba-fechar title="Fechar aba" aria-label="Fechar aba" @click="pedirFechar(a)">×</button>
    </div>
    <span v-if="pendente" class="confirmar" role="alertdialog">
      Fechar a aba e encerrar os terminais?
      <button data-confirmar-sim @click="confirmar">Fechar</button>
      <button data-confirmar-nao @click="pendente = ''">Cancelar</button>
    </span>
    <button class="nova" data-aba-nova title="Nova aba" aria-label="Nova aba" @click="$emit('nova')">+</button>
  </div>
</template>

<style scoped>
.barra-abas { display: flex; align-items: center; gap: 2px; padding: 4px 8px; overflow-x: auto; background: var(--chrome); border-bottom: 1px solid var(--border); }
.aba { display: flex; align-items: center; border-radius: 6px; }
.aba.ativa { background: var(--selected); }
.icone { width: 14px; height: 14px; margin-left: 8px; display: grid; flex: none; cursor: pointer; color: var(--foreground); }
.icone :deep(svg) { width: 14px; height: 14px; }
.icone + .nome { padding-left: 6px; }
button { border: 0; background: none; cursor: pointer; padding: 4px 8px; border-radius: 6px; white-space: nowrap; }
button:hover { background: var(--hover); }
.confirmar { display: flex; align-items: center; gap: 4px; margin-left: 8px; color: var(--blocked); white-space: nowrap; }
.fechar, .nova { color: var(--muted); }
.fechar { padding: 4px 6px; }
</style>
