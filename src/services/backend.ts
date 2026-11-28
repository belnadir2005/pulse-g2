import type { ActionIntent, AiProvider, PriorityLevel, TargetLang, TelegramCommandEvent } from '../types'

export interface BackendHealthResponse {
  ok: boolean
  service: string
  version: string
  serverTime: string
  capabilities: {
    telegramConfigured: boolean
    telegramSource: 'env' | 'runtime' | 'none'
    aiProvider: AiProvider
    aiConfigured: boolean
    aiSource: 'env' | 'runtime' | 'none'
    sttEngine: string
  }
}

export interface BackendConfigResponse {
  ok: boolean
  hasTelegramToken: boolean
  telegramTokenMask: string
  telegramSource: 'env' | 'runtime' | 'none'
  defaultChatId: string
  lastVerifiedBot: { id: number; username: string; firstName: string } | null
  aiProvider: AiProvider
  hasAiKey: boolean
  aiKeyMask: string
  aiSource: 'env' | 'runtime' | 'none'
  aiModel: string
  sttEngine: string
  vipHandles: string[]
}

export interface BackendTelegramUpdateItem {
  updateId: number
  chatId: number
  sender: string
  handle: string
  text: string
  timestamp: number
}

export interface BackendTriageResult {
  summary12w: string
  priority: PriorityLevel
  isVip?: boolean
  translatedText: string
  smartReplies: [string, string, string]
  sourceLang: string
  actionIntent?: ActionIntent | null
}

export interface BackendSttResult {
  ok: boolean
  engine: string
  warning?: string
  transcript: string
  detectedLang: string
  replyLang?: string
  cleanReply: string
  translatedText: string
  cueTitle: string
  cueLine1: string
  cueLine2: string
}

/**
 * Resolves the API root automatically:
 * - On `http://localhost:5173` / Vite dev server -> relative `""` (proxied cleanly by Vite -> :8787, zero CORS)
 * - In packaged `.ehpk` (`file://` or custom scheme) -> `customBaseUrl` or `http://127.0.0.1:8787`
 */
export function isStaticDemoHost(customBaseUrl = ''): boolean {
  if (customBaseUrl.trim()) return false
  if (typeof window === 'undefined') return false
  const host = (window.location?.hostname || '').toLowerCase()
  return host.endsWith('.github.io')
}

export function resolveApiBaseUrl(customBaseUrl = ''): string {
  const cleaned = customBaseUrl.trim().replace(/\/+$/, '')
  if (cleaned) return cleaned
  if (typeof window !== 'undefined') {
    const proto = window.location?.protocol || ''
    if (proto === 'http:' || proto === 'https:') {
      return ''
    }
  }
  return 'http://127.0.0.1:8787'
}

let activeRelaySecret = ''

export function setActiveRelaySecret(secret: string) {
  activeRelaySecret = secret.trim()
}

async function fetchJson<T>(
  path: string,
  options: RequestInit = {},
  baseUrl = '',
  timeoutMs = 10000,
): Promise<T> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const url = `${resolveApiBaseUrl(baseUrl)}${path}`
    const authHeaders: Record<string, string> = activeRelaySecret
      ? { 'X-PulseG2-Secret': activeRelaySecret }
      : {}
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok && !json.error) {
      throw new Error(`Backend HTTP ${res.status}`)
    }
    return json as T
  } finally {
    globalThis.clearTimeout(timer)
  }
}

export function fetchBackendHealth(baseUrl = ''): Promise<BackendHealthResponse> {
  return fetchJson<BackendHealthResponse>('/api/health', { method: 'GET' }, baseUrl, 3500)
}

export function fetchBackendConfig(baseUrl = ''): Promise<BackendConfigResponse> {
  return fetchJson<BackendConfigResponse>('/api/config', { method: 'GET' }, baseUrl, 3500)
}

export function saveBackendConfig(
  payload: {
    telegramBotToken?: string
    clearTelegramToken?: boolean
    defaultChatId?: string
    aiProvider?: AiProvider
    aiApiKey?: string
    clearAiKey?: boolean
    aiModel?: string
    vipHandles?: string[]
  },
  baseUrl = '',
): Promise<BackendConfigResponse> {
  return fetchJson<BackendConfigResponse>(
    '/api/config',
    { method: 'POST', body: JSON.stringify(payload) },
    baseUrl,
    5000,
  )
}

export function testTelegramViaBackend(
  token?: string,
  saveIfValid = false,
  baseUrl = '',
): Promise<{ ok: boolean; bot?: { id: number; username: string; firstName: string; latencyMs?: number }; error?: string }> {
  return fetchJson(
    '/api/telegram/test',
    { method: 'POST', body: JSON.stringify({ token: token?.trim() || '', saveIfValid }) },
    baseUrl,
    8000,
  )
}

export function pollTelegramViaBackend(
  offset: number,
  baseUrl = '',
): Promise<{
  ok: boolean
  demoMode?: boolean
  nextOffset: number
  items: BackendTelegramUpdateItem[]
  commands: TelegramCommandEvent[]
  error?: string
}> {
  return fetchJson(
    '/api/telegram/updates',
    { method: 'POST', body: JSON.stringify({ offset }) },
    baseUrl,
    8000,
  )
}

export function sendTelegramViaBackend(
  chatId: number | string,
  text: string,
  baseUrl = '',
): Promise<{ ok: boolean; messageId?: number; error?: string }> {
  return fetchJson(
    '/api/telegram/send',
    { method: 'POST', body: JSON.stringify({ chatId, text }) },
    baseUrl,
    8000,
  )
}

export function testAiViaBackend(
  payload: { aiProvider?: AiProvider; aiApiKey?: string; aiModel?: string },
  baseUrl = '',
): Promise<{ ok: boolean; provider?: string; model?: string; latencyMs?: number; detail?: string; error?: string }> {
  return fetchJson(
    '/api/ai/test',
    { method: 'POST', body: JSON.stringify(payload) },
    baseUrl,
    12000,
  )
}

export function triageViaBackend(
  payload: {
    rawText: string
    targetLang: TargetLang
    quickReplies: [string, string, string]
    handle?: string
    vipHandles?: string[]
    aiProvider?: AiProvider
    aiModel?: string
  },
  baseUrl = '',
): Promise<{ ok: boolean; engine: string; warning?: string; result: BackendTriageResult; error?: string }> {
  return fetchJson(
    '/api/ai/triage',
    { method: 'POST', body: JSON.stringify(payload) },
    baseUrl,
    12000,
  )
}

export function transcribeVoiceViaBackend(
  payload: {
    audioBase64?: string
    mimeType?: string
    browserTranscript?: string
    targetLang: TargetLang
    replyTargetLang?: string
    workflow: 'reply' | 'translate' | 'cue'
    contextMessage?: string
    activeSender?: string
  },
  baseUrl = '',
): Promise<BackendSttResult> {
  return fetchJson(
    '/api/stt',
    { method: 'POST', body: JSON.stringify(payload) },
    baseUrl,
    18000,
  )
}
