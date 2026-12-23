import { getModel, parseModelString } from '../ai/providers'
import { providerSettings } from './provider-config'

/** Credentials and endpoints are resolved only from server configuration. */
export function resolveModel() {
  const { providerId, modelId } = parseModelString(process.env.DEFAULT_MODEL || 'openai/gpt-4o-mini')
  return getModel({ providerId, modelId, ...providerSettings(providerId) })
}
