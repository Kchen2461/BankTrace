<script setup>
import { ref, watch } from 'vue'

const props = defineProps({
  filters: { type: Object, default: null },
})
const question = ref('')
const answer = ref('')
const sources = ref([])
const error = ref('')
const loading = ref(false)
let pendingRequest

watch(() => props.filters, () => {
  pendingRequest?.abort()
  answer.value = ''
  sources.value = []
  error.value = ''
})

async function ask() {
  if (!props.filters || !question.value.trim() || loading.value) return
  loading.value = true
  answer.value = ''
  sources.value = []
  error.value = ''
  const controller = new AbortController()
  pendingRequest = controller

  try {
    const response = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: question.value.trim(), filters: props.filters }),
      signal: controller.signal,
    })
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Could not reach the BankTrace AI endpoint. Check that Express is running.')
    }
    const result = await response.json()
    if (!response.ok) throw new Error(result.error)
    if (!controller.signal.aborted) {
      answer.value = result.answer
      sources.value = result.sources ?? []
    }
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause.message || 'Could not answer the question.'
  } finally {
    pendingRequest = undefined
    loading.value = false
  }
}
</script>

<template>
  <section aria-labelledby="ask-heading">
    <h2 id="ask-heading">Ask the archive</h2>
    <p v-if="!filters" id="ask-help">Search for a bank above to ask about its FDIC records.</p>
    <p v-else id="ask-help">
      Ask about {{ filters.bankName || 'Wells Fargo' }} in {{ filters.state }},
      {{ filters.startDate }} to {{ filters.endDate }}.
    </p>
    <form @submit.prevent="ask">
      <label for="bank-question">Your question</label>
      <textarea
        id="bank-question"
        v-model="question"
        aria-describedby="ask-help"
        placeholder="What does the FDIC record say about this branch?"
        maxlength="400"
        rows="3"
        required
        :disabled="!filters || loading"
      ></textarea>
      <button type="submit" :disabled="!filters || loading || !question.trim()">Ask</button>
    </form>
    <p v-if="loading" role="status">Looking up FDIC records…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="answer" class="answer" role="status">{{ answer }}</p>
    <section v-if="sources.length" aria-labelledby="answer-sources-heading">
      <h3 id="answer-sources-heading">Sources</h3>
      <ul>
        <li v-for="source in sources" :key="source.id">
          <a :href="source.url" target="_blank" rel="noopener noreferrer">{{ source.label }}</a>
        </li>
      </ul>
    </section>
  </section>
</template>

<style scoped>
form {
  display: grid;
  gap: 0.5rem;
  max-width: 38rem;
}

button {
  justify-self: start;
}

.answer {
  white-space: pre-wrap;
}
</style>
