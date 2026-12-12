<script setup>
defineOptions({ name: 'BankTraceHeader' })
</script>

<template>
  <header class="site-header">
    <div class="frame header-inner">
      <div class="branding">
        <span class="brand-mark" aria-hidden="true">B</span>
        <div>
          <p class="brand-name">BankTrace</p>
          <p class="tagline">Bank history explorer</p>
        </div>
      </div>
      <nav aria-label="Dashboard">
        <a href="#banks-panel">Branch activity</a>
        <a href="#ask-heading">Ask the archive</a>
      </nav>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  border-bottom: 1px solid var(--line);
  background: #101b25;
}

.header-inner, .branding, nav {
  display: flex;
  align-items: center;
  gap: 0.8rem;
}

.header-inner {
  min-height: 5rem;
  justify-content: space-between;
  flex-wrap: wrap;
  padding-block: 0.9rem;
}

.brand-mark {
  display: grid;
  width: 2.5rem;
  aspect-ratio: 1;
  place-items: center;
  border-radius: 0.72rem;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 1.2rem;
  font-weight: 800;
}

.brand-name {
  font-size: 1.35rem;
  font-weight: 750;
  letter-spacing: -0.04em;
  line-height: 1.2;
}

.tagline, nav a {
  color: var(--muted);
  font-size: 0.85rem;
}

nav {
  flex-wrap: wrap;
  gap: 0.45rem 1.2rem;
}

nav a {
  text-decoration: none;
  font-weight: 600;
}

nav a:hover {
  color: var(--accent);
  text-decoration: underline;
}
</style>
