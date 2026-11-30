<script setup lang="ts">
defineProps<{ maquina: string; branch?: string | null; agentes: number }>();
</script>

<template>
  <footer class="barra-status">
    <span>{{ maquina }}</span>
    <span v-if="branch">{{ branch }}</span>
    <span class="direita">{{ agentes }} {{ agentes === 1 ? "agente" : "agentes" }}</span>
  </footer>
</template>

<style scoped>
.barra-status { display: flex; gap: 16px; padding: 4px 12px; font-size: 11px; color: var(--muted); background: var(--chrome); border-top: 1px solid var(--border); }
.direita { margin-left: auto; }
</style>
