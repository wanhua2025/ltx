<script setup>
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { useDialogs, closeCover } from '../composables/useDialog'

const d = useDialogs()
const dlg = ref(null)
const state = ref('loading')

const item = computed(() => d.cover.item)
const code = computed(() => item.value?.code || '')
const title = computed(() => {
  const it = item.value
  if (!it) return ''
  const zh = (it.title_zh || '').trim()
  const t = (it.title || '').trim()
  return zh || t || it.code
})
const src = computed(() => item.value?.cover || '')

watch(() => d.cover.open, (open) => {
  if (open) {
    state.value = 'loading'
    if (dlg.value && !dlg.value.open) {
      dlg.value.showModal()
    }
  } else if (dlg.value && dlg.value.open) {
    dlg.value.close()
  }
})

watch(src, () => { state.value = 'loading' })

function onClose() {
  closeCover()
}

function onBackdrop(e) {
  if (e.target === e.currentTarget || e.target.classList.contains('stage')) {
    closeCover()
  }
}

function onLoad() { state.value = 'ok' }
function onError() { state.value = 'error' }

async function copyCode() {
  try {
    await navigator.clipboard.writeText(code.value)
  } catch (e) {}
}
</script>

<template>
  <dialog
    ref="dlg"
    class="cover-view"
    :aria-label="item ? '封面 ' + code : '封面'"
    @close="onClose"
    @click="onBackdrop"
  >
    <template v-if="item">
      <div class="shot-head">
        <b>{{ code }}</b>
        <span class="title" :lang="title" :title="title">{{ title }}</span>
        <a
          v-if="src"
          class="btn"
          :href="src"
          target="_blank"
          rel="noopener noreferrer"
          title="查看原图"
        >
          <Icon name="external" :size="15" />
          <span>原图</span>
        </a>
        <button class="btn" type="button" title="复制番号" @click="copyCode">
          <Icon name="copy" :size="14" />
          <span>复制</span>
        </button>
        <button class="btn" type="button" title="关闭" aria-label="关闭" autofocus @click="closeCover">
          <Icon name="close" :size="16" />
        </button>
      </div>

      <div class="stage">
        <div v-if="state === 'loading'" class="shot-loading" role="status" aria-live="polite">
          <span class="sr-only">加载中…</span>
          <div class="shot-sk-grid" aria-hidden="true">
            <div v-for="n in 6" :key="n" class="sk shot-sk-cell"><i></i></div>
          </div>
        </div>

        <p v-else-if="state === 'error'" class="hint" role="alert">
          加载失败
          <a v-if="src" :href="src" target="_blank" rel="noopener noreferrer">打开原图</a>
        </p>

        <img
          v-show="state === 'ok'"
          :class="{ ready: state === 'ok' }"
          :src="src"
          :alt="item ? '封面 ' + code : ''"
          referrerpolicy="no-referrer"
          @load="onLoad"
          @error="onError"
        />
      </div>
    </template>
  </dialog>
</template>