import { extractEnvDefaults, maskSecret } from './env.mjs'
import { runServerAiTriage, testAiConnection } from './ai.mjs'
import { telegramGetMe, telegramGetUpdates, telegramSendMessage } from './telegram.mjs'
import { runServerStt } from './stt.mjs'

const MAX_BODY_BYTES = 12 * 1024 * 1024 // 12 MB cap for WAV audio payloads

function isLoopbackHostHeader(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase()
  if (!raw) return false
  // Handle IPv6 [::1]:8787 or IPv4/hostname localhost:8787 / 127.0.0.1:8787
  if (raw.startsWith('[::1]')) {
    const rest = raw.slice(5)
    return rest === '' || /^:\d+$/.test(rest)
  }
  const hostOnly = raw.split(':')[0]
  return hostOnly === 'localhost' || hostOnly === '127.0.0.1'
}

function isAllowedOrigin(originHeader, extraAllowedOrigins = []) {
  const origin = String(originHeader || '').trim()
  if (!origin) return true
  if (extraAllowedOrigins.includes(origin)) return true
  try {
    const u = new URL(origin)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
  } catch {
    return false
  }
}

function setCorsHeaders(req, res, extraAllowedOrigins = []) {
  const origin = String(req?.headers?.origin || '').trim()
  if (origin && isAllowedOrigin(origin, extraAllowedOrigins)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-PulseG2-Secret')
  res.setHeader('Cache-Control', 'no-store')
}

function sendJson(req, res, statusCode, payload, extraAllowedOrigins = []) {
  setCorsHeaders(req, res, extraAllowedOrigins)
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', chunk => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request payload exceeds 12MB limit'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

/**
 * Creates a testable HTTP handler for all PulseG2 `/api/*` backend routes.
 * Secrets stay strictly on the server (loaded from `.env` / `.env.local` or live Setup overrides).
 * @param {Record<string, string | undefined>} [envSource]
 */
export function createPulseG2Handler(envSource = process.env) {
  const envDefaults = extractEnvDefaults(envSource)

  const state = {
    telegramBotToken: envDefaults.telegramBotToken,
    telegramSource: envDefaults.telegramBotToken ? 'env' : 'none',
    ownerChatId: envDefaults.ownerChatId,
    defaultChatId: envDefaults.defaultChatId,
    aiProvider: envDefaults.aiProvider,
    aiApiKey: envDefaults.aiApiKey,
    aiSource: envDefaults.aiApiKey ? 'env' : 'none',
    aiModel: envDefaults.aiModel,
    openaiApiKey: envDefaults.openaiApiKey,
    relaySecret: envDefaults.relaySecret,
    allowedOrigins: [...envDefaults.allowedOrigins],
    vipHandles: [...envDefaults.vipHandles],
    lastVerifiedBot: null,
  }

  function isAuthorizedRelayRequest(req) {
    if (!state.relaySecret) return true
    const headerSecret = String(req.headers?.['x-pulseg2-secret'] || '').trim()
    const authHeader = String(req.headers?.authorization || '').trim()
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
    return headerSecret === state.relaySecret || bearer === state.relaySecret
  }

  function getPublicConfig() {
    const hasTg = Boolean(state.telegramBotToken)
    const hasAi = Boolean(state.aiApiKey) && state.aiProvider !== 'heuristic'
    const sttEngine = state.aiProvider === 'gemini' && state.aiApiKey
      ? 'gemini-audio-stt'
      : state.aiProvider === 'openrouter' && state.aiApiKey
        ? 'openrouter-audio-stt'
        : state.openaiApiKey
          ? 'whisper-stt'
          : 'web-speech-fallback'

    return {
      ok: true,
      hasTelegramToken: hasTg,
      telegramTokenMask: maskSecret(state.telegramBotToken),
      telegramSource: state.telegramSource,
      defaultChatId: state.defaultChatId,
      lastVerifiedBot: state.lastVerifiedBot,
      aiProvider: state.aiProvider,
      hasAiKey: hasAi,
      aiKeyMask: maskSecret(state.aiApiKey),
      aiSource: state.aiSource,
      aiModel: state.aiModel,
      relayAuthEnabled: Boolean(state.relaySecret),
      sttEngine,
      vipHandles: [...state.vipHandles],
    }
  }

  /**
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  async function handler(req, res) {
    const respond = (statusCode, payload) => sendJson(req, res, statusCode, payload, state.allowedOrigins)
    setCorsHeaders(req, res, state.allowedOrigins)
    const method = (req.method || 'GET').toUpperCase()
    if (method === 'OPTIONS') {
      const origin = String(req.headers?.origin || '').trim()
      if (origin && !isAllowedOrigin(origin, state.allowedOrigins)) {
        res.statusCode = 403
        res.end()
        return
      }
      res.statusCode = 204
      res.end()
      return
    }

    const urlObj = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = urlObj.pathname

    try {
      // 1. Health & live capabilities (liveness probe — never returns message contents or secrets)
      if (method === 'GET' && pathname === '/api/health') {
        const cfg = getPublicConfig()
        return respond(200, {
          ok: true,
          service: 'pulseg2-backend',
          version: '2.0.0',
          serverTime: new Date().toISOString(),
          capabilities: {
            telegramConfigured: cfg.hasTelegramToken,
            telegramSource: cfg.telegramSource,
            aiProvider: cfg.aiProvider,
            aiConfigured: cfg.hasAiKey,
            aiSource: cfg.aiSource,
            sttEngine: cfg.sttEngine,
          },
        })
      }

      // Security Layer A: When PULSEG2_RELAY_SECRET is configured, require it on ALL sensitive GET + POST routes
      if (state.relaySecret) {
        if (!isAuthorizedRelayRequest(req)) {
          return respond(401, {
            ok: false,
            error: 'Unauthorized: missing or invalid X-PulseG2-Secret header for protected relay.',
          })
        }
      } else {
        // Security Layer B (Default-Deny when secret unset): only allow loopback Host + absent/allowlisted Origin
        const hostHeader = String(req.headers?.host || '')
        const originHeader = String(req.headers?.origin || '').trim()
        if (!isLoopbackHostHeader(hostHeader) || (originHeader && !isAllowedOrigin(originHeader, state.allowedOrigins))) {
          return respond(403, {
            ok: false,
            error: 'Forbidden: set PULSEG2_RELAY_SECRET for remote access; local relay rejects non-loopback hosts and foreign origins.',
          })
        }
      }

      // 2. Read safe config metadata (never returns raw secret keys)
      if (method === 'GET' && pathname === '/api/config') {
        return respond(200, getPublicConfig())
      }

      // 3. Update runtime backend config from Setup UI
      if (method === 'POST' && pathname === '/api/config') {
        const body = await readJsonBody(req)
        if (body.clearTelegramToken) {
          state.telegramBotToken = ''
          state.telegramSource = 'none'
          state.lastVerifiedBot = null
        } else if (typeof body.telegramBotToken === 'string' && body.telegramBotToken.trim()) {
          state.telegramBotToken = body.telegramBotToken.trim()
          state.telegramSource = 'runtime'
          state.lastVerifiedBot = null
        }

        if (typeof body.ownerChatId === 'string') {
          state.ownerChatId = body.ownerChatId.trim()
          state.defaultChatId = state.ownerChatId
        } else if (typeof body.defaultChatId === 'string') {
          state.defaultChatId = body.defaultChatId.trim()
          state.ownerChatId = state.defaultChatId
        }

        if (typeof body.aiProvider === 'string' && ['heuristic', 'gemini', 'openrouter'].includes(body.aiProvider)) {
          state.aiProvider = body.aiProvider
          // If switching provider and no runtime key supplied, check .env for that provider
          if (!body.aiApiKey && state.aiSource !== 'runtime') {
            if (body.aiProvider === 'gemini' && envDefaults.geminiApiKey) {
              state.aiApiKey = envDefaults.geminiApiKey
              state.aiSource = 'env'
            } else if (body.aiProvider === 'openrouter' && envDefaults.openrouterApiKey) {
              state.aiApiKey = envDefaults.openrouterApiKey
              state.aiSource = 'env'
            }
          }
        }

        if (body.clearAiKey) {
          state.aiApiKey = ''
          state.aiSource = 'none'
        } else if (typeof body.aiApiKey === 'string' && body.aiApiKey.trim()) {
          state.aiApiKey = body.aiApiKey.trim()
          state.aiSource = 'runtime'
        }

        if (typeof body.aiModel === 'string' && body.aiModel.trim()) {
          state.aiModel = body.aiModel.trim()
        }

        if (Array.isArray(body.vipHandles)) {
          state.vipHandles = body.vipHandles
            .map(h => String(h || '').trim().toLowerCase())
            .filter(Boolean)
            .map(h => (h.startsWith('@') ? h : `@${h}`))
        }

        return respond(200, getPublicConfig())
      }

      // 4. Test Telegram Bot Token via getMe
      if (method === 'POST' && pathname === '/api/telegram/test') {
        const body = await readJsonBody(req)
        const token = (typeof body.token === 'string' && body.token.trim()) || state.telegramBotToken
        if (!token) {
          return respond(400, {
            ok: false,
            error: 'No Telegram Bot Token provided. Paste one in Setup or set TELEGRAM_BOT_TOKEN in .env.',
          })
        }
        try {
          const bot = await telegramGetMe(token)
          if (token === state.telegramBotToken || body.saveIfValid) {
            state.telegramBotToken = token
            if (body.saveIfValid && body.token) state.telegramSource = 'runtime'
            state.lastVerifiedBot = bot
          }
          return respond(200, { ok: true, bot })
        } catch (err) {
          return respond(502, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }

      // 5. Poll Telegram updates (messages + owner-locked remote bot commands)
      if ((method === 'GET' || method === 'POST') && pathname === '/api/telegram/updates') {
        const body = method === 'POST' ? await readJsonBody(req) : {}
        const offset = Number(body.offset ?? urlObj.searchParams.get('offset') ?? 0) || 0
        if (!state.telegramBotToken) {
          return respond(200, {
            ok: false,
            demoMode: true,
            nextOffset: offset,
            items: [],
            commands: [],
            error: 'Telegram token not configured (Demo Mode active).',
          })
        }
        try {
          const result = await telegramGetUpdates(state.telegramBotToken, offset)
          // Fail-closed owner enrollment: NEVER auto-promote the first arbitrary sender to owner.
          const configuredOwner = String(state.ownerChatId || state.defaultChatId || '').trim()
          let authorizedCommands = []
          let blockedCommandsCount = 0
          let ownerLockWarning = ''

          if (!configuredOwner) {
            blockedCommandsCount = result.commands.length
            if (result.commands.length > 0) {
              ownerLockWarning = 'Remote commands disabled (fail-closed): set TELEGRAM_OWNER_CHAT_ID in .env to authorize owner commands.'
            }
          } else {
            for (const cmd of result.commands) {
              if (String(cmd.chatId) === configuredOwner) {
                authorizedCommands.push(cmd)
              } else {
                blockedCommandsCount++
              }
            }
          }

          return respond(200, {
            ok: true,
            nextOffset: result.nextOffset,
            items: result.items,
            commands: authorizedCommands,
            blockedCommandsCount,
            ...(ownerLockWarning ? { ownerLockWarning } : {}),
          })
        } catch (err) {
          return respond(502, {
            ok: false,
            nextOffset: offset,
            items: [],
            commands: [],
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }

      // 6. Send Telegram message
      if (method === 'POST' && pathname === '/api/telegram/send') {
        const body = await readJsonBody(req)
        const chatId = body.chatId || state.ownerChatId || state.defaultChatId
        const text = String(body.text || '').trim()
        if (!state.telegramBotToken) {
          return respond(400, { ok: false, error: 'Telegram Bot Token is not configured on backend.' })
        }
        try {
          const result = await telegramSendMessage(state.telegramBotToken, chatId, text)
          return respond(200, result)
        } catch (err) {
          return respond(502, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }

      // 7. Test AI API key
      if (method === 'POST' && pathname === '/api/ai/test') {
        const body = await readJsonBody(req)
        const aiProvider = body.aiProvider || state.aiProvider
        const aiApiKey = (typeof body.aiApiKey === 'string' && body.aiApiKey.trim()) || state.aiApiKey
        const aiModel = (typeof body.aiModel === 'string' && body.aiModel.trim()) || state.aiModel
        const testRes = await testAiConnection({ aiProvider, aiApiKey, aiModel })
        return respond(testRes.ok ? 200 : 400, testRes)
      }

      // 8. AI Triage + Translation + Action-Intent Extraction
      if (method === 'POST' && pathname === '/api/ai/triage') {
        const body = await readJsonBody(req)
        const rawText = String(body.rawText || '').trim()
        if (!rawText) {
          return respond(400, { ok: false, error: 'rawText is required.' })
        }
        const vipHandles = Array.isArray(body.vipHandles) ? body.vipHandles : state.vipHandles
        const out = await runServerAiTriage({
          rawText,
          targetLang: body.targetLang || 'EN',
          quickReplies: body.quickReplies,
          handle: body.handle || '@contact',
          vipHandles,
          aiProvider: body.aiProvider || state.aiProvider,
          aiApiKey: state.aiApiKey,
          aiModel: body.aiModel || state.aiModel,
        })
        return respond(200, { ok: true, ...out })
      }

      // 9. Speech-to-Text + Voice Action pipeline (16 kHz PCM WAV -> Gemini / OpenRouter / Whisper / Fallback)
      if (method === 'POST' && pathname === '/api/stt') {
        const body = await readJsonBody(req)
        const out = await runServerStt({
          audioBase64: body.audioBase64 || '',
          mimeType: body.mimeType || 'audio/wav',
          browserTranscript: body.browserTranscript || '',
          targetLang: body.targetLang || 'EN',
          replyTargetLang: body.replyTargetLang || '',
          workflow: body.workflow || 'reply',
          contextMessage: body.contextMessage || '',
          activeSender: body.activeSender || '',
          aiProvider: state.aiProvider,
          aiApiKey: state.aiApiKey,
          aiModel: state.aiModel,
          openaiApiKey: state.openaiApiKey,
        })
        return respond(200, out)
      }

      return respond(404, { ok: false, error: `Unknown endpoint: ${method} ${pathname}` })
    } catch (err) {
      return respond(500, {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return { handler, state, getPublicConfig }
}
