<script setup>
import { ref } from 'vue'
import Header from "@/components/Header.vue";
import BankInfoPanel from "@/components/BankInfoPanel.vue";
import BankMapPanel from "@/components/BankMapPanel.vue";
import AIPanel from "@/components/AIPanel.vue";

const searchFilters = ref(null)
const selectedState = ref('')
const mapInstitution = ref(null)
</script>

<template>
  <Header></Header>
  <main>
    <div class="branch-explorer">
      <BankInfoPanel
        @search-context="searchFilters = $event"
        @state-changed="selectedState = $event"
        @map-results="mapInstitution = $event"
      />
      <BankMapPanel :state="selectedState" :institution="mapInstitution" />
    </div>
    <AIPanel :filters="searchFilters" />
  </main>
</template>

<style scoped>
.branch-explorer {
  display: grid;
  gap: 1.25rem;
  align-items: start;
}

@media (min-width: 58rem) {
  .branch-explorer {
    grid-template-columns: minmax(18rem, 2fr) minmax(0, 3fr);
  }
}
</style>
