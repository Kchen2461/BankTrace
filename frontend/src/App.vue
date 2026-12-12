<script setup>
import { ref } from 'vue'
import Header from "@/components/Header.vue";
import BankInfoPanel from "@/components/BankInfoPanel.vue";
import AIPanel from "@/components/AIPanel.vue";

const searchFilters = ref(null)
</script>

<template>
  <Header></Header>
  <BankInfoPanel @search-context="searchFilters = $event" />
  <AIPanel :filters="searchFilters" />
</template>

<style scoped>
</style>
