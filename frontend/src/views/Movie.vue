<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import Icon from '../components/Icon.vue'
import MovieCard from '../components/MovieCard.vue'
import ShotGallery from '../components/ShotGallery.vue'
import { fetchItem, fetchItems } from '../api'
import { openCover, openShots, openResources } from '../composables/useDialog'

const props = defineProps({ code: { type: String, required: true } })
const emit = defineEmits(['navigate', 'maker', 'actor'])

const item = ref(null)
const loading = ref(false)
const error = ref('')
const loaded = ref(false)
const portrait = ref(false)
const copied = ref(false)
const linkCopied = ref(false)
const similar = ref([])
const shotCount = ref(0)
let copyTimer, linkTimer

const title = computed(() => {
  if (!item.value) return props.code
  const zh = (item.value.title_zh || '').trim()
  return zh && zh !== item.value.code ? zh : item.value.code
})

const origTitle = computed(() => {
  const e = item.value
  if (!e || !e.title) return ''
  const t = e.title.trim()
  return t && t !== title.value ? t : ''
})

const codeParts = computed(() => {
  const code = item.value?.code || props.code
  const m = code.match(/^(.*?)-?(\d+)$/)
  return m ? [m[1], m[2]] : [code, '']
})

const genres = computed(() => {
  const labels = item.value?.genre_labels || {}
  return (item.value?.genres || []).map(g => ({ key: g, label: labels[g] || g }))
})

const hasFact = computed(() => {
  const e = item.value
  return !!(e && (e.actors?.length || e.date || e.maker || e.director))
})

const externalUrl = computed(() => item.value?.url || '')
const resCount = computed(() => (item.value?.resources?.length || 0) + (item.value?.link ? 1 : 0))

async function load() {
  loading.value = true
  error.value = ''
  item.value = null
  loaded.value = false
  portrait.value = false
  similar.value = []
  try {
    const r = await fetchItem(props.code)
    if (!r) {
      error.value = 'notFound'
    } else {
      item.value = r
      loadSimilar(r)
      if (location.search.includes('shots=1')) {
        setTimeout(() => scrollTo('detail-shots'), 300)
      }
    }
  } catch (e) {
    error.value = 'error'
  } finally {
    loading.value = false
  }
}

async function loadSimilar(it) {
  try {
    const actor = it.actors && it.actors[0]
    const params = { limit: 8 }
    if (actor) params.actor = actor
    else if (it.maker) params.maker = it.maker
    else return
    const r = await fetchItems(params)
    similar.value = (r.items || []).filter(x => x.code !== it.code).slice(0, 8)
  } catch (e) {
    similar.value = []
  }
}

function onLoad(e) {
  const t = e.target
  portrait.value = t.naturalHeight > t.naturalWidth
  loaded.value = true
}

function onCoverError(e) {
  loaded.value = false
}

function back() {
  emit('navigate', '/')
}

async function copyCode() {
  try {
    await navigator.clipboard.writeText(item.value.code)
  } catch (e) {}
  copied.value = true
  clearTimeout(copyTimer)
  copyTimer = setTimeout(() => (copied.value = false), 1200)
}

async function copyLink() {
  const link = item.value?.link || item.value?.resources?.[0]?.link
  if (!link) return
  try {
    await navigator.clipboard.writeText(link)
  } catch (e) {}
  linkCopied.value = true
  clearTimeout(linkTimer)
  linkTimer = setTimeout(() => (linkCopied.value = false), 1200)
}

function onActor(name) {
  emit('actor', name)
}

function onMaker(name) {
  emit('maker', name)
}

function onDirector(name) {
  emit('navigate', '/')
}

function scrollTo(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function formatSize(bytes) {
  if (!bytes) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let n = bytes, i = 0
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  return n.toFixed(i === 0 ? 0 : 2) + ' ' + units[i]
}

watch(() => props.code, load)
onMounted(load)
</script>

<template>
  <article class="detail-page">
    <div class="detail-nav">
      <div class="nav-left">
        <button class="pill-btn back-btn" type="button" @click="back">
          <Icon name="chevronLeft" :size="15" />
          <span>返回列表</span>
        </button>
      </div>
    </div>

    <div v-if="loading && !item" class="hero-sk" role="status" aria-live="polite">
      <span class="sr-only">加载中…</span>
      <div class="sk sk-poster" aria-hidden="true"></div>
      <div class="sk-info" aria-hidden="true">
        <i class="sk sk-h1"></i><i class="sk sk-h2"></i>
        <div class="sk-badges"><i class="sk"></i><i class="sk"></i><i class="sk"></i></div>
        <div class="sk sk-box"></div>
        <div class="sk-rows"><i class="sk"></i><i class="sk"></i><i class="sk"></i></div>
      </div>
    </div>

    <div v-else-if="error && !item" class="state-stage">
      <div class="es">
        <div class="es-title">{{ error === 'notFound' ? '找不到该番号' : '加载失败' }}</div>
        <div class="es-sub">{{ error === 'notFound' ? '该番号可能已被移除或不存在' : '网络错误，请重试' }}</div>
        <div class="es-actions">
          <button v-if="error === 'error'" class="pbtn primary" type="button" @click="load">重试</button>
          <button class="pbtn" type="button" @click="back">返回列表</button>
        </div>
      </div>
    </div>

    <template v-else-if="item">
      <section class="detail-hero">
        <div class="hero-media">
          <div class="poster" :class="{ loading: !loaded, portrait }">
            <div class="ph" aria-hidden="true">
              <span>{{ codeParts[0] }}</span><b>{{ codeParts[1] }}</b>
            </div>
            <button
              class="poster-btn"
              type="button"
              :aria-label="'查看封面 ' + item.code"
              @click="openCover(item)"
            >
              <img
                :src="item.cover"
                :alt="item.code"
                referrerpolicy="no-referrer"
                :class="{ in: loaded, ready: loaded, 'portrait-img': portrait }"
                @load="onLoad"
                @error="onCoverError"
              />
              <span class="zoom-cue" aria-hidden="true">
                <Icon name="zoomIn" :size="13" />
                <span>查看封面</span>
              </span>
            </button>
            <span v-if="item.pending" class="poster-pending" title="待审核">待审核</span>
          </div>
        </div>

        <div class="hero-info">
          <header class="info-head">
            <h1 class="detail-title" :lang="title">{{ title }}</h1>
            <p v-if="origTitle" class="orig-title" lang="ja">{{ origTitle }}</p>

            <div class="signal-row">
              <button class="code-pill" :class="{ done: copied }" type="button" title="复制番号" @click="copyCode">
                <span>{{ copied ? '已复制' : item.code }}</span>
                <Icon :name="copied ? 'check' : 'copy'" :size="12" />
              </button>
              <span v-if="item.score != null" class="score-pill" title="评分">
                <Icon name="star" :size="13" filled />
                <b>{{ item.score.toFixed(2) }}</b>
                <small>{{ item.votes }} 票</small>
              </span>
              <button class="signal signal-btn" type="button" @click="scrollTo('detail-comments')">
                <Icon name="message" :size="13" />
                <span>{{ item.comments || 0 }}</span>
              </button>
              <span v-if="item.lists" class="signal">
                <Icon name="list" :size="13" />
                <span>{{ item.lists }}</span>
              </span>
              <span v-if="item.date" class="signal">
                <Icon name="clock" :size="13" />
                <span>{{ item.date }}</span>
              </span>
            </div>
          </header>

          <div class="action-dock">
            <div v-if="item.link || (item.resources && item.resources.length)" class="resource-acts">
              <button class="res-btn add-btn" type="button" title="添加资源">
                <Icon name="cloud" :size="15" />
                <span>添加</span>
              </button>
              <div class="res-copy-group">
                <button
                  class="res-btn copy-btn copy-main"
                  :class="{ done: linkCopied }"
                  type="button"
                  :title="item.link || ''"
                  @click="copyLink"
                >
                  <Icon :name="linkCopied ? 'check' : 'copy'" :size="14" />
                  <span>{{ linkCopied ? '已复制' : (item.linkType === 'magnet' ? '复制磁力' : '复制链接') }}</span>
                </button>
                <button
                  v-if="resCount > 1"
                  class="res-btn copy-multi"
                  type="button"
                  title="查看全部资源"
                  @click="openResources(item)"
                >
                  <Icon name="layers" :size="14" />
                  <span>{{ resCount }}</span>
                </button>
              </div>
            </div>
            <p v-else class="resource-empty">暂无下载资源</p>

            <div class="quick-acts">
              <button class="q-btn" type="button">
                <Icon name="heart" :size="14" />
                <span>想看</span>
              </button>
              <button class="q-btn" type="button">
                <Icon name="listPlus" :size="14" />
                <span>加入列表</span>
              </button>
              <button v-if="item.shot" class="q-btn" type="button" @click="openShots(item)">
                <Icon name="eye" :size="14" />
                <span>截图</span>
              </button>
              <button class="q-btn" type="button" @click="scrollTo('detail-similar')">
                <Icon name="compass" :size="14" />
                <span>相似推荐</span>
              </button>
              <a v-if="item.subtitle" class="q-btn" :href="item.subtitle" target="_blank" rel="noopener noreferrer" download>
                <Icon name="download" :size="14" />
                <span>下载字幕</span>
              </a>
              <a v-if="externalUrl" class="q-btn" :href="externalUrl" target="_blank" rel="noopener noreferrer">
                <Icon name="external" :size="14" />
                <span>外链</span>
              </a>
            </div>
          </div>

          <div v-if="hasFact || genres.length" class="meta-zone">
            <dl v-if="hasFact" class="fact-strip">
              <div v-if="item.actors && item.actors.length" class="fact-item fact-actors">
                <dt><Icon name="users" :size="13" /><span>女优</span></dt>
                <dd class="actor-chips">
                  <button v-for="a in item.actors" :key="a" class="actor-chip" type="button" lang="ja" @click="onActor(a)">
                    <span>{{ a }}</span>
                  </button>
                </dd>
              </div>
              <div v-if="item.date" class="fact-item">
                <dt><Icon name="calendar" :size="13" /><span>日期</span></dt>
                <dd class="tabular">{{ item.date }}</dd>
              </div>
              <div v-if="item.maker" class="fact-item">
                <dt><Icon name="layers" :size="13" /><span>厂商</span></dt>
                <dd><button class="meta-link" type="button" lang="ja" @click="onMaker(item.maker)">{{ item.maker }}</button></dd>
              </div>
              <div v-if="item.director" class="fact-item">
                <dt><Icon name="user" :size="13" /><span>导演</span></dt>
                <dd><button class="meta-link" type="button" lang="ja" @click="onDirector(item.director)">{{ item.director }}</button></dd>
              </div>
            </dl>
            <div v-if="genres.length" class="meta-group">
              <span class="meta-label"><Icon name="tag" :size="13" /><span>标签</span></span>
              <div class="genre-chips">
                <button v-for="g in genres" :key="g.key" class="genre-chip" type="button">{{ g.label }}</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section v-if="item.shot" id="detail-shots" class="detail-section">
        <div class="sec-head">
          <h2>预览截图<span v-if="shotCount" class="sec-count">{{ shotCount }}</span></h2>
          <div class="sec-acts">
            <button class="sec-btn" type="button" @click="openShots(item)">
              <Icon name="layers" :size="14" />
              <span>完整长图</span>
            </button>
          </div>
        </div>
        <ShotGallery :url="item.shot" :code="item.code" @open-sheet="openShots(item)" @count="shotCount = $event" />
      </section>

      <section id="detail-comments" class="detail-section comments-sec">
        <div class="sec-head">
          <h2>评论<span v-if="item.comments" class="sec-count">{{ item.comments }}</span></h2>
          <button class="icon-add-btn" type="button" title="添加评论" aria-label="添加评论">
            <Icon name="plus" :size="16" />
          </button>
        </div>
      </section>

      <section v-if="similar.length" id="detail-similar" class="detail-section">
        <div class="sec-head">
          <h2>相似推荐</h2>
          <button class="sec-btn" type="button">
            <Icon name="compass" :size="14" />
            <span>查看全部</span>
          </button>
        </div>
        <div class="sim-grid">
          <MovieCard
            v-for="s in similar"
            :key="s.code"
            :item="s"
            @open="emit('navigate', '/movie/' + encodeURIComponent(s.code))"
            @actor="onActor"
            @maker="onMaker"
          />
        </div>
      </section>
    </template>
  </article>
</template>