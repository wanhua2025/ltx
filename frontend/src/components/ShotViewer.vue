<script setup>
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { useDialogs, closeShots } from '../composables/useDialog'

const d = useDialogs()
const dlg = ref(null)
const state = ref('loading')

const item = computed(() => d.shots.item)
const code = computed(() => item.value?.code || '')
const title = computed(() => {
  const it = item.value
  if (!it) return ''
  const zh = (it.title_zh || '').trim()
  const t = (it.title || '').trim()
  return zh || t || it.code
})
const shot = computed(() => item.value?.shot || '')

watch(() => d.shots.open, (open) => {
  if (open) {
    state.value = 'loading'
    if (dlg.value && !dlg.value.open) {
      dlg.value.showModal()
    }
  } else if (dlg.value && dlg.value.open) {
    dlg.value.close()
  }
})

watch(shot, () => { state.value = 'loading' })

function onClose() {
  closeShots()
}

function onBackdrop(e) {
  if (e.target === e.currentTarget || e.target.classList.contains('stage')) {
    closeShots()
  }
}

function onLoad() { state.value = 'ok' }
function onError() { state.value = 'error' }
</script>

<template>
  <dialog
    ref="dlg"
    class="shots"
    :aria-label="item ? '截图 ' + code : '截图'"
    @close="onClose"
    @click="onBackdrop"
  >
    <template v-if="item">
      <div class="bar">
        <b>{{ code }}</b>
        <span class="title" :lang="title" :title="title">{{ title }}</span>
        <a
          v-if="shot"
          class="btn"
          :href="shot"
          target="_blank"
          rel="noopener noreferrer"
          title="查看原图"
        >
          <Icon name="external" :size="15" />
          <span>原图</span>
        </a>
        <button class="btn" type="button" title="关闭" aria-label="关闭" autofocus @click="closeShots">
          <Icon name="close" :size="16" />
        </button>
      </div>

      <div class="stage">
        <div v-if="state === 'loading'" class="shot-sk" role="status" aria-live="polite">
          <span class="sr-only">加载中…</span>
          <div class="shot-sk-head" aria-hidden="true">
            <i class="sk"></i><i class="sk"></i><i class="sk"></i>
          </div>
          <div class="shot-sk-grid" aria-hidden="true">
            <div v-for="n in 12" :key="n" class="sk shot-sk-cell"><i></i></div>
          </div>
        </div>

        <p v-else-if="state === 'error'" class="hint" role="alert">
          加载失败
          <a v-if="shot" :href="shot" target="_blank" rel="noopener noreferrer">打开原图</a>
        </p>

        <img
          v-show="state === 'ok'"
          :class="{ ready: state === 'ok' }"
          :src="shot"
          :alt="item ? '截图 ' + code : ''"
          referrerpolicy="no-referrer"
          @load="onLoad"
          @error="onError"
        />
      </div>
    </template>
  </dialog>
</template>