<script setup>
import { ref } from 'vue'
import Header from "@/components/Header.vue";
import BankInfoPanel from "@/components/BankInfoPanel.vue";
import BankMapPanel from "@/components/BankMapPanel.vue";
import AIPanel from "@/components/AIPanel.vue";

const searchFilters = ref(null)
const selectedState = ref('')
const mapInstitution = ref(null)
const branchFocus = ref(null)

function setMapResults(institution) {
  mapInstitution.value = institution
  branchFocus.value = null
}
</script>

<template>
  <Header></Header>
  <main class="frame workspace">
    <div class="branch-explorer">
      <BankInfoPanel
        @search-context="searchFilters = $event"
        @state-changed="selectedState = $event"
        @map-results="setMapResults"
        @branch-selected="branchFocus = { id: $event }"
      />
      <BankMapPanel :state="selectedState" :institution="mapInstitution" :branch-focus="branchFocus" />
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

.workspace {
  display: grid;
  gap: 1.25rem;
  padding-block: clamp(1rem, 3vw, 2rem) 3rem;
}

@media (min-width: 58rem) {
  .branch-explorer {
    grid-template-columns: minmax(19rem, 1fr) minmax(0, 2fr);
  }

  .branch-explorer > :last-child {
    position: sticky;
    top: 1.25rem;
  }
}
</style>
