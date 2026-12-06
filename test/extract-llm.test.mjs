import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveConfig } from '../lib/config.js'
import { callOpenAiCompatible, createLlmComplete } from '../lib/extract-llm.js'
import { sanitizePatch, settingsView } from '../lib/settings.js'

function llmConfig(overrides = {}) {
  return resolveConfig({ capture: { llm: overrides } }).capture.llm
}

function ctxFor({ text = '{"items":[]}', selection = { provider: 'deepseek-account', model: 'deepseek-flash' } } = {}) {
  const calls = []
  const ctx = {
    get(name) {
      if (name === 'llm') {
        return {
          stream(options) {
            calls.push(options)
            return (async function* generate() {
              if (text !== '') yield { type: 'text-delta', text }
              yield { type: 'finish', reason: { kind: 'stop' } }
            })()
          },
        }
      }
      if (name === 'agentDefaultModel') return { currentSelection: () => selection }
      return undefined
    },
  }
  return { ctx, calls }
}

test('fallback route uses capture.llm limits and forwards reasoningEffort', async () => {
  const settings = llmConfig({ maxOutputTokens: 9000, timeoutMs: 40000, reasoningEffort: 'low' })
  const { ctx, calls } = ctxFor()
  const complete = createLlmComplete(ctx, { config: { capture: { llm: settings } }, extractionApiKey: async () => '' })
  const text = await complete({ system: 'system', user: 'user' })
  assert.equal(text, '{"items":[]}')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'deepseek-account')
  assert.equal(calls[0].model, 'deepseek-flash')
  assert.equal(calls[0].maxTokens, 9000)
  assert.equal(calls[0].reasoningEffort, 'low')
  assert.ok(calls[0].signal instanceof AbortSignal)
  assert.ok(!calls[0].signal.aborted)
})

test('fallback route omits reasoningEffort when unset (provider default)', async () => {
  const settings = llmConfig({ maxOutputTokens: 2048 })
  const { ctx, calls } = ctxFor()
  const complete = createLlmComplete(ctx, { config: { capture: { llm: settings } }, extractionApiKey: async () => '' })
  await complete({ system: 's', user: 'u' })
  assert.equal(calls[0].maxTokens, 2048)
  assert.equal('reasoningEffort' in calls[0], false)
})

test('fallback route combines the caller signal with the configured timeout', async () => {
  const settings = llmConfig({ timeoutMs: 60000 })
  const { ctx, calls } = ctxFor({ text: '' })
  const complete = createLlmComplete(ctx, { config: { capture: { llm: settings } }, extractionApiKey: async () => '' })
  const controller = new AbortController()
  const pending = complete({ system: 's', user: 'u', signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, /returned no text/)
  assert.equal(calls[0].signal.aborted, true)
})

test('fallback route reports configured limits when the model returns no text', async () => {
  const settings = llmConfig({ maxOutputTokens: 4096, reasoningEffort: 'high' })
  const { ctx } = ctxFor({ text: '' })
  const complete = createLlmComplete(ctx, { config: { capture: { llm: settings } }, extractionApiKey: async () => '' })
  await assert.rejects(complete({ system: 's', user: 'u' }), (error) => {
    assert.match(error.message, /deepseek-account\/deepseek-flash returned no text/)
    assert.match(error.message, /maxOutputTokens=4096/)
    assert.match(error.message, /reasoningEffort=high/)
    assert.match(error.message, /raise capture\.llm\.maxOutputTokens/)
    return true
  })
})

test('OpenAI-compatible route sends max_tokens, timeout signal and reasoning_effort', async () => {
  const settings = llmConfig({ baseURL: 'https://example.test/v1', model: 'chat-model', maxOutputTokens: 8192, reasoningEffort: 'medium' })
  const originalFetch = globalThis.fetch
  let seen
  globalThis.fetch = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) }
    return new Response(JSON.stringify({ choices: [{ message: { content: ' {"items":[]} ' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const text = await callOpenAiCompatible(settings, 'secret-key', { system: 'sys', user: 'usr' })
    assert.equal(text, '{"items":[]}')
    assert.equal(seen.url, 'https://example.test/v1/chat/completions')
    assert.equal(seen.body.max_tokens, 8192)
    assert.equal(seen.body.reasoning_effort, 'medium')
    assert.equal(seen.body.model, 'chat-model')
    assert.equal(seen.body.temperature, 0.2)
    assert.equal(seen.init.headers.authorization, 'Bearer secret-key')
    assert.ok(seen.init.signal instanceof AbortSignal)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('OpenAI-compatible route omits reasoning_effort unless configured', async () => {
  const settings = llmConfig({ baseURL: 'https://example.test/v1/chat/completions', model: 'chat-model' })
  const originalFetch = globalThis.fetch
  let seen
  globalThis.fetch = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) }
    return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    await callOpenAiCompatible(settings, '', { system: 'sys', user: 'usr' })
    assert.equal(seen.url, 'https://example.test/v1/chat/completions')
    assert.equal('reasoning_effort' in seen.body, false)
    assert.equal(seen.body.max_tokens, 4096)
    assert.equal('authorization' in seen.init.headers, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('OpenAI-compatible route reports configured limits on empty content', async () => {
  const settings = llmConfig({ baseURL: 'https://example.test/v1', model: 'chat-model', maxOutputTokens: 3000, reasoningEffort: 'low' })
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: '', reasoning_content: '' } }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  try {
    await assert.rejects(callOpenAiCompatible(settings, '', { system: 'sys', user: 'usr' }), (error) => {
      assert.match(error.message, /returned no content/)
      assert.match(error.message, /maxOutputTokens=3000/)
      assert.match(error.message, /reasoningEffort=low/)
      return true
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('resolveConfig defaults and validates extraction limits', () => {
  const defaults = llmConfig()
  assert.equal(defaults.maxOutputTokens, 4096)
  assert.equal(defaults.timeoutMs, 80000)
  assert.equal(defaults.reasoningEffort, '')
  assert.throws(() => resolveConfig({ capture: { llm: { reasoningEffort: 42 } } }), /capture\.llm\.reasoningEffort must be a string/)
  assert.equal(resolveConfig({ capture: { llm: { reasoningEffort: '  high  ' } } }).capture.llm.reasoningEffort, 'high')
})

test('settings layer accepts reasoningEffort and exposes the new defaults', () => {
  const patch = sanitizePatch({ capture: { llm: { reasoningEffort: 'low', maxOutputTokens: 6000 } } })
  assert.deepEqual(patch, { capture: { llm: { reasoningEffort: 'low', maxOutputTokens: 6000 } } })
  const view = settingsView(resolveConfig({}))
  assert.equal(view.capture.llm.maxOutputTokens, 4096)
  assert.equal(view.capture.llm.timeoutMs, 80000)
  assert.equal(view.capture.llm.reasoningEffort, '')
  assert.throws(
    () => sanitizePatch({ capture: { llm: { unknownKey: 1 } } }),
    /unknownKey is not editable/,
  )
})
