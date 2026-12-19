import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isOAuthProvider,
  normalizeNextPath,
  oauthErrorMessage,
  oauthProviderName
} from '../shared/utils/oauth.js'
import {
  codeChallengeFor,
  createPkcePair,
  generateOAuthState,
  isOAuthStateFormat
} from '../server/utils/oauth/pkce.js'

test('OAuth: возврат разрешён только на внутренние пути сайта', () => {
  assert.equal(normalizeNextPath('/track/elbrus?tab=photos#top'), '/track/elbrus?tab=photos#top')
  assert.equal(normalizeNextPath('/settings/profile'), '/settings/profile')
  assert.equal(normalizeNextPath(''), '/map')
  assert.equal(normalizeNextPath(null), '/map')
  assert.equal(normalizeNextPath('/settings/profile', '/settings/profile'), '/settings/profile')
})

test('OAuth: внешние адреса и подмена схемы отбрасываются', () => {
  for (const value of [
    'https://evil.example/path',
    '//evil.example/path',
    '\\\\evil.example\\path',
    '/\\evil.example',
    '/track\nLocation: https://evil.example',
    'javascript:alert(1)',
    'track/elbrus'
  ]) {
    assert.equal(normalizeNextPath(value, '/map'), '/map', value)
  }
})

test('OAuth: state и PKCE соответствуют требованиям провайдеров', () => {
  const state = generateOAuthState()
  assert.ok(state.length >= 32)
  assert.match(state, /^[A-Za-z0-9_-]+$/)
  assert.equal(isOAuthStateFormat(state), true)
  assert.equal(isOAuthStateFormat('short'), false)

  const { verifier, challenge } = createPkcePair()
  assert.ok(verifier.length >= 43 && verifier.length <= 128)
  assert.match(verifier, /^[A-Za-z0-9_-]+$/)
  assert.equal(codeChallengeFor(verifier), challenge)
  assert.match(challenge, /^[A-Za-z0-9_-]+$/)
  assert.notEqual(verifier, challenge)
})

test('OAuth: провайдеры и тексты ошибок', () => {
  assert.equal(isOAuthProvider('vk'), true)
  assert.equal(isOAuthProvider('yandex'), true)
  assert.equal(isOAuthProvider('github'), false)
  assert.equal(oauthProviderName('vk'), 'VK ID')
  assert.equal(oauthProviderName('yandex'), 'Яндекс ID')
  assert.match(oauthErrorMessage('provider_failed', 'vk'), /Не удалось войти через VK ID/)
  assert.match(oauthErrorMessage('last_method', 'yandex'), /последний способ входа/)
  assert.match(oauthErrorMessage('unknown', 'vk'), /Не удалось выполнить вход/)
})
