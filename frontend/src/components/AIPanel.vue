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
  <section class="panel archive" aria-labelledby="ask-heading">
    <h2 id="ask-heading">Ask the archive</h2>
    <p v-if="!filters" id="ask-help" class="hint">Search for a bank above to ask about its FDIC records.</p>
    <p v-else id="ask-help" class="hint">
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
      <button class="button" type="submit" :disabled="!filters || loading || !question.trim()">Ask</button>
    </form>
    <p v-if="loading" class="notice" role="status">Looking up FDIC records…</p>
    <p v-if="error" class="notice notice--error" role="alert">{{ error }}</p>
    <p v-if="answer" class="answer" role="status">{{ answer }}</p>
    <section v-if="sources.length" class="sources" aria-labelledby="answer-sources-heading">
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
.archive, form {
  display: grid;
  gap: 0.75rem;
}

form {
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  max-width: 56rem;
}

label {
  grid-column: 1 / -1;
  color: var(--muted);
  font-size: 0.875rem;
  font-weight: 600;
}

textarea {
  resize: vertical;
}

button {
  justify-self: start;
}

.answer {
  max-width: 78ch;
  padding: 0.9rem 1rem;
  border-inline-start: 3px solid var(--accent);
  border-radius: 0.35rem;
  background: var(--field);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.sources h3 {
  font-size: 0.95rem;
}

.sources ul {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0.5rem 0 0;
  padding: 0;
  list-style: none;
}

.sources a {
  display: block;
  padding: 0.35rem 0.65rem;
  border: 1px solid var(--line);
  border-radius: 0.4rem;
  background: var(--surface);
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}

@media (max-width: 30rem) {
  form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
