<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import L from 'leaflet'
import { feature } from 'topojson-client'
import atlas from 'us-atlas/states-10m.json'
import stateNames from '@/assets/states.txt?raw'
import 'leaflet/dist/leaflet.css'

const props = defineProps({
  state: { type: String, default: '' },
  institution: { type: Object, default: null },
  branchFocus: { type: Object, default: null },
})

const names = new Map(stateNames.trim().split(/\r?\n/).map((line) => line.split(' - ')))
const stateFeatures = feature(atlas, atlas.objects.states).features
const mapContainer = ref(null)
const granularity = ref('month')
const timelineValue = ref(0)
const tilesUnavailable = ref(false)
const matchingInstitution = computed(() => (
  props.institution?.branchState === props.state ? props.institution : null
))
const stateName = computed(() => names.get(props.state))
const dateFormatter = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

function monthIndex(date) {
  const [year, month] = date.split('-').map(Number)
  return year * 12 + month - 1
}

function dateForMonth(index, lastDay = false) {
  const year = Math.floor(index / 12)
  const month = index % 12
  return new Date(Date.UTC(year, month + Number(lastDay), lastDay ? 0 : 1)).toISOString().slice(0, 10)
}

const range = computed(() => {
  const institution = matchingInstitution.value
  if (!institution?.dateRange || !institution.branches.length) return null
  const { startDate, endDate } = institution.dateRange
  const latestObservation = institution.branches.reduce(
    (latest, branch) => branch.lastSeen > latest ? branch.lastSeen : latest, startDate,
  )
  return { startDate, endDate: latestObservation < endDate ? latestObservation : endDate }
})

const limits = computed(() => {
  if (!range.value) return { min: 0, max: 0 }
  if (granularity.value === 'year') {
    return { min: Number(range.value.startDate.slice(0, 4)), max: Number(range.value.endDate.slice(0, 4)) }
  }
  return { min: monthIndex(range.value.startDate), max: monthIndex(range.value.endDate) }
})

watch(limits, () => { timelineValue.value = limits.value.max }, { immediate: true })

const period = computed(() => {
  if (!range.value) return null
  const value = Math.min(limits.value.max, Math.max(limits.value.min, timelineValue.value))
  const yearly = granularity.value === 'year'
  const first = yearly ? value + '-01-01' : dateForMonth(value)
  const last = yearly ? value + '-12-31' : dateForMonth(value, true)
  return {
    start: first < range.value.startDate ? range.value.startDate : first,
    end: last > range.value.endDate ? range.value.endDate : last,
  }
})

const periodLabel = computed(() => {
  if (!period.value) return ''
  const { start, end } = period.value
  const date = (value) => dateFormatter.format(new Date(value + 'T00:00:00Z'))
  return start === end ? date(start) : date(start) + ' – ' + date(end)
})

const plotted = computed(() => {
  if (!period.value) return { pins: [], missing: 0 }
  const { start, end } = period.value
  const pins = []
  let missing = 0
  for (const branch of matchingInstitution.value.branches) {
    if (branch.firstSeen > end || branch.lastSeen < start) continue
    const position = branch.positions?.findLast((entry) => entry.date <= end)
    if (!position) {
      missing += 1
      continue
    }
    const status = branch.closed >= start && branch.closed <= end ? 'closed'
      : branch.opened >= start && branch.opened <= end ? 'opened' : 'observed'
    pins.push({ branch, position, status })
  }
  return { pins, missing }
})

let map
let boundaryLayer
let markerLayer
let resizeObserver
const markersByBranch = new Map()

function focusState() {
  if (!map) return
  boundaryLayer.clearLayers()
  const selected = stateFeatures.find((state) => state.properties.name === stateName.value)
  if (!selected) {
    map.setView([39.5, -98.35], 4)
    return
  }
  const outline = L.geoJSON(selected, {
    interactive: false,
    coordsToLatLng: ([lng, lat]) => L.latLng(lat, wrapLongitude(lng)),
    style: { color: '#215c85', weight: 2, fillOpacity: 0.07 },
  }).addTo(boundaryLayer)
  map.fitBounds(outline.getBounds(), { padding: [20, 20], maxZoom: 11 })
}

function wrapLongitude(lng) {
  return props.state === 'AK' && lng > 0 ? lng - 360 : lng
}

function renderPins() {
  if (!markerLayer) return
  markerLayer.clearLayers()
  markersByBranch.clear()
  for (const { branch, position, status } of plotted.value.pins) {
    const name = position.name || branch.name || 'Branch'
    const content = document.createElement('div')
    const title = document.createElement('strong')
    title.textContent = name
    content.append(title, document.createElement('br'))
    const address = [position.address, position.city, props.state, position.zip].filter(Boolean).join(', ')
    if (address) content.append(address, document.createElement('br'))
    content.append('FDIC record dated ' + position.date)
    if (status !== 'observed') {
      content.append(document.createElement('br'), status === 'closed' ? 'Closed ' + branch.closed : 'Opened ' + branch.opened)
    }

    const marker = L.marker([position.lat, wrapLongitude(position.lng)], {
      title: name,
      icon: L.divIcon({
        className: 'branch-pin branch-pin--' + status,
        html: status === 'closed' ? '×' : status === 'opened' ? '+' : '•',
        iconSize: [26, 26],
        iconAnchor: [13, 30],
        popupAnchor: [0, -27],
      }),
    }).bindPopup(content).addTo(markerLayer)
    marker.on('click', () => zoomToBranch(marker))
    markersByBranch.set(branch.id, marker)
  }
}

function zoomToBranch(marker) {
  map.setView(marker.getLatLng(), Math.max(map.getZoom(), 14), { animate: false })
  marker.openPopup()
}

async function showBranch(id) {
  const branch = matchingInstitution.value?.branches.find((item) => item.id === id)
  const latestPosition = branch?.positions?.at(-1)
  if (!map || !latestPosition) return
  if (!markersByBranch.has(id)) {
    timelineValue.value = granularity.value === 'year'
      ? Number(latestPosition.date.slice(0, 4))
      : monthIndex(latestPosition.date)
    await nextTick()
  }
  const marker = markersByBranch.get(id)
  if (!marker) return
  mapContainer.value.scrollIntoView({ block: 'nearest' })
  zoomToBranch(marker)
}

onMounted(() => {
  map = L.map(mapContainer.value, { scrollWheelZoom: false })
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  }).on('tileerror', () => { tilesUnavailable.value = true })
    .on('tileload', () => { tilesUnavailable.value = false })
    .addTo(map)
  boundaryLayer = L.layerGroup().addTo(map)
  markerLayer = L.layerGroup().addTo(map)
  focusState()
  renderPins()

  resizeObserver = new ResizeObserver(() => map?.invalidateSize({ pan: false }))
  resizeObserver.observe(mapContainer.value)
})

watch(() => props.state, focusState)
watch(plotted, renderPins)
watch(() => props.branchFocus, (selection) => {
  if (selection) showBranch(selection.id)
}, { flush: 'post' })
onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  map?.remove()
})
</script>

<template>
  <section class="panel bank-map" aria-labelledby="bank-map-heading">
    <div class="map-heading">
      <h2 id="bank-map-heading">{{ stateName ? stateName + ' branch map' : 'Branch map' }}</h2>
      <button v-if="stateName" class="button button--secondary" type="button" @click="focusState">Reset map view</button>
    </div>
    <div class="timeline">
      <div class="timeline-heading">
        <label for="branch-timeline">Branch timeline</label>
        <label>
          View by
          <select v-model="granularity" :disabled="!period">
            <option value="month">Month</option>
            <option value="year">Year</option>
          </select>
        </label>
      </div>
      <input
        id="branch-timeline"
        type="range"
        :min="limits.min"
        :max="limits.max"
        :value="timelineValue"
        :disabled="limits.min === limits.max"
        :aria-valuetext="periodLabel"
        @input="timelineValue = $event.target.valueAsNumber"
      >
      <output v-if="period" for="branch-timeline">{{ periodLabel }}</output>
      <p v-else-if="matchingInstitution" class="hint">Restart the BankTrace backend and search again to load timeline data.</p>
      <p v-else class="hint">Run a bank search to enable the timeline.</p>
    </div>
    <div ref="mapContainer" class="map" role="region" aria-label="Interactive bank branch map"></div>
    <p v-if="tilesUnavailable" class="notice" role="status">Some basemap tiles are unavailable.</p>
    <div v-if="period" class="map-summary">
      <div class="legend" aria-label="Map marker legend">
        <span><b class="legend-marker" aria-hidden="true">•</b> Observed</span>
        <span><b class="legend-marker branch-pin--opened" aria-hidden="true">+</b> Opened</span>
        <span><b class="legend-marker branch-pin--closed" aria-hidden="true">×</b> Closed</span>
      </div>
      <p class="hint" role="status">
        {{ plotted.pins.length }} mapped {{ plotted.pins.length === 1 ? 'branch' : 'branches' }}.
        <span v-if="plotted.missing">{{ plotted.missing }} without usable coordinates for this period.</span>
      </p>
      <p class="hint">The timeline uses dated FDIC records. Coverage between observations is approximate.</p>
    </div>
  </section>
</template>

<style scoped>
.bank-map {
  display: grid;
  gap: 0.85rem;
}

.map-heading,
.timeline-heading,
.legend {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
}

.map {
  height: clamp(19rem, 48vh, 34rem);
  background: #e1eaef;
  border: 1px solid var(--line);
  border-radius: 0.7rem;
  isolation: isolate;
}

.timeline {
  padding: 0.7rem 0.85rem;
  border: 1px solid var(--line);
  border-radius: 0.65rem;
  background: var(--field);
}

.timeline-heading {
  font-size: 0.88rem;
  font-weight: 650;
}

.timeline-heading label:last-child {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  color: var(--muted);
}

.timeline-heading select {
  width: auto;
  padding-block: 0.25rem;
  background: var(--surface);
}

.timeline input {
  display: block;
  width: 100%;
  margin: 0.5rem 0;
}

.timeline output {
  color: var(--accent);
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
}

.map-summary {
  display: grid;
  gap: 0.4rem;
}

.legend {
  justify-content: flex-start;
  color: var(--muted);
  font-size: 0.82rem;
}

.legend-marker {
  display: inline-grid;
  width: 1.1rem;
  aspect-ratio: 1;
  place-items: center;
  border-radius: 50%;
  background: #1f567f;
  color: white;
}

.map :deep(.leaflet-popup-content) {
  line-height: 1.55;
}

.map :deep(.leaflet-marker-icon:focus-visible) {
  outline: 3px solid #122838;
  outline-offset: 3px;
}

.map :deep(.branch-pin) {
  box-sizing: border-box;
  text-align: center;
  line-height: 22px;
  border: 2px solid white;
  border-radius: 50%;
  background: #1f567f;
  color: white;
  font-size: 16px;
  font-weight: bold;
}

.map :deep(.branch-pin)::after {
  position: absolute;
  top: 21px;
  left: 6px;
  width: 8px;
  height: 8px;
  border-right: 2px solid white;
  border-bottom: 2px solid white;
  background: inherit;
  transform: rotate(45deg);
  content: '';
}

.map :deep(.branch-pin--opened),
.legend-marker.branch-pin--opened {
  background: #146340;
}

.map :deep(.branch-pin--closed),
.legend-marker.branch-pin--closed {
  background: #9f3029;
}
</style>
