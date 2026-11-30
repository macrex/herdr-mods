<script setup lang="ts">
import type { Agente, Espaco } from "../stores/computador";
import ListaAgentes from "./ListaAgentes.vue";
import ListaEspacos from "./ListaEspacos.vue";

defineProps<{ espacos: Espaco[]; ativo: string; precisam: string[]; agentes: Agente[]; agora: number; minima?: boolean }>();
defineEmits<{ espaco: [id: string]; agente: [agente: Agente]; minimizar: [] }>();
</script>

<template>
  <nav class="barra-lateral" :class="{ minima }" data-barra-lateral>
    <ListaEspacos :espacos="espacos" :ativo="ativo" :precisam="precisam" :minima="minima" @escolher="$emit('espaco', $event)" @minimizar="$emit('minimizar')" />
    <ListaAgentes :agentes="agentes" :agora="agora" :minima="minima" @escolher="$emit('agente', $event)" />
  </nav>
</template>

<style scoped>
.barra-lateral { height: 100%; overflow-y: auto; background: var(--chrome); }
</style>
