/**
 * One-shot completion used by every LLM pass in the plugin (extraction,
 * admission judge, project digest, conflict judge).
 *
 * Two routes, in order of preference:
 *   1. the explicit OpenAI-compatible endpoint (`capture.llm.baseURL` +
 *      `capture.llm.model`), talking `/chat/completions` with strict JSON
 *      output requested by the prompt;
 *   2. otherwise the agent default model through the harness `llm` service.
 *
 * Both routes honour the same limits from `capture.llm`:
 *   - `maxOutputTokens`: `max_tokens` / `maxTokens` (a cap, not a cost);
 *   - `timeoutMs`: request deadline, combined with a caller signal;
 *   - `reasoningEffort`: forwarded when set (fallback route only; the
 *     OpenAI-compatible route forwards it as `reasoning_effort`). Thinking
 *     models otherwise spend the whole output budget on reasoning and return
 *     no content, which used to surface as a bare "no content" error.
 */
const DEFAULT_TEMPERATURE = 0.2

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {import('./service.js').MemoryService} service
 * @returns {(request: { system: string, user: string, signal?: AbortSignal }) => Promise<string>}
 */
export function createLlmComplete(ctx, service) {
  return async ({ system, user, signal }) => {
    const extraction = service.config.capture.llm
    if (extraction.baseURL !== '' && extraction.model !== '') {
      const apiKey = await service.extractionApiKey()
      return callOpenAiCompatible(extraction, apiKey, { system, user, signal })
    }
    const llm = ctx.get('llm')
    if (llm === undefined || typeof llm.stream !== 'function') {
      throw new Error('no extraction provider is configured and the llm service is unavailable')
    }
    const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
    if (selection === undefined || selection === null || selection.provider === undefined) {
      throw new Error('no extraction provider is configured and no default model selection is available')
    }
    const timeout = AbortSignal.timeout(extraction.timeoutMs)
    const callSignal = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    const chunks = llm.stream({
      provider: selection.provider,
      model: selection.model,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
      maxTokens: extraction.maxOutputTokens,
      ...(extraction.reasoningEffort === '' ? {} : { reasoningEffort: extraction.reasoningEffort }),
      signal: callSignal,
    })
    let text = ''
    for await (const chunk of chunks) {
      if (chunk.type === 'text-delta') text += chunk.text
      else if (chunk.type === 'finish' && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
        throw new Error(`model call ended with ${chunk.reason.kind}`)
      }
    }
    if (text.trim() === '') {
      throw new Error(
        `extraction model ${selection.provider}/${selection.model} returned no text ` +
          `(maxOutputTokens=${extraction.maxOutputTokens}, ` +
          `reasoningEffort=${extraction.reasoningEffort === '' ? 'provider default' : extraction.reasoningEffort}); ` +
          'reasoning may have consumed the whole output budget — raise capture.llm.maxOutputTokens or set capture.llm.reasoningEffort',
      )
    }
    return text
  }
}

/**
 * @param {Record<string, any>} config effective `capture.llm`
 * @param {string} apiKey
 * @param {{ system: string, user: string, signal?: AbortSignal }} request
 * @returns {Promise<string>}
 */
export async function callOpenAiCompatible(config, apiKey, { system, user, signal }) {
  const endpoint = /\/chat\/completions$/i.test(config.baseURL)
    ? config.baseURL
    : `${config.baseURL}/chat/completions`
  const timeout = AbortSignal.timeout(config.timeoutMs)
  const composite = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  const headers = { 'content-type': 'application/json' }
  if (apiKey !== '') headers.authorization = `Bearer ${apiKey}`
  const payload = {
    model: config.model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: config.maxOutputTokens,
    temperature: DEFAULT_TEMPERATURE,
    stream: false,
  }
  // Only sent when configured: providers that do not know the field would 400.
  if (config.reasoningEffort !== '') payload.reasoning_effort = config.reasoningEffort
  const startedAt = Date.now()
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: composite,
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(`extraction provider returned ${response.status} after ${Date.now() - startedAt}ms: ${detail.slice(0, 240)}`)
  }
  let body
  try {
    body = await response.json()
  } catch (error) {
    throw new Error(`extraction provider returned invalid JSON: ${String(error)}`)
  }
  const message = body?.choices?.[0]?.message
  const content = typeof message?.content === 'string' ? message.content.trim() : ''
  if (content !== '') return content
  const reasoning = typeof message?.reasoning_content === 'string' ? message.reasoning_content.trim() : ''
  if (reasoning !== '') return reasoning
  throw new Error(
    `extraction provider returned no content (${describeLimits(config)}); ` +
      'reasoning may have consumed the whole output budget — raise capture.llm.maxOutputTokens or set capture.llm.reasoningEffort',
  )
}

/** @param {Record<string, any>} config effective `capture.llm` */
function describeLimits(config) {
  const effort = config.reasoningEffort === '' ? 'provider default' : config.reasoningEffort
  return `model=${config.model}, maxOutputTokens=${config.maxOutputTokens}, reasoningEffort=${effort}, timeoutMs=${config.timeoutMs}`
}
