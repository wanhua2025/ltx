import { reactive } from 'vue'

const state = reactive({
  cover: { open: false, item: null },
  shots: { open: false, item: null, index: 0, shots: [] },
  resources: { open: false, item: null }
})

export function useDialogs() {
  return state
}

export function openCover(item) {
  state.cover.item = item
  state.cover.open = true
}

export function closeCover() {
  state.cover.open = false
  state.cover.item = null
}

export function openShots(item, shots = [], index = 0) {
  state.shots.item = item
  state.shots.shots = shots.length ? shots : (item?.shot ? [item.shot] : [])
  state.shots.index = Math.min(Math.max(0, index), Math.max(0, state.shots.shots.length - 1))
  state.shots.open = true
}

export function closeShots() {
  state.shots.open = false
  state.shots.item = null
  state.shots.shots = []
  state.shots.index = 0
}

export function openResources(item) {
  state.resources.item = item
  state.resources.open = true
}

export function closeResources() {
  state.resources.open = false
  state.resources.item = null
}