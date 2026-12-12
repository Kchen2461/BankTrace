<script setup>
import { computed } from 'vue'

const props = defineProps({
  record: {
    type: Object,
    required: true,
  },
})

const branchLocality = computed(() => {
  const { CITY, state, ZIP } = props.record.activity ?? {}
  return [[CITY, state].filter(Boolean).join(', '), ZIP].filter(Boolean).join(' ')
})
</script>

<template>
  <article>
    <h2>{{ record.NAME || 'Bank name unavailable' }}</h2>
    <dl>
      <dt>FDIC certificate number</dt>
      <dd>{{ record.CERT ?? 'Unavailable' }}</dd>
      <dt>Branch address</dt>
      <dd>
        <div>{{ record.activity?.ADDRESS || 'Street address unavailable' }}</div>
        <div v-if="branchLocality">{{ branchLocality }}</div>
      </dd>
      <dt>Established</dt>
      <dd>{{ record.ESTYMD || 'Unavailable' }}</dd>
      <template v-if="String(record.ACTIVE) === '0' && record.ENDEFYMD && !record.ENDEFYMD.includes('9999')">
        <dt>Institution closing date</dt>
        <dd>{{ record.ENDEFYMD }}</dd>
      </template>
    </dl>
    <p v-if="record.activity">
      <span v-if="record.activity.OFFICE">{{ record.activity.OFFICE }} · </span>
      {{ record.activity.evidence }} · {{ record.activity.date }}
    </p>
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
</style>
