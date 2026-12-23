import fs from 'node:fs'
import path from 'node:path'
import yaml from 'js-yaml'
import type { ProviderId } from '../types/provider'

interface Settings {
  apiKey: string
  baseUrl?: string
  proxy?: string
}
type Entries = Partial<Record<ProviderId, Partial<Settings>>>
let configured: Entries | undefined
function localEntries(): Entries {
  if (configured) return configured
  const file = path.join(process.cwd(), 'server-providers.yml')
  if (!fs.existsSync(file)) return (configured = {})
  try {
    const config = yaml.load(fs.readFileSync(file, 'utf8')) as { providers?: Entries } | null
    return (configured = config?.providers || {})
  } catch {
    // YAML parser errors can echo a line containing credentials.
    console.warn('Invalid classroom provider configuration')
    return (configured = {})
  }
}

const value = (raw: unknown) => (typeof raw === 'string' ? raw.trim() || undefined : undefined)
export function providerSettings(provider: ProviderId, entries: Entries = localEntries()): Settings {
  const prefix = provider.toUpperCase()
  const defaults = entries[provider] ?? {}
  return {
    apiKey: value(process.env[prefix + '_API_KEY']) || value(defaults.apiKey) || '',
    baseUrl: value(process.env[prefix + '_BASE_URL']) || value(defaults.baseUrl),
    proxy: value(defaults.proxy),
  }
}
