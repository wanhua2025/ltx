<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import Icon from '../components/Icon.vue'
import MovieCard from '../components/MovieCard.vue'
import { fetchItems, fetchMeta } from '../api'

const props = defineProps({
  search: { type: String, default: '' },
  actor: { type: String, default: '' },
  maker: { type: String, default: '' },
  want: { type: Boolean, default: false }
})
const emit = defineEmits(['navigate', 'maker'])

const items = ref([])
const total = ref(0)
const offset = ref(0)
const limit = ref(24)
const loading = ref(false)
const statusCounts = ref({ all: 0, ok: 0, pending: 0 })
const status = ref('all')
const jumpInput = ref('')
let loadAbort = null

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / limit.value)))
const page = computed(() => Math.floor(offset.value / limit.value) + 1)

const pages = computed(() => {
  const arr = []
  const n = totalPages.value
  const c = page.value
  for (let i = 1; i <= n; i++) {
    if (i === 1 || i === n || Math.abs(i - c) <= 2) arr.push(i)
    else if (arr[arr.length - 1] !== null) arr.push(null)
  }
  return arr
})

async function load() {
  if (loadAbort) loadAbort.abort()
  const ac = new AbortController()
  loadAbort = ac
  loading.value = true
  try {
    const params = { offset: offset.value, limit: limit.value }
    if (props.search) params.q = props.search
    if (props.actor) params.actor = props.actor
    if (props.maker) params.maker = props.maker
    const r = await fetchItems(params, ac.signal)
    if (ac.signal.aborted) return
    items.value = r.items || []
    total.value = r.total || 0
  } catch (e) {
    if (e && e.name === 'AbortError') return
    items.value = []
  } finally {
    if (loadAbort === ac) loading.value = false
  }
}

async function loadStatus() {
  try {
    const m = await fetchMeta()
    if (m.statusCounts) statusCounts.value = m.statusCounts
  } catch (e) {}
}

function goPage(p) {
  const n = Math.min(Math.max(1, p), totalPages.value)
  offset.value = (n - 1) * limit.value
}

function onJump() {
  const n = parseInt(jumpInput.value, 10)
  if (!Number.isNaN(n)) goPage(n)
  jumpInput.value = ''
}

function openMovie(item) {
  emit('navigate', '/movie/' + encodeURIComponent(item.code))
}

function onActor(name) {
  emit('navigate', '/actor/' + encodeURIComponent(name))
}

function onMaker(name) {
  emit('maker', name)
}

function onShots(item) {
  emit('navigate', '/movie/' + encodeURIComponent(item.code) + '?shots=1')
}

watch(() => [props.search, props.actor, props.maker, props.want], () => {
  offset.value = 0
  load()
}, { deep: true })

watch(offset, load)

onMounted(() => {
  loadStatus()
  load()
})

onUnmounted(() => {
  if (loadAbort) loadAbort.abort()
})
</script>

<template>
  <div class="list-view">
    <div class="bar">
      <div class="status" role="group" aria-label="状态">
        <button class="seg" :class="{ on: status === 'all' }" type="button" :aria-pressed="status === 'all'" @click="status = 'all'">
          <span>全部</span><i>{{ statusCounts.all }}</i>
        </button>
        <button class="seg" :class="{ on: status === 'ok' }" type="button" :aria-pressed="status === 'ok'" @click="status = 'ok'">
          <span>正常</span><i>{{ statusCounts.ok }}</i>
        </button>
        <button class="seg" :class="{ on: status === 'pending' }" type="button" :aria-pressed="status === 'pending'" @click="status = 'pending'">
          <span>待审核</span><i>{{ statusCounts.pending }}</i>
        </button>
      </div>

      <button class="tool filter-btn" type="button" title="筛选">
        <Icon name="filter" :size="14" />
        <span>筛选</span>
      </button>

      <button class="tool random-mob" type="button" title="随机一部">
        <Icon name="dice" :size="14" />
        <span>随机</span>
      </button>
    </div>

    <div class="grid-stage">
      <div v-if="loading && !items.length" class="sk-grid" role="status" aria-live="polite">
        <span class="sr-only">加载中…</span>
        <div v-for="n in 12" :key="n" class="sk-card">
          <div class="sk-cover"><i class="sk-pill-tl"></i><i class="sk-pill-br"></i></div>
          <div class="sk-body">
            <div class="sk-title"><i class="sk-line"></i><i class="sk-line sk-short"></i></div>
            <div class="sk-who"><i class="sk-chip"></i><i class="sk-chip sk-chip-2"></i></div>
            <div class="sk-sub"><i class="sk-meta"></i></div>
          </div>
        </div>
      </div>

      <div v-else-if="!items.length" class="empty-stage">
        <div class="es">
          <div class="es-title">没有找到相关作品</div>
          <div class="es-sub">尝试更换关键词或筛选条件</div>
        </div>
      </div>

      <div v-else class="grid" :class="{ stale: loading }" :aria-busy="loading">
        <MovieCard
          v-for="item in items"
          :key="item.code"
          :item="item"
          @open="openMovie"
          @actor="onActor"
          @maker="onMaker"
          @shots="onShots"
        />
      </div>
    </div>

    <nav v-if="total > limit" class="pager-pills" aria-label="分页">
      <button class="pager-btn" type="button" :disabled="page <= 1" aria-label="上一页" @click="goPage(page - 1)">
        <Icon name="chevronDown" :size="14" class="prev" />
      </button>
      <template v-for="(p, i) in pages" :key="i">
        <span v-if="p === null" class="pager-gap" aria-hidden="true">…</span>
        <button
          v-else
          class="pager-btn"
          type="button"
          :aria-current="p === page ? 'page' : undefined"
          :aria-label="'第 ' + p + ' 页'"
          @click="goPage(p)"
        >{{ p }}</button>
      </template>
      <button class="pager-btn" type="button" :disabled="page >= totalPages" aria-label="下一页" @click="goPage(page + 1)">
        <Icon name="chevronDown" :size="14" class="next" />
      </button>
    </nav>

    <div v-if="total > limit" class="pager-meta">
      <span class="pager-summary">第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 部</span>
      <form class="pager-jump" @submit.prevent="onJump">
        <input v-model="jumpInput" type="text" inputmode="numeric" pattern="[0-9]*" :placeholder="String(page)" aria-label="跳转页码" />
        <button type="submit">跳转</button>
      </form>
    </div>
  </div>
</template>