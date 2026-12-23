import { createOpenAI } from '@ai-sdk/openai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import type { LanguageModel } from 'ai'
import type { ProviderId, ModelInfo, ModelConfig, ThinkingConfig } from '@/lib/classroom/types/provider'
import { PROVIDERS } from './catalog'
import { thinkingContext } from './thinking-context'

export interface ModelWithInfo {
  model: LanguageModel
  modelInfo: ModelInfo | null
}

/**
 * Return vendor-specific body params to inject for OpenAI-compatible providers.
 * Called from the custom fetch wrapper inside getModel().
 */
function getCompatThinkingBodyParams(
  providerId: ProviderId,
  config: ThinkingConfig,
): Record<string, unknown> | undefined {
  if (config.enabled === false) {
    switch (providerId) {
      // Kimi / DeepSeek / GLM use { thinking: { type: "disabled" } }
      case 'kimi':
      case 'deepseek':
      case 'glm':
        return { thinking: { type: 'disabled' } }
      // Qwen / SiliconFlow use { enable_thinking: false }
      case 'qwen':
      case 'siliconflow':
        return { enable_thinking: false }
      default:
        return undefined
    }
  }
  if (config.enabled === true) {
    switch (providerId) {
      case 'kimi':
      case 'deepseek':
      case 'glm':
        return { thinking: { type: 'enabled' } }
      case 'qwen':
      case 'siliconflow':
        return { enable_thinking: true }
      default:
        return undefined
    }
  }
  return undefined
}

function normalizeMiniMaxAnthropicBaseUrl(providerId: ProviderId, baseUrl?: string): string | undefined {
  if (providerId !== 'minimax' || !baseUrl) {
    return baseUrl
  }

  const trimmed = baseUrl.replace(/\/$/, '')
  if (trimmed.endsWith('/anthropic/v1')) {
    return trimmed
  }
  if (trimmed.endsWith('/anthropic')) {
    return `${trimmed}/v1`
  }
  return `${trimmed}/anthropic/v1`
}

/**
 * Get a configured language model instance with its info
 * Accepts individual parameters for flexibility and security
 */
export function getModel(config: ModelConfig): ModelWithInfo {
  const provider = PROVIDERS[config.providerId]
  if (!provider) throw new Error('Unknown model provider')
  const { type: providerType, requiresApiKey } = provider

  // Validate API key if required
  if (requiresApiKey && !config.apiKey) {
    throw new Error(`API key required for provider: ${config.providerId}`)
  }

  // Use provided API key, or empty string for providers that don't require one
  const effectiveApiKey = config.apiKey || ''

  // Resolve base URL: explicit > provider default > SDK default
  const effectiveBaseUrl = normalizeMiniMaxAnthropicBaseUrl(
    config.providerId,
    config.baseUrl || provider?.defaultBaseUrl || undefined,
  )

  let model: LanguageModel

  switch (providerType) {
    case 'openai': {
      const openaiOptions: Parameters<typeof createOpenAI>[0] = {
        apiKey: effectiveApiKey,
        baseURL: effectiveBaseUrl,
      }

      // For OpenAI-compatible providers (not native OpenAI), add a fetch
      // wrapper that injects vendor-specific thinking params into the HTTP
      // body. The thinking config is read from AsyncLocalStorage, set by
      // callLLM / streamLLM at call time.
      if (config.providerId !== 'openai') {
        const providerId = config.providerId
        openaiOptions.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
          const thinking = thinkingContext.getStore()
          if (thinking && init?.body && typeof init.body === 'string') {
            const extra = getCompatThinkingBodyParams(providerId, thinking)
            if (extra) {
              try {
                const body = JSON.parse(init.body)
                Object.assign(body, extra)
                init = { ...init, body: JSON.stringify(body) }
              } catch {
                /* leave body as-is */
              }
            }
          }
          return globalThis.fetch(url, init)
        }
      }

      const openai = createOpenAI(openaiOptions)
      model = openai.chat(config.modelId)
      break
    }

    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey: effectiveApiKey,
        baseURL: effectiveBaseUrl,
      })
      model = anthropic.chat(config.modelId)
      break
    }

    case 'google': {
      const googleOptions: Parameters<typeof createGoogleGenerativeAI>[0] = {
        apiKey: effectiveApiKey,
        baseURL: effectiveBaseUrl,
      }
      if (config.proxy) {
        // Dynamic require to avoid bundling undici on the client side
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { ProxyAgent, fetch: undiciFetch } = require('undici')
        const agent = new ProxyAgent(config.proxy)
        googleOptions.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
          undiciFetch(input as string, {
            ...(init as Record<string, unknown>),
            dispatcher: agent,
          }).then((r: unknown) => r as Response)) as typeof fetch
      }
      const google = createGoogleGenerativeAI(googleOptions)
      model = google.chat(config.modelId)
      break
    }

    default:
      throw new Error(`Unsupported provider type: ${providerType}`)
  }

  // Look up model info from the provider registry
  const modelInfo = provider?.models.find((m) => m.id === config.modelId) || null

  return { model, modelInfo }
}

/** Recognize the deployed provider/model format, historical provider:model,
 * and bare model IDs, including namespaced IDs containing slashes. */
export function parseModelString(raw: string): { providerId: ProviderId; modelId: string } {
  const text = raw.trim()
  const split = text.search(/[/:]/)
  if (split > 0) {
    const providerId = text.slice(0, split).toLowerCase() as ProviderId
    const modelId = text.slice(split + 1).trim()
    if (Object.hasOwn(PROVIDERS, providerId)) {
      if (!modelId) throw new Error('Missing model ID')
      return { providerId, modelId }
    }
    if (text[split] === ':') throw new Error('Unknown model provider')
  }
  if (!text || split === 0) throw new Error('Missing model ID')
  return { providerId: 'openai', modelId: text }
}
