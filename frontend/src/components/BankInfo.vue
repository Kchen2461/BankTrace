<script setup>
import { ref } from 'vue'

defineProps({
  record: {
    type: Object,
    required: true,
  },
})

const visibleBranches = ref(10)
const emit = defineEmits(['branch-selected'])
</script>

<template>
  <article>
    <h2>{{ record.NAME || 'Bank name unavailable' }}</h2>
    <dl>
      <dt>FDIC certificate number</dt>
      <dd>{{ record.CERT ?? 'Unavailable' }}</dd>
      <dt>Established</dt>
      <dd>{{ record.ESTYMD || 'Unavailable' }}</dd>
      <template v-if="String(record.ACTIVE) === '0' && record.ENDEFYMD && !record.ENDEFYMD.includes('9999')">
        <dt>Institution closing date</dt>
        <dd>{{ record.ENDEFYMD }}</dd>
      </template>
    </dl>
    <h3>Branches in {{ record.branchState }}</h3>
    <p class="hint result-count" role="status">
      Showing {{ Math.min(visibleBranches, record.branches.length) }} of {{ record.branches.length }} branches found in FDIC records.
    </p>
    <ul>
      <li v-for="branch in record.branches.slice(0, visibleBranches)" :key="branch.id">
        <button v-if="branch.positions?.length" class="branch-link" type="button" @click="emit('branch-selected', branch.id)">
          {{ branch.name || 'Unnamed branch' }}
          <span class="visually-hidden"> (show on map)</span>
        </button>
        <strong v-else>{{ branch.name || 'Branch name unavailable' }}</strong>
        <div class="branch-address">{{ branch.address || 'Street address unavailable' }}</div>
        <div class="branch-address">{{ [[branch.city, record.branchState].filter(Boolean).join(', '), branch.zip].filter(Boolean).join(' ') }}</div>
        <div v-if="branch.opened" class="event event--opened">Opened {{ branch.opened }}</div>
        <div v-if="branch.closed" class="event event--closed">Closed {{ branch.closed }}</div>
      </li>
    </ul>
    <button v-if="visibleBranches < record.branches.length" class="button button--secondary" type="button" @click="visibleBranches += 10">
      Show more branches
    </button>
  </article>
</template>

<style scoped>
article {
  border-top: 1px solid var(--line);
  padding-top: 1rem;
  overflow-wrap: anywhere;
}

h2 {
  font-size: 1.125rem;
  margin: 0;
}

dl {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.35rem 0.75rem;
  margin-block: 0.75rem 1.2rem;
  padding: 0.75rem;
  border-radius: 0.55rem;
  background: var(--field);
  font-size: 0.85rem;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

h3 {
  font-size: 1rem;
}

.result-count {
  margin-top: 0.25rem;
}

ul {
  display: grid;
  gap: 0.5rem;
  margin-block: 0.75rem;
  padding: 0;
  list-style: none;
}

li {
  padding: 0.7rem 0.75rem;
  border: 1px solid var(--line);
  border-radius: 0.55rem;
  background: var(--surface);
}

.branch-address, .event {
  color: var(--muted);
  font-size: 0.85rem;
}

.event {
  display: inline-block;
  margin: 0.4rem 0.35rem 0 0;
  padding: 0.12rem 0.42rem;
  border-radius: 0.3rem;
  font-weight: 600;
}

.event--opened {
  background: #16362e;
  color: #9ae1c9;
}

.event--closed {
  background: #472c35;
  color: #ffb8b3;
}

.branch-link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
}

.branch-link:hover {
  text-decoration: underline;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
