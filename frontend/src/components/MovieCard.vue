<script setup>
import { ref, computed } from 'vue'
import Icon from './Icon.vue'
import { openShots, openResources } from '../composables/useDialog'

const props = defineProps({
  item: { type: Object, required: true },
  selectable: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
  listNote: { type: String, default: '' }
})
const emit = defineEmits(['open', 'actor', 'maker', 'toggleSelect', 'shots'])

const loaded = ref(false)
const copied = ref(false)
const magnetCopied = ref(false)
const wanted = ref(false)
const expanded = ref(false)
let magnetTimer

const coverSrc = computed(() => props.item.cover || '')
const title = computed(() => props.item.title || props.item.title_zh || props.item.code)
const isPortrait = computed(() => true)

const pair = computed(() => {
  const c = (props.item.code || '  ').trim()
  return [c[0] || '', c[c.length - 1] || '']
})

function onCoverLoad() { loaded.value = true }
function onCoverError() { loaded.value = false }

function open(e) {
  if (e && e.target.closest('button')) return
  emit('open', props.item)
}

function onShotsClick(e) {
  e.stopPropagation()
  openShots(props.item)
  emit('shots', props.item)
}

function onResourcesClick(e) {
  e.stopPropagation()
  openResources(props.item)
}

async function copyMagnet(e) {
  e.stopPropagation()
  const link = props.item.link || props.item.resources?.[0]?.link
  if (!link) return
  try {
    await navigator.clipboard.writeText(link)
  } catch (err) {}
  magnetCopied.value = true
  clearTimeout(magnetTimer)
  magnetTimer = setTimeout(() => (magnetCopied.value = false), 1500)
}

function copyCode(e) {
  e.stopPropagation()
  const code = props.item.code
  if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {})
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

function toggleSelect(e) {
  e.stopPropagation()
  emit('toggleSelect', props.item, e.shiftKey)
}

function onActor(e, name) {
  e.stopPropagation()
  emit('actor', name)
}

function onMaker(e) {
  e.stopPropagation()
  emit('maker', props.item.maker)
}

function fmt(n) {
  return (n || 0).toLocaleString('en-US')
}
</script>

<template>
  <article
    class="card clickable"
    :class="{ selectable, selected }"
    @click="open"
  >
    <div class="cover" :class="{ loading: !loaded && coverSrc }">
      <div class="ph" aria-hidden="true">
        <span>{{ pair[0] }}</span>
        <b>{{ pair[1] }}</b>
      </div>

      <a
        v-if="coverSrc"
        class="cover-btn"
        :href="'/movie/' + item.code"
        :aria-label="item.code + ' 封面'"
        @click.prevent.stop="open"
      >
        <img
          :src="coverSrc"
          :alt="item.code"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          :class="['portrait-img', { in: loaded, ready: loaded }]"
          @load="onCoverLoad"
          @error="onCoverError"
        />
      </a>
      <div v-else class="empty">{{ item.missing ? '未找到' : item.waiting ? '获取中' : '无封面' }}</div>

      <button
        class="code"
        :class="{ done: copied }"
        type="button"
        :title="item.code"
        @click="copyCode"
      >
        <span>{{ copied ? '已复制' : item.code }}</span>
        <Icon :name="copied ? 'check' : 'copy'" :size="11" />
      </button>

      <button
        v-if="selectable"
        class="select-check"
        :class="{ on: selected }"
        type="button"
        @click="toggleSelect"
      >
        <Icon v-if="selected" name="check" :size="12" />
      </button>

      <div v-else class="tools">
        <button
          class="tool want"
          :class="{ on: wanted }"
          type="button"
          :title="item.code"
          @click.stop="wanted = !wanted"
        >
          <Icon name="heart" :size="15" :filled="wanted" />
        </button>
        <button
          v-if="item.shot"
          class="tool eye"
          type="button"
          :title="'预览截图 ' + item.code"
          @click.stop="onShotsClick"
        >
          <Icon name="eye" :size="15" />
        </button>
        <button
          v-if="item.link || (item.resources && item.resources.length)"
          class="tool res"
          type="button"
          :title="'资源 ' + item.code"
          @click.stop="onResourcesClick"
        >
          <Icon name="link" :size="15" />
        </button>
      </div>

      <div v-if="item.pending" class="corner">
        <span class="badge" title="待审核">待审核</span>
      </div>

      <span v-if="item.score != null" class="score" :title="'评分 ' + item.score.toFixed(2)">
        <Icon name="star" :size="11" filled />
        <span class="sr-only">评分</span>
        <b>{{ item.score.toFixed(2) }}</b>
        <small>{{ fmt(item.votes) }}<span class="sr-only">({{ fmt(item.votes) }} 票)</span></small>
      </span>
    </div>

    <div class="body">
      <h3 class="title" :title="title">
        <a class="title-btn" :href="'/movie/' + item.code" @click.prevent.stop="open">{{ title }}</a>
      </h3>

      <div class="who">
        <div v-if="item.actors && item.actors.length" class="tags">
          <span v-for="a in item.actors" :key="a" class="tag">
            <button class="tag-name" lang="ja" type="button" :title="a" @click="onActor($event, a)">{{ a }}</button>
          </span>
        </div>
        <button v-if="item.comments" class="cmt" type="button" @click.stop>
          <Icon name="message" :size="12" />
          <span>{{ item.comments }}</span>
        </button>
      </div>

      <div class="sub">
        <span class="meta-wrap">
          <span class="meta" :title="(item.date || '') + ' ' + (item.maker || '')">
            <span v-if="item.date" class="date">{{ item.date }}</span>
            <span v-if="item.date && item.maker" class="sep" aria-hidden="true">·</span>
            <button v-if="item.maker" class="maker" lang="ja" type="button" :title="item.maker" @click="onMaker">{{ item.maker }}</button>
          </span>
        </span>
        <a v-if="item.subtitle" class="subtitle" :href="item.subtitle" target="_blank" rel="noopener noreferrer" download>字幕</a>
      </div>

      <p v-if="listNote" class="list-note" :title="listNote">{{ listNote }}</p>

      <div v-if="item.link || (item.resources && item.resources.length)" class="actions" :class="{ expanded }">
        <button
          class="btn copy-btn"
          :class="{ done: magnetCopied }"
          type="button"
          :title="item.link || ''"
          @click="copyMagnet"
        >
          <span class="copy-text">{{ magnetCopied ? '已复制' : (item.linkType === 'magnet' ? '复制磁力' : '复制链接') }}</span>
        </button>
        <button
          v-if="(item.resources && item.resources.length > 1) || (item.link && item.resources && item.resources.length)"
          class="btn copy-multi"
          type="button"
          :title="'共 ' + ((item.resources?.length || 0) + (item.link ? 1 : 0)) + ' 个资源'"
          @click.stop="onResourcesClick"
        >
          <Icon name="layers" :size="12" />
          <span>{{ (item.resources?.length || 0) + (item.link ? 1 : 0) }}</span>
        </button>
        <button
          class="btn more-btn"
          type="button"
          :aria-expanded="expanded"
          aria-label="更多"
          @click.stop="expanded = !expanded"
        >
          <Icon :name="expanded ? 'close' : 'more'" :size="16" />
        </button>
      </div>
    </div>
  </article>
</template>