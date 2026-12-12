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
    <p role="status">
      Showing {{ Math.min(visibleBranches, record.branches.length) }} of {{ record.branches.length }} branches found in FDIC records.
    </p>
    <ul>
      <li v-for="branch in record.branches.slice(0, visibleBranches)" :key="branch.id">
        <button v-if="branch.positions?.length" class="branch-link" type="button" @click="emit('branch-selected', branch.id)">
          {{ branch.name || 'Unnamed branch' }}
          <span class="visually-hidden"> (show on map)</span>
        </button>
        <strong v-else>{{ branch.name || 'Branch name unavailable' }}</strong>
        <div>{{ branch.address || 'Street address unavailable' }}</div>
        <div>{{ [[branch.city, record.branchState].filter(Boolean).join(', '), branch.zip].filter(Boolean).join(' ') }}</div>
        <div v-if="branch.opened">Opened {{ branch.opened }}</div>
        <div v-if="branch.closed">Closed {{ branch.closed }}</div>
      </li>
    </ul>
    <button v-if="visibleBranches < record.branches.length" type="button" @click="visibleBranches += 10">
      Show more branches
    </button>
  </article>
</template>

<style scoped>
article {
  padding: 0.75rem 1rem;
  border: 1px solid #888;
  border-radius: 0.5rem;
}

h2 {
  font-size: 1.125rem;
  margin: 0;
}

dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.25rem 0.75rem;
}

dd {
  margin: 0;
}

li + li {
  margin-top: 0.75rem;
}

.branch-link {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
