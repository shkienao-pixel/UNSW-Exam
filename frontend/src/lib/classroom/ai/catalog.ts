/**
 * Model metadata inherited from the original Exam Master registry
 *
 * Supports multiple AI providers through Vercel AI SDK:
 * - OpenAI (native)
 * - Anthropic Claude (native)
 * - Google Gemini (native)
 * - MiniMax (Anthropic-compatible, recommended by official)
 * - OpenAI-compatible providers (DeepSeek, Kimi, GLM, SiliconFlow, Doubao, etc.)
 *
 * Sources:
 * - https://platform.openai.com/docs/models
 * - https://platform.claude.com/docs/en/about-claude/models/overview
 * - https://ai.google.dev/gemini-api/docs/models
 * - https://api-docs.deepseek.com/quick_start/pricing
 * - https://platform.moonshot.cn/docs/pricing/chat
 * - https://platform.minimaxi.com/docs/guides/text-generation
 * - https://platform.minimaxi.com/docs/api-reference/text-anthropic-api
 * - https://docs.bigmodel.cn/cn/guide/start/model-overview
 * - https://help.aliyun.com/zh/model-studio/models (Qwen/DashScope)
 * - https://siliconflow.cn/models
 * - https://siliconflow.cn/pricing
 * - https://www.volcengine.com/docs/82379/1330310
 */

import type { ProviderId, ProviderConfig, ModelInfo, ThinkingCapability } from '../types/provider'
function model(
  id: string,
  name: string,
  contextWindow: number,
  outputWindow: number,
  support: 'text' | 'tools' | 'vision',
  thinking?: ThinkingCapability,
): ModelInfo {
  return {
    id,
    name,
    contextWindow,
    outputWindow,
    capabilities: { streaming: true, vision: support === 'vision', tools: support !== 'text', thinking },
  }
}
const optionalBudget = { toggleable: true, budgetAdjustable: true, defaultEnabled: false }
const requiredBudget = { toggleable: false, budgetAdjustable: true, defaultEnabled: true }
const enabledBudget = { toggleable: true, budgetAdjustable: true, defaultEnabled: true }
const optional = { toggleable: true, budgetAdjustable: false, defaultEnabled: false }
const enabled = { toggleable: true, budgetAdjustable: false, defaultEnabled: true }
const required = { toggleable: false, budgetAdjustable: false, defaultEnabled: true }
export const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  openai: {
    id: 'openai',
    name: 'OpenAI',
    type: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
    models: [
      model('gpt-5.2', 'GPT-5.2', 400000, 128000, 'vision', optionalBudget),
      model('gpt-5.1', 'GPT-5.1', 400000, 128000, 'vision', optionalBudget),
      model('gpt-5', 'GPT-5', 400000, 128000, 'vision', requiredBudget),
      model('gpt-5-mini', 'GPT-5-mini', 128000, 4096, 'vision', requiredBudget),
      model('gpt-5-nano', 'GPT-5-nano', 128000, 4096, 'vision', requiredBudget),
      model('gpt-4o', 'GPT-4o', 128000, 4096, 'vision'),
      model('gpt-4o-mini', 'GPT-4o-mini', 128000, 4096, 'vision'),
      model('gpt-4-turbo', 'GPT-4-turbo', 128000, 4096, 'vision'),
      model('o4-mini', 'o4-mini', 200000, 100000, 'tools', requiredBudget),
      model('o3', 'o3', 200000, 100000, 'tools', requiredBudget),
      model('o3-mini', 'o3-mini', 200000, 100000, 'tools', requiredBudget),
      model('o1', 'o1', 200000, 100000, 'text', requiredBudget),
    ],
  },
  anthropic: {
    id: 'anthropic',
    name: 'Claude',
    type: 'anthropic',
    requiresApiKey: true,
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    models: [
      model('claude-opus-4-6', 'Claude Opus 4.6', 200000, 128000, 'vision', optionalBudget),
      model('claude-sonnet-4-6', 'Claude Sonnet 4.6', 200000, 128000, 'vision', optionalBudget),
      model('claude-sonnet-4-5', 'Claude Sonnet 4.5', 200000, 64000, 'vision', optionalBudget),
      model('claude-haiku-4-5', 'Claude Haiku 4.5', 200000, 64000, 'vision', optionalBudget),
    ],
  },
  google: {
    id: 'google',
    name: 'Gemini',
    type: 'google',
    requiresApiKey: true,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: [
      model('gemini-3.1-pro-preview', 'Gemini 3.1 Pro Preview', 1048576, 65536, 'vision', requiredBudget),
      model('gemini-3-pro-preview', 'Gemini 3 Pro Preview', 1048576, 65536, 'vision', requiredBudget),
      model('gemini-3-flash-preview', 'Gemini 3 Flash Preview', 1048576, 65536, 'vision', requiredBudget),
      model('gemini-2.5-flash', 'Gemini 2.5 Flash', 1048576, 65536, 'vision', enabledBudget),
      model('gemini-2.5-flash-lite', 'Gemini 2.5 Flash Lite', 1048576, 65536, 'vision', optionalBudget),
      model('gemini-2.5-pro', 'Gemini 2.5 Pro', 1048576, 65536, 'vision', requiredBudget),
    ],
  },
  glm: {
    id: 'glm',
    name: 'GLM',
    type: 'openai',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    requiresApiKey: true,
    models: [
      model('glm-5', 'GLM-5', 200000, 128000, 'tools'),
      model('glm-4.7', 'GLM-4.7', 200000, 128000, 'tools'),
      model('glm-4.7-flashx', 'GLM-4.7-FlashX', 200000, 128000, 'tools'),
      model('glm-4.7-flash', 'GLM-4.7-Flash', 200000, 128000, 'tools'),
      model('glm-4.6', 'GLM-4.6', 200000, 128000, 'tools'),
      model('glm-4.6v', 'GLM-4.6V', 128000, 32000, 'vision'),
      model('glm-4.6v-flash', 'GLM-4.6V-Flash', 128000, 32000, 'vision'),
      model('glm-4.5-air', 'GLM-4.5-Air', 128000, 96000, 'tools'),
      model('glm-4.5-airx', 'GLM-4.5-AirX', 128000, 96000, 'tools'),
      model('glm-4.5-flash', 'GLM-4.5-Flash', 128000, 96000, 'tools'),
      model('glm-4-long', 'GLM-4-Long', 1000000, 4096, 'tools'),
    ],
  },
  qwen: {
    id: 'qwen',
    name: 'Qwen',
    type: 'openai',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    requiresApiKey: true,
    models: [
      model('qwen3.5-flash', 'Qwen3.5 Flash', 1000000, 65536, 'vision'),
      model('qwen3.5-plus', 'Qwen3.5 Plus', 1000000, 65536, 'vision'),
      model('qwen3-max', 'Qwen3 Max', 262144, 65536, 'tools'),
      model('qwen3-vl-plus', 'Qwen3 VL Plus', 262144, 32768, 'vision'),
    ],
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    type: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    requiresApiKey: true,
    models: [
      model('deepseek-chat', 'DeepSeek-Chat', 128000, 4096, 'tools', optional),
      model('deepseek-reasoner', 'DeepSeek-Reasoner', 128000, 32000, 'tools', enabled),
    ],
  },
  kimi: {
    id: 'kimi',
    name: 'Kimi',
    type: 'openai',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    requiresApiKey: true,
    models: [
      model('kimi-k2.5', 'Kimi K2.5', 256000, 8192, 'vision', enabled),
      model('kimi-k2-0905-preview', 'Kimi K2 0905 Preview', 256000, 8192, 'tools'),
      model('kimi-k2-thinking', 'Kimi K2 Thinking', 256000, 8192, 'tools', enabled),
      model('kimi-k2-turbo-preview', 'Kimi K2 Turbo Preview', 256000, 8192, 'tools'),
      model('moonshot-v1-128k', 'Moonshot V1 128K', 128000, 4096, 'tools'),
      model('moonshot-v1-32k', 'Moonshot V1 32K', 32000, 4096, 'tools'),
      model('moonshot-v1-8k', 'Moonshot V1 8K', 8000, 4096, 'tools'),
    ],
  },
  minimax: {
    id: 'minimax',
    name: 'MiniMax',
    type: 'anthropic',
    defaultBaseUrl: 'https://api.minimaxi.com/anthropic/v1',
    requiresApiKey: true,
    models: [
      model('MiniMax-M2', 'MiniMax M2', 204800, 8192, 'tools'),
      model('MiniMax-M2.1', 'MiniMax M2.1', 204800, 8192, 'tools'),
      model('MiniMax-M2.1-highspeed', 'MiniMax M2.1 Highspeed', 204800, 8192, 'tools'),
      model('MiniMax-M2.5', 'MiniMax M2.5', 204800, 8192, 'tools'),
      model('MiniMax-M2.5-highspeed', 'MiniMax M2.5 Highspeed', 204800, 8192, 'tools'),
      model('MiniMax-M2.7', 'MiniMax M2.7', 204800, 8192, 'tools'),
      model('MiniMax-M2.7-highspeed', 'MiniMax M2.7 Highspeed', 204800, 8192, 'tools'),
    ],
  },
  siliconflow: {
    id: 'siliconflow',
    name: '硅基流动',
    type: 'openai',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    requiresApiKey: true,
    models: [
      model('deepseek-ai/DeepSeek-V3.2', 'DeepSeek-V3.2', 128000, 8192, 'tools'),
      model('deepseek-ai/DeepSeek-V3', 'DeepSeek-V3', 128000, 8192, 'tools'),
      model('deepseek-ai/DeepSeek-R1', 'DeepSeek-R1', 128000, 8192, 'tools'),
      model('deepseek-ai/DeepSeek-R1-Distill-Qwen-7B', 'DeepSeek-R1-Distill-Qwen-7B', 128000, 8192, 'tools'),
      model('Qwen/Qwen2.5-72B-Instruct', 'Qwen2.5-72B-Instruct', 128000, 8192, 'tools'),
      model('Qwen/Qwen2.5-Coder-7B-Instruct', 'Qwen2.5-Coder-7B-Instruct', 128000, 8192, 'tools'),
      model('Qwen/Qwen2.5-7B-Instruct', 'Qwen2.5-7B-Instruct', 128000, 8192, 'tools'),
      model('Qwen/Qwen3-VL-32B-Instruct', 'Qwen3-VL-32B-Instruct', 256000, 32768, 'vision'),
      model('MiniMaxAI/MiniMax-M2', 'MiniMax-M2', 204800, 131072, 'tools'),
      model('Pro/moonshotai/Kimi-K2.5', 'Kimi-K2.5', 256000, 96000, 'tools'),
      model('THUDM/GLM-Z1-Rumination-32B-0414', 'GLM-Z1-Rumination-32B', 32000, 16384, 'tools'),
      model('THUDM/GLM-4.1V-9B-Thinking', 'GLM-4.1V-9B-Thinking', 64000, 8192, 'vision'),
    ],
  },
  doubao: {
    id: 'doubao',
    name: '豆包',
    type: 'openai',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    requiresApiKey: true,
    models: [
      model('doubao-seed-2-0-pro-260215', 'Doubao Seed 2.0 Pro', 128000, 32768, 'vision'),
      model('doubao-seed-2-0-lite-260215', 'Doubao Seed 2.0 Lite', 128000, 32768, 'vision'),
      model('doubao-seed-2-0-mini-260215', 'Doubao Seed 2.0 Mini', 128000, 32768, 'vision'),
      model('doubao-seed-1-8-251228', 'Doubao Seed 1.8', 128000, 32768, 'vision'),
    ],
  },
  grok: {
    id: 'grok',
    name: 'Grok',
    type: 'openai',
    defaultBaseUrl: 'https://api.x.ai/v1',
    requiresApiKey: true,
    models: [
      model('grok-4.20-beta-0309-reasoning', 'Grok 4.20 Reasoning', 2000000, 131072, 'vision', required),
      model('grok-4.20-beta-0309-non-reasoning', 'Grok 4.20', 2000000, 131072, 'vision'),
      model('grok-code-fast-1', 'Grok Code Fast', 256000, 32768, 'tools'),
      model('grok-4-fast-reasoning', 'Grok 4 Fast Reasoning', 2000000, 131072, 'vision', required),
      model('grok-4-fast-non-reasoning', 'Grok 4 Fast', 2000000, 131072, 'vision'),
      model('grok-4-1-fast-reasoning', 'Grok 4.1 Fast Reasoning', 2000000, 131072, 'vision', required),
      model('grok-4-1-fast-non-reasoning', 'Grok 4.1 Fast', 2000000, 131072, 'vision'),
      model('grok-4-0709', 'Grok 4', 256000, 32768, 'vision'),
      model('grok-3', 'Grok 3', 131072, 32768, 'tools'),
      model('grok-3-mini', 'Grok 3 Mini', 131072, 32768, 'tools'),
    ],
  },
}
