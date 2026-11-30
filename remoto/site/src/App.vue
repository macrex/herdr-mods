<script setup lang="ts">
import { useComputadoresStore } from "./stores/computadores";

useComputadoresStore().iniciar();
</script>

<template>
  <RouterView />
</template>
