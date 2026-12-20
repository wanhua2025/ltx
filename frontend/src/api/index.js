export async function fetchItems(params = {}, signal) {
  const qs = new URLSearchParams()
  if (params.offset) qs.set('offset', params.offset)
  if (params.limit) qs.set('limit', params.limit)
  if (params.q) qs.set('q', params.q)
  if (params.actor) qs.set('actor', params.actor)
  if (params.maker) qs.set('maker', params.maker)
  if (params.genre) qs.set('genre', params.genre)
  const url = '/api/items' + (qs.toString() ? '?' + qs.toString() : '')
  const resp = await fetch(url, signal ? { signal } : undefined)
  if (!resp.ok) throw new Error('HTTP ' + resp.status)
  return resp.json()
}

export async function fetchItem(code) {
  const resp = await fetch('/api/items/' + encodeURIComponent(code))
  if (!resp.ok) {
    if (resp.status === 404) return null
    throw new Error('HTTP ' + resp.status)
  }
  return resp.json()
}

export async function fetchMeta() {
  const resp = await fetch('/api/meta')
  if (!resp.ok) throw new Error('HTTP ' + resp.status)
  return resp.json()
}

export async function fetchItemsQuery(body) {
  const resp = await fetch('/api/items/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!resp.ok) throw new Error('HTTP ' + resp.status)
  return resp.json()
}