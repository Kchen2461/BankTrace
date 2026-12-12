<script setup>
import { ref, watch } from 'vue'
import stateNames from '@/assets/states.txt?raw'
import BankInfo from './BankInfo.vue'

const emit = defineEmits(['search-context', 'state-changed', 'map-results', 'branch-selected'])

const earliestDate = '2010-01-01'
const states = stateNames.trim().split(/\r?\n/).map((line) => line.split(' - '))
const bankName = ref('')
const selectedState = ref('')
const startDate = ref('')
const endDate = ref('')
const institutions = ref([])
const loading = ref(false)
const error = ref('')
const searched = ref(false)

watch(selectedState, (state) => emit('state-changed', state))

function fillExampleFilters() {
  bankName.value = 'Wells Fargo'
  selectedState.value = 'GA'
  startDate.value = '2010-01-01'
  endDate.value = '2026-12-31'
}

async function search() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  institutions.value = []
  searched.value = false
  emit('search-context', null)
  emit('map-results', null)

  try {
    const filters = {
      bankName: bankName.value.trim(),
      state: selectedState.value,
      startDate: startDate.value,
      endDate: endDate.value,
    }
    const params = new URLSearchParams(filters)
    const response = await fetch('/api/institutions?' + params)
    if (!response.headers.get('content-type')?.includes('application/json')) {
      if (response.status === 404) {
        throw new Error('BankTrace API route was not found. Restart the Express server from the project root.')
      }
      throw new Error('Could not reach the BankTrace API. Check that Express is running on port 3000 and open the app through Vite.')
    }
    const result = await response.json()
    if (!response.ok) throw new Error(result.error)

    institutions.value = result.institutions
    emit('map-results', institutions.value[0] ?? null)
    searched.value = true
    if (institutions.value.length) emit('search-context', filters)
  } catch (cause) {
    error.value = cause instanceof SyntaxError
      ? 'Could not read the BankTrace API response.'
      : cause.message || 'Could not load banks.'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <section id="banks-panel" class="panel bank-panel" aria-labelledby="banks-heading">
    <h1 id="banks-heading">Bank branch activity</h1>
    <form id="filter" @submit.prevent="search()">
      <label class="full-width">
        Bank name
        <input v-model="bankName" type="search" placeholder="Defaults to Wells Fargo" maxlength="150">
      </label>
      <label class="full-width">
        Branch state
        <select v-model="selectedState" required>
          <option value="" disabled>Select a state</option>
          <option v-for="[code, name] in states" :key="code" :value="code">{{ name }}</option>
        </select>
      </label>
      <label>
        Start date
        <input v-model="startDate" type="date" :min="earliestDate" :max="endDate || undefined" required>
      </label>
      <label>
        End date
        <input v-model="endDate" type="date" :min="startDate || earliestDate" required>
      </label>
      <div class="filter-actions full-width">
        <button class="button" type="submit" :disabled="loading">Search</button>
        <button class="button button--secondary" type="button" @click="fillExampleFilters">Fill Wells Fargo example</button>
      </div>
    </form>

    <div id="results" :aria-busy="loading">
      <p v-if="loading" class="notice" role="status">Loading FDIC records…</p>
      <p v-if="error" class="notice notice--error" role="alert">{{ error }}</p>
      <p v-if="searched && !institutions.length" class="notice">
        No FDIC evidence of branch activity was found for this bank, state, and date range.
      </p>
      <template v-if="institutions.length">
        <BankInfo
          v-for="institution in institutions"
          :key="institution.CERT"
          :record="institution"
          @branch-selected="emit('branch-selected', $event)"
        />
      </template>
    </div>
  </section>
</template>

<style scoped>
.bank-panel, #results, form {
  display: grid;
  gap: 0.9rem;
}

form {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.full-width {
  grid-column: 1 / -1;
}

.filter-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.55rem;
}

#results:empty {
  display: none;
}

label {
  display: grid;
  gap: 0.32rem;
  color: var(--muted);
  font-size: 0.875rem;
  font-weight: 600;
}
</style>
