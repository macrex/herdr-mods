<script setup lang="ts">
// O painel direito do computador aberto. No desktop os botões Files / Changes / Conversas ficam na barra de abas,
// como no herdr-app; aqui o seletor só aparece na gaveta do celular (`seletor`).
import Changes from "./Changes.vue";
import Conversas from "./Conversas.vue";
import Files from "./Files.vue";
import { BOTOES_PAINEL, type Painel } from "./util";

// `pasta` e `maquina` são os do espaço escolhido: o estado dos terminais não traz cwd, então Files e Changes
// começam na pasta do espaço (a mesma que o herdr-app usa como raiz do espaço).
defineProps<{ computador: string; maquina: string | null; pasta: string; maquinas?: Array<string | null>; painel: Painel; seletor?: boolean }>();
defineEmits<{ escolher: [id: Painel] }>();
</script>

<template>
  <div class="painel">
    <nav v-if="seletor" class="seletor-painel" aria-label="Painel direito">
      <button
        v-for="b in BOTOES_PAINEL"
        :key="b.id"
        :data-painel="b.id"
        :data-ativo="String(painel === b.id)"
        :class="{ ativo: painel === b.id }"
        @click="$emit('escolher', b.id)"
      >
        {{ b.rotulo }}
      </button>
    </nav>
    <div class="conteudo">
      <Files v-if="painel === 'files'" :computador="computador" :maquina="maquina" :pasta="pasta" />
      <Changes v-else-if="painel === 'changes'" :computador="computador" :maquina="maquina" :pasta="pasta" />
      <Conversas v-else :computador="computador" :maquina="maquina" :pasta="pasta" :maquinas="maquinas" />
    </div>
  </div>
</template>

<style scoped>
.painel { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.seletor-painel { display: flex; gap: 2px; padding: 4px 8px; border-bottom: 1px solid var(--border); }
.seletor-painel button { border: 0; background: none; cursor: pointer; padding: 4px 8px; border-radius: 6px; color: var(--muted); }
.seletor-painel button:hover { background: var(--hover); }
.seletor-painel button.ativo { background: var(--selected); color: var(--foreground); }
.conteudo { flex: 1; min-height: 0; }
</style>
