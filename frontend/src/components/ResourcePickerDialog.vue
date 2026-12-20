<script setup>
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { useDialogs, closeResources } from '../composables/useDialog'

const d = useDialogs()
const dlg = ref(null)
const copiedIndex = ref(-1)

const item = computed(() => d.resources.item)

const allResources = computed(() => {
  const res = []
  if (item.value?.link) {
    res.push({
      link: item.value.link,
      type: item.value.linkType || (item.value.link.startsWith('magnet:') ? 'magnet' : 'http'),
      size: item.value.size || 0,
      main: true
    })
  }
  if (item.value?.resources?.length) {
    for (const r of item.value.resources) {
      res.push({
        link: r.link,
        type: r.type || (r.link.startsWith('magnet:') ? 'magnet' : 'http'),
        size: r.size || 0,
        main: false
      })
    }
  }
  return res
})

const code = computed(() => item.value?.code || '')

watch(() => d.resources.open, (open) => {
  if (open) {
    copiedIndex.value = -1
    if (dlg.value && !dlg.value.open) {
      dlg.value.showModal()
    }
  } else if (dlg.value && dlg.value.open) {
    dlg.value.close()
  }
})

function onClose() {
  closeResources()
}

function onBackdrop(e) {
  if (e.target === e.currentTarget || e.target.classList.contains('stage')) {
    closeResources()
  }
}

function typeLabel(t) {
  if (!t) return '链接'
  const map = { magnet: '磁力', http: 'HTTP', https: 'HTTPS', ed2k: 'ED2K', torrent: '种子' }
  return map[t] || t.toUpperCase()
}

function typeIcon(t) {
  if (t === 'magnet') return 'link'
  if (t === 'http' || t === 'https') return 'external'
  return 'download'
}

function fmtSize(bytes) {
  if (!bytes) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let n = bytes, i = 0
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  return n.toFixed(i === 0 ? 0 : 2) + ' ' + units[i]
}

async function copy(i) {
  const r = allResources.value[i]
  if (!r) return
  try {
    await navigator.clipboard.writeText(r.link)
  } catch (e) {}
  copiedIndex.value = i
  setTimeout(() => { if (copiedIndex.value === i) copiedIndex.value = -1 }, 1400)
}

function openLink(i) {
  const r = allResources.value[i]
  if (!r) return
  if (r.type === 'http' || r.type === 'https') {
    window.open(r.link, '_blank')
  } else {
    window.location.href = r.link
  }
}

async function copyAll() {
  const text = allResources.value.map(r => r.link).join('\n')
  try {
    await navigator.clipboard.writeText(text)
  } catch (e) {}
}
</script>

<template>
  <dialog
    ref="dlg"
    class="res-pick"
    :aria-label="'资源 ' + code"
    @close="onClose"
    @click="onBackdrop"
  >
    <div class="rp-head">
      <b>资源列表</b>
      <span v-if="code" class="title">{{ code }}</span>
      <span class="count">{{ allResources.length }} 项</span>
      <button v-if="allResources.length > 1" class="btn" type="button" title="复制全部" @click="copyAll">
        <Icon name="layers" :size="14" />
        <span>复制全部</span>
      </button>
      <button class="btn" type="button" title="关闭" aria-label="关闭" autofocus @click="closeResources">
        <Icon name="close" :size="16" />
      </button>
    </div>

    <div class="rp-list">
      <div v-for="(r, i) in allResources" :key="i" class="rp-item">
        <div class="rp-main">
          <span class="rp-type">
            <Icon :name="typeIcon(r.type)" :size="13" />
            <span>{{ typeLabel(r.type) }}</span>
          </span>
          <code class="rp-link" :title="r.link">{{ r.link }}</code>
          <span v-if="r.size" class="rp-size">{{ fmtSize(r.size) }}</span>
          <span v-if="r.main" class="rp-main-tag">主</span>
        </div>
        <div class="rp-act">
          <button
            class="btn"
            :class="{ done: copiedIndex === i }"
            type="button"
            :title="copiedIndex === i ? '已复制' : '复制'"
            @click="copy(i)"
          >
            <Icon :name="copiedIndex === i ? 'check' : 'copy'" :size="14" />
            <span>{{ copiedIndex === i ? '已复制' : '复制' }}</span>
          </button>
          <button
            v-if="r.type === 'http' || r.type === 'https'"
            class="btn"
            type="button"
            title="打开链接"
            @click="openLink(i)"
          >
            <Icon name="external" :size="14" />
          </button>
        </div>
      </div>
      <div v-if="!allResources.length" class="rp-empty">暂无可用资源</div>
    </div>
  </dialog>
</template>