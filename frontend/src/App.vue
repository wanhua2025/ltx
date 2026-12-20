<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import Icon from './components/Icon.vue'
import HomeView from './views/Home.vue'
import MovieView from './views/Movie.vue'
import CoverViewer from './components/CoverViewer.vue'
import ShotViewer from './components/ShotViewer.vue'
import ResourcePickerDialog from './components/ResourcePickerDialog.vue'
import { fetchMeta, fetchItems } from './api'

const route = ref('home')
const routeCode = ref('')
const query = ref('')
const searchParam = ref('')
const actorParam = ref('')
const makerParam = ref('')
const sideOpen = ref(false)
const actors = ref([])
const actorCounts = ref({})
const total = ref(0)
const wantView = ref(false)
const shuffled = ref(false)
const actorFilter = ref('')

function parsePath() {
  const path = location.pathname
  if (path.startsWith('/movie/')) {
    route.value = 'movie'
    routeCode.value = decodeURIComponent(path.slice(7))
  } else if (path.startsWith('/actor/')) {
    route.value = 'home'
    actorParam.value = decodeURIComponent(path.slice(7))
    makerParam.value = ''
    searchParam.value = ''
    query.value = ''
  } else if (path.startsWith('/maker/')) {
    route.value = 'home'
    makerParam.value = decodeURIComponent(path.slice(7))
    actorParam.value = ''
    searchParam.value = ''
    query.value = ''
  } else {
    route.value = 'home'
    routeCode.value = ''
  }
}

function navigate(path) {
  if (location.pathname === path) {
    parsePath()
    return
  }
  history.pushState({}, '', path)
  parsePath()
  window.scrollTo({ top: 0 })
}

function goHome() {
  query.value = ''
  searchParam.value = ''
  actorParam.value = ''
  makerParam.value = ''
  navigate('/')
}

function onSearch() {
  searchParam.value = query.value.trim()
  actorParam.value = ''
  makerParam.value = ''
  navigate('/')
}

function selectActor(name) {
  sideOpen.value = false
  navigate(name ? '/actor/' + encodeURIComponent(name) : '/')
}

function selectMaker(name) {
  navigate('/maker/' + encodeURIComponent(name))
}

async function onRandom() {
  shuffled.value = true
  try {
    if (!total.value) {
      const m = await fetchMeta()
      total.value = m.total || 0
    }
    if (!total.value) return
    const offset = Math.floor(Math.random() * total.value)
    const r = await fetchItems({ offset, limit: 1 })
    if (r.items && r.items[0]) {
      navigate('/movie/' + r.items[0].code)
    }
  } catch (e) {}
  setTimeout(() => (shuffled.value = false), 800)
}

const actorList = computed(() => {
  return actors.value
    .map(a => ({ name: a, count: actorCounts.value[a] || 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 200)
})

const filteredActors = computed(() => {
  const list = actorList.value
  if (!actorFilter.value) return list
  const f = actorFilter.value.toLowerCase()
  return list.filter(a => a.name.toLowerCase().includes(f))
})

async function loadMeta() {
  try {
    const m = await fetchMeta()
    actors.value = m.actors || []
    actorCounts.value = m.actorCounts || {}
    total.value = m.total || 0
  } catch (e) {}
}

const searchEl = ref(null)

function onHotkey(e) {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
  const tag = (e.target && e.target.tagName) || ''
  if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return
  e.preventDefault()
  searchEl.value?.focus()
}

onMounted(() => {
  parsePath()
  window.addEventListener('popstate', parsePath)
  window.addEventListener('keydown', onHotkey)
  loadMeta()
})

onUnmounted(() => {
  window.removeEventListener('popstate', parsePath)
  window.removeEventListener('keydown', onHotkey)
})
</script>

<template>
  <button class="skip" type="button" @click="sideOpen = true">跳到女优列表</button>

  <header class="header">
    <button
      class="menu-btn"
      type="button"
      aria-controls="actor-panel"
      :aria-expanded="sideOpen"
      aria-label="女优"
      title="女优"
      @click="sideOpen = !sideOpen"
    >
      <Icon name="users" :size="18" />
    </button>

    <div class="brand">
      <h1 class="brand-h">
        <a class="home" href="/" title="首页" @click.prevent="goHome">
          <span class="mark">Jasna-LTX</span>
          <span class="name">资源库</span>
        </a>
      </h1>
      <button
        class="side-toggle"
        type="button"
        aria-controls="actor-panel"
        :aria-expanded="!sideOpen"
        aria-label="收起女优"
        @click="sideOpen = !sideOpen"
      >
        <Icon name="panelLeft" :size="16" />
      </button>
    </div>

    <div class="search-wrap">
      <Icon class="search-icon" name="search" :size="16" />
      <input
        ref="searchEl"
        v-model="query"
        class="search"
        type="search"
        placeholder="搜索番号、标题、女优、厂商..."
        aria-label="搜索"
        @keyup.enter="onSearch"
      />
      <kbd v-if="!query" class="kbd" title="按 / 聚焦搜索">/</kbd>
    </div>

    <button
      class="random"
      :class="{ on: shuffled }"
      type="button"
      title="随机一部"
      aria-label="随机一部"
      @click="onRandom"
    >
      <Icon name="dice" />
      <span class="label">随机</span>
    </button>

    <button
      class="want"
      :class="{ on: wantView }"
      type="button"
      :aria-pressed="wantView"
      aria-label="想看"
      @click="wantView = !wantView"
    >
      <Icon name="heart" :filled="wantView" />
      <span class="label">想看</span>
    </button>

    <button class="lists-btn" type="button" aria-label="列表" title="列表">
      <Icon name="list" />
      <span class="label">列表</span>
    </button>

    <button class="profile-btn profile-desk" type="button" title="设置" aria-label="设置">
      <Icon name="user" :size="16" />
    </button>
  </header>

  <p class="sr-only" aria-live="polite"></p>

  <div class="layout">
    <aside id="actor-panel" class="side" :class="{ open: sideOpen }">
      <div class="sheet-head">
        <b>女优</b>
        <button class="close" type="button" aria-label="关闭" @click="sideOpen = false">
          <Icon name="close" :size="18" />
        </button>
      </div>
      <div class="head">
        <input v-model="actorFilter" class="filter" type="search" placeholder="筛选女优" aria-label="筛选女优" />
      </div>
      <nav class="actors" aria-label="女优">
        <button class="actor" :class="{ on: !actorParam }" type="button" @click="selectActor('')">
          <span class="all-mark" aria-hidden="true"><Icon name="users" :size="16" /></span>
          <span class="name">全部</span>
          <i>{{ total }}</i>
        </button>
        <button
          v-for="a in filteredActors"
          :key="a.name"
          class="actor"
          :class="{ on: actorParam === a.name, zero: !a.count }"
          type="button"
          @click="selectActor(a.name)"
        >
          <span class="name" lang="ja" :title="a.name">{{ a.name }}</span>
          <i>{{ a.count }}</i>
        </button>
      </nav>
    </aside>

    <main class="main" tabindex="-1" aria-label="列表">
      <HomeView
        v-if="route === 'home'"
        :search="searchParam"
        :actor="actorParam"
        :maker="makerParam"
        :want="wantView"
        @navigate="navigate"
        @maker="selectMaker"
      />
      <MovieView v-else-if="route === 'movie'" :code="routeCode" @navigate="navigate" @maker="selectMaker" @actor="selectActor" />
    </main>
  </div>

  <CoverViewer />
  <ShotViewer />
  <ResourcePickerDialog />
</template>