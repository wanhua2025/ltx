<script setup>
import { ref, computed, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  url: { type: String, default: '' },
  code: { type: String, default: '' }
})
const emit = defineEmits(['openSheet', 'count'])

const PAGE = 12

const state = ref('loading')
const tiles = ref([])
const single = ref(false)
const expanded = ref(false)
const reloadTick = ref(0)
const cur = ref(null)
const lbDlg = ref(null)
const stripEl = ref(null)

const visible = computed(() => (expanded.value ? tiles.value : tiles.value.slice(0, PAGE)))
const hasMore = computed(() => tiles.value.length > PAGE)
const curTile = computed(() => (cur.value === null ? null : tiles.value[cur.value] ?? null))

// 源站雪碧图切分算法：把一张长截图拼图按 2 列网格切分成多帧
function computeTiles(w, h) {
  if (w < 320 || h < 200) return null
  const Ck = 1200
  const wk = 88
  const Tk = 2
  const Ek = 1.5
  const Dk = 1
  const Ok = 3
  const kk = 2.5
  const Ak = 16 / 9
  const jk = 2
  const n = w / Ck
  const r = Math.round(wk * n)
  const i = h - r
  if (i < 100) return null
  const a = w / jk
  const o = (w - Tk * n) / jk / Ak + Ek * n
  const rows = Math.max(1, Math.round(i / o))
  if (rows < 2 && i / w < 0.7) return null
  const c = i / rows
  const l = Dk * n
  const u = Ok * n
  const d = kk * n
  const f = a - l - u
  const p = c - d * 2
  if (f <= 20 || p <= 20) return null
  const m = f / w
  const hh = p / h
  const ar = f / p
  const list = []
  for (let row = 0; row < rows; row++) {
    const y = (r + row * c + d) / h
    for (let col = 0; col < jk; col++) {
      const x = col === 0 ? l : col * a + u
      list.push({ index: list.length, x: x / w, y, w: m, h: hh, ar })
    }
  }
  return { tiles: list, cols: jk, rows }
}

function spriteStyle(t) {
  return {
    width: `${100 / t.w}%`,
    height: 'auto',
    transform: `translate3d(${-(t.x * 100)}%, ${-(t.y * 100)}%, 0)`
  }
}

let gen = 0
function load() {
  const g = ++gen
  state.value = 'loading'
  tiles.value = []
  single.value = false
  expanded.value = false
  cur.value = null
  emit('count', 0)
  if (!props.url) {
    state.value = 'error'
    return
  }
  const img = new Image()
  img.referrerPolicy = 'no-referrer'
  img.onload = () => {
    if (g !== gen) return
    const res = computeTiles(img.naturalWidth, img.naturalHeight)
    if (res && res.tiles.length >= 2) {
      tiles.value = res.tiles
      single.value = false
      emit('count', res.tiles.length)
    } else {
      tiles.value = []
      single.value = true
      emit('count', 0)
    }
    state.value = 'ok'
  }
  img.onerror = () => {
    if (g === gen) state.value = 'error'
  }
  img.src = props.url
}

function reload() {
  reloadTick.value++
}

watch(() => `${props.url}\0${reloadTick.value}`, load, { immediate: true })

function scrollStrip(index) {
  requestAnimationFrame(() => {
    stripEl.value?.querySelector(`[data-idx="${index}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  })
}

function openLightbox(index) {
  cur.value = index
  requestAnimationFrame(() => {
    const dlg = lbDlg.value
    if (dlg && !dlg.open) dlg.showModal()
    scrollStrip(index)
  })
}

function closeLightbox() {
  lbDlg.value?.close()
}

function onLightboxClose() {
  cur.value = null
}

function step(delta) {
  const len = tiles.value.length
  if (!len || cur.value === null) return
  cur.value = (cur.value + delta + len) % len
  scrollStrip(cur.value)
}

function onLightboxBackdrop(e) {
  if (e.target === lbDlg.value || e.target.classList.contains('lb-stage')) closeLightbox()
}

function onLightboxKey(e) {
  if (cur.value === null) return
  if (e.key === 'ArrowLeft') {
    e.preventDefault()
    step(-1)
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    step(1)
  }
}

function openFullSheet() {
  closeLightbox()
  emit('openSheet')
}
</script>

<template>
  <div class="shot-gallery">
    <div v-if="state === 'loading'" class="gal-grid" role="status" aria-live="polite" aria-busy="true">
      <span class="sr-only">截图加载中…</span>
      <div v-for="n in 8" :key="n" class="sk gal-sk" aria-hidden="true"></div>
    </div>

    <div v-else-if="state === 'error'" class="gal-err" role="alert">
      <span>截图加载失败</span>
      <button class="gal-retry" type="button" @click="reload">重试</button>
    </div>

    <button
      v-else-if="single"
      class="single-trigger"
      type="button"
      :aria-label="'查看 ' + code + ' 截图'"
      @click="openFullSheet"
    >
      <img
        :src="url"
        :alt="'查看 ' + code + ' 截图'"
        decoding="async"
        referrerpolicy="no-referrer"
        :class="{ ready: state === 'ok' }"
      />
    </button>

    <template v-else>
      <div class="gal-grid">
        <div
          v-for="t in visible"
          :key="t.index"
          class="gal-tile"
          role="button"
          tabindex="0"
          :aria-label="'第 ' + (t.index + 1) + ' / ' + tiles.length + ' 张预览图'"
          @click="openLightbox(t.index)"
          @keydown.enter="openLightbox(t.index)"
          @keydown.space.prevent="openLightbox(t.index)"
        >
          <span class="gal-frame" :style="{ aspectRatio: String(t.ar) }">
            <img
              :src="url"
              alt=""
              decoding="async"
              referrerpolicy="no-referrer"
              :class="{ ready: state === 'ok' }"
              :style="spriteStyle(t)"
            />
          </span>
          <span class="gal-badge" aria-hidden="true">{{ t.index + 1 }}</span>
          <span class="gal-zoom" aria-hidden="true">
            <Icon name="zoomIn" :size="14" />
          </span>
        </div>
      </div>

      <div v-if="hasMore" class="gal-more-row">
        <button class="gal-more-btn" type="button" :aria-expanded="expanded" @click="expanded = !expanded">
          <Icon :name="expanded ? 'arrowUp' : 'arrowDown'" :size="13" />
          <span>{{ expanded ? '收起部分截图' : '展开全部 ' + tiles.length + ' 张' }}</span>
        </button>
      </div>
    </template>

    <dialog
      ref="lbDlg"
      class="lightbox"
      :aria-label="'查看 ' + code + ' 截图'"
      @close="onLightboxClose"
      @click="onLightboxBackdrop"
      @keydown="onLightboxKey"
    >
      <template v-if="curTile && cur !== null">
        <div class="lb-bar">
          <b>{{ code }}</b>
          <span class="lb-counter">{{ cur + 1 }} / {{ tiles.length }}</span>
          <button class="lb-btn" type="button" @click="openFullSheet">
            <Icon name="layers" :size="14" />
            <span>完整长图</span>
          </button>
          <button class="lb-btn lb-close" type="button" title="关闭" aria-label="关闭" autofocus @click="closeLightbox">
            <Icon name="close" :size="16" />
          </button>
        </div>

        <div class="lb-stage">
          <button v-if="tiles.length > 1" class="lb-nav lb-prev" type="button" aria-label="上一张" @click.stop="step(-1)">
            <Icon name="chevronLeft" :size="20" />
          </button>
          <div class="lb-frame" :style="{ '--ar': String(curTile.ar) }" @click.stop>
            <img
              :src="url"
              :alt="'第 ' + (cur + 1) + ' / ' + tiles.length + ' 张预览图'"
              referrerpolicy="no-referrer"
              :class="{ ready: state === 'ok' }"
              :style="spriteStyle(curTile)"
            />
          </div>
          <button v-if="tiles.length > 1" class="lb-nav lb-next" type="button" aria-label="下一张" @click.stop="step(1)">
            <Icon name="chevronLeft" :size="20" class="flip-x" />
          </button>
        </div>

        <div v-if="tiles.length > 1" ref="stripEl" class="lb-strip" @click.stop>
          <div
            v-for="t in tiles"
            :key="t.index"
            :data-idx="t.index"
            class="lb-thumb"
            :class="{ on: t.index === cur }"
            role="button"
            tabindex="0"
            :aria-label="'第 ' + (t.index + 1) + ' / ' + tiles.length + ' 张预览图'"
            :aria-current="t.index === cur ? 'true' : undefined"
            @click="cur = t.index"
            @keydown.enter="cur = t.index"
            @keydown.space.prevent="cur = t.index"
          >
            <span class="lb-thumb-frame" :style="{ aspectRatio: String(t.ar) }">
              <img
                :src="url"
                alt=""
                decoding="async"
                referrerpolicy="no-referrer"
                :class="{ ready: state === 'ok' }"
                :style="spriteStyle(t)"
              />
            </span>
          </div>
        </div>
      </template>
    </dialog>
  </div>
</template>