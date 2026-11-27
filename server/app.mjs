import { extractEnvDefaults, maskSecret } from './env.mjs'
import { runServerAiTriage, testAiConnection } from './ai.mjs'
import { telegramGetMe, telegramGetUpdates, telegramSendMessage } from './telegram.mjs'
import { runServerStt } from './stt.mjs'

const MAX_BODY_BYTES = 12 * 1024 * 1024 // 12 MB cap for WAV audio payloads

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-PulseG2-Secret')
  res.setHeader('Cache-Control', 'no-store')
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res)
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
    defaultChatId: envDefaults.defaultChatId,
    aiProvider: envDefaults.aiProvider,
    aiApiKey: envDefaults.aiApiKey,
    aiSource: envDefaults.aiApiKey ? 'env' : 'none',
    aiModel: envDefaults.aiModel,
    openaiApiKey: envDefaults.openaiApiKey,
    relaySecret: envDefaults.relaySecret,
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
    setCorsHeaders(res)
    const method = (req.method || 'GET').toUpperCase()
    if (method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }

    const urlObj = new URL(req.url || '/', 'http://127.0.0.1')
    const pathname = urlObj.pathname

    try {
      // 1. Health & live capabilities
      if (method === 'GET' && pathname === '/api/health') {
        const cfg = getPublicConfig()
        return sendJson(res, 200, {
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

      // 2. Read safe config metadata (never returns raw secret keys)
      if (method === 'GET' && pathname === '/api/config') {
        return sendJson(res, 200, getPublicConfig())
      }

      // Enforce shared relay pairing secret on mutating/external-API routes when PULSEG2_RELAY_SECRET is configured
      if (method === 'POST' && !isAuthorizedRelayRequest(req)) {
        return sendJson(res, 401, {
          ok: false,
          error: 'Unauthorized: missing or invalid X-PulseG2-Secret header for protected relay.',
        })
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

        if (typeof body.defaultChatId === 'string') {
          state.defaultChatId = body.defaultChatId.trim()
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

        return sendJson(res, 200, getPublicConfig())
      }

      // 4. Test Telegram Bot Token via getMe
      if (method === 'POST' && pathname === '/api/telegram/test') {
        const body = await readJsonBody(req)
        const token = (typeof body.token === 'string' && body.token.trim()) || state.telegramBotToken
        if (!token) {
          return sendJson(res, 400, {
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
          return sendJson(res, 200, { ok: true, bot })
        } catch (err) {
          return sendJson(res, 502, {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }

      // 5. Poll Telegram updates (messages + remote bot commands)
      if ((method === 'GET' || method === 'POST') && pathname === '/api/telegram/updates') {
        const body = method === 'POST' ? await readJsonBody(req) : {}
        const offset = Number(body.offset ?? urlObj.searchParams.get('offset') ?? 0) || 0
        if (!state.telegramBotToken) {
          return sendJson(res, 200, {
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
          const firstChat = result.items[0]?.chatId || result.commands[0]?.chatId
          if (firstChat && !state.defaultChatId) {
            state.defaultChatId = String(firstChat)
          }
          return sendJson(res, 200, { ok: true, ...result })
        } catch (err) {
          return sendJson(res, 502, {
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
        const chatId = body.chatId || state.defaultChatId
        const text = String(body.text || '').trim()
        if (!state.telegramBotToken) {
          return sendJson(res, 400, { ok: false, error: 'Telegram Bot Token is not configured on backend.' })
        }
        try {
          const result = await telegramSendMessage(state.telegramBotToken, chatId, text)
          return sendJson(res, 200, result)
        } catch (err) {
          return sendJson(res, 502, {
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
        return sendJson(res, testRes.ok ? 200 : 400, testRes)
      }

      // 8. AI Triage + Translation + Action-Intent Extraction
      if (method === 'POST' && pathname === '/api/ai/triage') {
        const body = await readJsonBody(req)
        const rawText = String(body.rawText || '').trim()
        if (!rawText) {
          return sendJson(res, 400, { ok: false, error: 'rawText is required.' })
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
        return sendJson(res, 200, { ok: true, ...out })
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
        return sendJson(res, 200, out)
      }

      return sendJson(res, 404, { ok: false, error: `Unknown endpoint: ${method} ${pathname}` })
    } catch (err) {
      return sendJson(res, 500, {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return { handler, state, getPublicConfig }
}
