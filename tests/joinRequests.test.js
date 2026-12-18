import test from 'node:test'
import assert from 'node:assert/strict'
import { useJoinRequests } from '../app/composables/useJoinRequests.js'

// Nuxt-автоимпорты (useState, $fetch, useNuxtApp) в композабле вызываются как
// глобальные — для теста подменяем их минимальными заглушками
function setupNuxt({ initialState = {}, fetchImpl }) {
  const refs = new Map()

  globalThis.useState = (key, init) => {
    if (!refs.has(key)) {
      refs.set(key, { value: initialState[key] !== undefined ? initialState[key] : init() })
    }

    return refs.get(key)
  }
  globalThis.useNuxtApp = () => ({})
  globalThis.$fetch = fetchImpl

  return refs
}

function teardownNuxt() {
  delete globalThis.useState
  delete globalThis.useNuxtApp
  delete globalThis.$fetch
}

test('заявки грузятся на клиенте, даже если SSR оставил isLoading = true', async () => {
  const requests = [{ trackId: 't1', trackName: 'Трек', userId: 'u1', username: 'user' }]
  let fetchCalls = 0
  const refs = setupNuxt({
    // Состояние из payload серверной отрисовки: запрос там не дождались
    initialState: {
      'join-requests:list': [],
      'join-requests:loading': true,
      'join-requests:error': '',
      'join-requests:loaded': false
    },
    fetchImpl: async () => {
      fetchCalls += 1

      return { requests, count: requests.length }
    }
  })

  try {
    const { requests: list, isLoading, isLoaded, loadJoinRequests } = useJoinRequests()

    await loadJoinRequests(true)

    assert.equal(fetchCalls, 1)
    assert.deepEqual(list.value, requests)
    assert.equal(isLoading.value, false)
    assert.equal(isLoaded.value, true)
    assert.equal(refs.get('join-requests:loading').value, false)
  } finally {
    teardownNuxt()
  }
})

test('повторный вызов во время запроса не шлёт второй запрос', async () => {
  let fetchCalls = 0
  let resolveFetch = null
  setupNuxt({
    fetchImpl: () => {
      fetchCalls += 1

      return new Promise((resolve) => {
        resolveFetch = () => resolve({ requests: [], count: 0 })
      })
    }
  })

  try {
    const { loadJoinRequests, isLoading } = useJoinRequests()
    const first = loadJoinRequests(true)

    assert.equal(isLoading.value, true)
    await loadJoinRequests(true)
    assert.equal(fetchCalls, 1)

    resolveFetch()
    await first
    assert.equal(isLoading.value, false)
  } finally {
    teardownNuxt()
  }
})
