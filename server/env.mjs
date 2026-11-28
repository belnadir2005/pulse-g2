import fs from 'node:fs'
import path from 'node:path'

/**
 * Parses a standard .env file (supporting comments, optional `export`, single/double quotes).
 * @param {string} content
 * @returns {Record<string, string>}
 */
export function parseEnvContent(content) {
  /** @type {Record<string, string>} */
  const out = {}
  const lines = content.split(/\r?\n/)
  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed
    const eqIdx = normalized.indexOf('=')
    if (eqIdx <= 0) continue
    const key = normalized.slice(0, eqIdx).trim()
    let val = normalized.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1)
    } else {
      const hashIdx = val.indexOf(' #')
      if (hashIdx !== -1) val = val.slice(0, hashIdx).trim()
    }
    if (key) out[key] = val
  }
  return out
}

/**
 * Loads `.env` and `.env.local` from `rootDir` (with `.env.local` taking precedence over `.env`,
 * and existing `process.env` taking highest precedence).
 * @param {string} [rootDir]
 * @returns {Record<string, string>}
 */
export function loadProjectEnv(rootDir = process.cwd()) {
  /** @type {Record<string, string>} */
  const loaded = {}
  const files = ['.env', '.env.local']

  for (const filename of files) {
    const fullPath = path.join(rootDir, filename)
    if (!fs.existsSync(fullPath)) continue
    try {
      const parsed = parseEnvContent(fs.readFileSync(fullPath, 'utf8'))
      Object.assign(loaded, parsed)
    } catch {
      // Ignore unreadable env file
    }
  }

  for (const [k, v] of Object.entries(loaded)) {
    if (process.env[k] === undefined || process.env[k] === '') {
      process.env[k] = v
    }
  }

  return loaded
}

/**
 * Masks an API key/token for safe display in Companion UI (never exposes full secret).
 * @param {string} value
 * @returns {string}
 */
export function maskSecret(value) {
  const clean = String(value || '').trim()
  if (!clean) return ''
  if (clean.length <= 8) return '****'
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`
}

/**
 * Extracts initial PulseG2 secrets/settings from an env record (supporting standard & VITE_ aliases).
 * @param {Record<string, string | undefined>} env
 */
export function extractEnvDefaults(env) {
  const telegramBotToken = String(env.TELEGRAM_BOT_TOKEN || env.VITE_TELEGRAM_BOT_TOKEN || '').trim()
  const geminiApiKey = String(env.GEMINI_API_KEY || env.VITE_GEMINI_API_KEY || '').trim()
  const openrouterApiKey = String(env.OPENROUTER_API_KEY || env.VITE_OPENROUTER_API_KEY || '').trim()
  const openaiApiKey = String(env.OPENAI_API_KEY || env.STT_API_KEY || '').trim()
  const ownerChatId = String(
    env.TELEGRAM_OWNER_CHAT_ID || env.TELEGRAM_DEFAULT_CHAT_ID || env.DEFAULT_CHAT_ID || '',
  ).trim()
  const defaultChatId = ownerChatId
  const relaySecret = String(env.PULSEG2_RELAY_SECRET || '').trim()
  const allowedOrigins = String(env.PULSEG2_ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)

  const explicitProvider = String(env.AI_PROVIDER || '').trim().toLowerCase()
  let aiProvider = 'heuristic'
  let aiApiKey = ''
  let aiModel = String(env.AI_MODEL || '').trim()

  if (explicitProvider === 'openrouter' && openrouterApiKey) {
    aiProvider = 'openrouter'
    aiApiKey = openrouterApiKey
    aiModel = aiModel || 'openai/gpt-4o-mini'
  } else if (explicitProvider === 'gemini' && geminiApiKey) {
    aiProvider = 'gemini'
    aiApiKey = geminiApiKey
    aiModel = aiModel || 'gemini-3-flash-preview'
  } else if (geminiApiKey) {
    aiProvider = 'gemini'
    aiApiKey = geminiApiKey
    aiModel = aiModel || 'gemini-3-flash-preview'
  } else if (openrouterApiKey) {
    aiProvider = 'openrouter'
    aiApiKey = openrouterApiKey
    aiModel = aiModel || 'openai/gpt-4o-mini'
  } else {
    aiModel = aiModel || 'gemini-3-flash-preview'
  }

  const vipHandles = String(env.VIP_HANDLES || '@elena_cto')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(h => (h.startsWith('@') ? h.toLowerCase() : `@${h.toLowerCase()}`))

  return {
    telegramBotToken,
    ownerChatId,
    defaultChatId,
    aiProvider,
    aiApiKey,
    geminiApiKey,
    openrouterApiKey,
    openaiApiKey,
    relaySecret,
    allowedOrigins,
    aiModel,
    vipHandles,
  }
}
