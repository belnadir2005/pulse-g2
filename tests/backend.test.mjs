// @vitest-environment node
import http from 'node:http'
import { describe, expect, it, afterEach, vi } from 'vitest'
import { extractEnvDefaults, maskSecret, parseEnvContent } from '../server/env.mjs'
import { parseTelegramCommand } from '../server/telegram.mjs'
import { createPulseG2Handler } from '../server/app.mjs'
import { encodePcm16ToWav, synthesizeDemoPcm16, uint8ToBase64 } from '../src/audio/pcmWav'

async function startTestServer(env = {}) {
  const { handler } = createPulseG2Handler(env)
  const server = http.createServer((req, res) => {
    void handler(req, res)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise(resolve => server.close(() => resolve())),
  }
}

describe('PulseG2 Backend Server (/api/*) & .env Security', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('parses .env files cleanly and masks secrets without exposing raw keys', () => {
    const parsed = parseEnvContent(`
      # Comment line
      TELEGRAM_BOT_TOKEN="999888777:AAExampleSecretToken"
      GEMINI_API_KEY=TEST_GEMINI_KEY_123456789
      VIP_HANDLES=@elena_cto, @boss
    `)
    const defaults = extractEnvDefaults(parsed)
    expect(defaults.telegramBotToken).toBe('999888777:AAExampleSecretToken')
    expect(defaults.aiProvider).toBe('gemini')
    expect(defaults.aiApiKey).toBe('TEST_GEMINI_KEY_123456789')
    expect(defaults.vipHandles).toEqual(['@elena_cto', '@boss'])
    expect(maskSecret(defaults.telegramBotToken)).toBe('9998...oken')
  })

  it('parses bidirectional Telegram bot commands (/brief, /shield, /cue, /vip)', () => {
    expect(parseTelegramCommand('/brief')).toMatchObject({ command: 'brief' })
    expect(parseTelegramCommand('/shield on')).toMatchObject({ command: 'shield', state: 'on' })
    expect(parseTelegramCommand('/shield off')).toMatchObject({ command: 'shield', state: 'off' })
    expect(parseTelegramCommand('/cue Book flight at 18:00')).toMatchObject({
      command: 'cue',
      text: 'Book flight at 18:00',
    })
    expect(parseTelegramCommand('/vip @elena_cto')).toMatchObject({ command: 'vip', arg: '@elena_cto' })
    expect(parseTelegramCommand('Hello world')).toBeNull()
  })

  it('serves /api/health, /api/config (masked), /api/ai/triage, and /api/stt without leaking secrets', async () => {
    const srv = await startTestServer({
      TELEGRAM_BOT_TOKEN: '123456:AASuperSecretTokenValue',
      GEMINI_API_KEY: '',
    })

    try {
      const healthRes = await originalFetch(`${srv.baseUrl}/api/health`)
      const health = await healthRes.json()
      expect(health.ok).toBe(true)
      expect(health.capabilities.telegramConfigured).toBe(true)
      expect(health.capabilities.telegramSource).toBe('env')

      const cfgRes = await originalFetch(`${srv.baseUrl}/api/config`)
      const cfgText = await cfgRes.text()
      const cfg = JSON.parse(cfgText)
      expect(cfg.hasTelegramToken).toBe(true)
      // Raw secret MUST NEVER appear in GET /api/config response!
      expect(cfgText).not.toContain('AASuperSecretTokenValue')

      // Action-Intent extraction via /api/ai/triage
      const triageRes = await originalFetch(`${srv.baseUrl}/api/ai/triage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: 'Move 4pm call to 5:30? Need rollback before demo.',
          targetLang: 'FR',
          handle: '@elena_cto',
        }),
      })
      const triage = await triageRes.json()
      expect(triage.ok).toBe(true)
      expect(triage.result.priority).toBe('URGENT')
      expect(triage.result.actionIntent?.chipLabel).toContain('17:30')

      // 16 kHz PCM WAV -> /api/stt voice pipeline (with sender-language auto-match!)
      const wav = encodePcm16ToWav(synthesizeDemoPcm16(200))
      const sttRes = await originalFetch(`${srv.baseUrl}/api/stt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: uint8ToBase64(wav),
          mimeType: 'audio/wav',
          browserTranscript: 'On my way, confirmed for 5:30!',
          targetLang: 'AR',
          replyTargetLang: 'FR',
          workflow: 'reply',
          activeSender: '@marc_design',
        }),
      })
      const stt = await sttRes.json()
      expect(stt.ok).toBe(true)
      expect(stt.transcript).toContain('5:30')
      expect(stt.replyLang).toBe('FR')
      expect(stt.cleanReply.toLowerCase()).toContain('confirme')
      expect(stt.translatedText.toLowerCase()).toContain('tariq')
    } finally {
      await srv.close()
    }
  })

  it('proxies /api/telegram/test, /api/telegram/updates (messages + commands), and /api/telegram/send cleanly', async () => {
    const srv = await startTestServer({
      TELEGRAM_BOT_TOKEN: '555:MockBotToken',
      TELEGRAM_OWNER_CHAT_ID: '4242',
    })

    globalThis.fetch = async (input, init) => {
      const url = String(input)
      if (url.startsWith('https://api.telegram.org/bot555:MockBotToken/getMe')) {
        return new Response(JSON.stringify({
          ok: true,
          result: { id: 555, username: 'pulseg2_demo_bot', first_name: 'PulseG2' },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.startsWith('https://api.telegram.org/bot555:MockBotToken/getUpdates')) {
        return new Response(JSON.stringify({
          ok: true,
          result: [
            {
              update_id: 101,
              message: {
                chat: { id: 4242 },
                from: { first_name: 'Nadir', username: 'nadir' },
                text: '/cue Review pitch deck before 18:00',
                date: 1732500000,
              },
            },
            {
              update_id: 102,
              message: {
                chat: { id: 4242 },
                from: { first_name: 'Elena', username: 'elena_cto' },
                text: 'Move 4pm call to 5:30?',
                date: 1732500010,
              },
            },
          ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.startsWith('https://api.telegram.org/bot555:MockBotToken/sendMessage')) {
        return new Response(JSON.stringify({
          ok: true,
          result: { message_id: 888 },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return originalFetch(input, init)
    }

    try {
      const testRes = await originalFetch(`${srv.baseUrl}/api/telegram/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const testJson = await testRes.json()
      expect(testJson.ok).toBe(true)
      expect(testJson.bot.username).toBe('pulseg2_demo_bot')

      const updRes = await originalFetch(`${srv.baseUrl}/api/telegram/updates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offset: 0 }),
      })
      const updJson = await updRes.json()
      expect(updJson.ok).toBe(true)
      expect(updJson.nextOffset).toBe(103)
      expect(updJson.commands.length).toBe(1)
      expect(updJson.commands[0].command).toBe('cue')
      expect(updJson.items.length).toBe(1)
      expect(updJson.items[0].handle).toBe('@elena_cto')

      const sendRes = await originalFetch(`${srv.baseUrl}/api/telegram/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: 4242, text: 'Confirmed for 17:30!' }),
      })
      const sendJson = await sendRes.json()
      expect(sendJson.ok).toBe(true)
      expect(sendJson.messageId).toBe(888)
    } finally {
      await srv.close()
    }
  })

  it('rejects unauthenticated POST requests with 401 when PULSEG2_RELAY_SECRET is set', async () => {
    const srv = await startTestServer({
      TELEGRAM_BOT_TOKEN: '555:MockBotToken',
      PULSEG2_RELAY_SECRET: 'super-secret-pairing-key',
    })

    const fetchSpy = vi.fn()
    globalThis.fetch = async (input, init) => {
      if (String(input).startsWith('https://api.telegram.org')) {
        fetchSpy(input)
        return new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return originalFetch(input, init)
    }

    try {
      // Missing secret header -> 401 and ZERO Telegram calls
      const unauthRes = await originalFetch(`${srv.baseUrl}/api/telegram/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: 4242, text: 'Unauthorized send' }),
      })
      expect(unauthRes.status).toBe(401)
      expect(fetchSpy).not.toHaveBeenCalled()

      // Matching X-PulseG2-Secret header -> 200 OK
      const authRes = await originalFetch(`${srv.baseUrl}/api/telegram/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-PulseG2-Secret': 'super-secret-pairing-key',
        },
        body: JSON.stringify({ chatId: 4242, text: 'Authorized send' }),
      })
      expect(authRes.status).toBe(200)
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    } finally {
      await srv.close()
    }
  })

  it('protects BOTH GET and POST /api/telegram/updates + /api/config with 401 when PULSEG2_RELAY_SECRET is set', async () => {
    const srv = await startTestServer({
      TELEGRAM_BOT_TOKEN: '555:MockBotToken',
      TELEGRAM_OWNER_CHAT_ID: '4242',
      PULSEG2_RELAY_SECRET: 'relay-lock-2026',
    })

    globalThis.fetch = async (input, init) => {
      if (String(input).startsWith('https://api.telegram.org/bot555:MockBotToken/getUpdates')) {
        return new Response(JSON.stringify({ ok: true, result: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return originalFetch(input, init)
    }

    try {
      // GET without auth -> 401
      const getUnauth = await originalFetch(`${srv.baseUrl}/api/telegram/updates?offset=0`)
      expect(getUnauth.status).toBe(401)
      const cfgUnauth = await originalFetch(`${srv.baseUrl}/api/config`)
      expect(cfgUnauth.status).toBe(401)

      // GET with valid secret -> 200
      const getAuth = await originalFetch(`${srv.baseUrl}/api/telegram/updates?offset=0`, {
        headers: { 'X-PulseG2-Secret': 'relay-lock-2026' },
      })
      expect(getAuth.status).toBe(200)

      // POST without auth -> 401; POST with valid secret -> 200
      const postUnauth = await originalFetch(`${srv.baseUrl}/api/telegram/updates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offset: 0 }),
      })
      expect(postUnauth.status).toBe(401)

      const postAuth = await originalFetch(`${srv.baseUrl}/api/telegram/updates`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer relay-lock-2026',
        },
        body: JSON.stringify({ offset: 0 }),
      })
      expect(postAuth.status).toBe(200)
    } finally {
      await srv.close()
    }
  })

  it('rejects foreign Origin and non-loopback Host with 403 and never sends wildcard CORS', async () => {
    const srv = await startTestServer({
      TELEGRAM_BOT_TOKEN: '555:MockBotToken',
      TELEGRAM_OWNER_CHAT_ID: '4242',
    })

    try {
      // Foreign Origin -> 403 and NO wildcard ACAO header
      const foreignOriginRes = await originalFetch(`${srv.baseUrl}/api/config`, {
        headers: { Origin: 'https://evil.example.com' },
      })
      expect(foreignOriginRes.status).toBe(403)
      expect(foreignOriginRes.headers.get('access-control-allow-origin')).toBeNull()

      // Non-loopback Host header via raw Node http.request -> 403
      const port = Number(new URL(srv.baseUrl).port)
      const badHostStatus = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/config',
            method: 'GET',
            headers: { Host: 'attacker.example.com' },
          },
          res => {
            res.resume()
            resolve(res.statusCode)
          },
        )
        req.on('error', reject)
        req.end()
      })
      expect(badHostStatus).toBe(403)

      // Allowed localhost Origin -> 200 + explicit echoed origin (not '*')
      const localOriginRes = await originalFetch(`${srv.baseUrl}/api/config`, {
        headers: { Origin: 'http://localhost:5173' },
      })
      expect(localOriginRes.status).toBe(200)
      expect(localOriginRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    } finally {
      await srv.close()
    }
  })

  it('enforces fail-closed owner enrollment: unconfigured owner disables remote commands and non-owner commands are blocked', async () => {
    const mockUpdates = [
      { update_id: 201, message: { chat: { id: 9999 }, from: { first_name: 'Stranger', username: 'stranger' }, text: '/start', date: 1732500001 } },
      { update_id: 202, message: { chat: { id: 9999 }, from: { first_name: 'Stranger', username: 'stranger' }, text: '/brief', date: 1732500002 } },
      { update_id: 203, message: { chat: { id: 9999 }, from: { first_name: 'Stranger', username: 'stranger' }, text: '/cue Malicious cue', date: 1732500003 } },
      { update_id: 204, message: { chat: { id: 9999 }, from: { first_name: 'Stranger', username: 'stranger' }, text: '/shield on', date: 1732500004 } },
      { update_id: 205, message: { chat: { id: 9999 }, from: { first_name: 'Stranger', username: 'stranger' }, text: '/vip @stranger', date: 1732500005 } },
      { update_id: 206, message: { chat: { id: 4242 }, from: { first_name: 'Owner', username: 'owner' }, text: '/cue Legit owner cue', date: 1732500006 } },
    ]

    globalThis.fetch = async (input, init) => {
      if (String(input).startsWith('https://api.telegram.org/bot555:MockBotToken/getUpdates')) {
        return new Response(JSON.stringify({ ok: true, result: mockUpdates }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return originalFetch(input, init)
    }

    // Case A: No TELEGRAM_OWNER_CHAT_ID configured -> first sender CANNOT become owner; all commands fail closed
    const srvUnconfigured = await startTestServer({ TELEGRAM_BOT_TOKEN: '555:MockBotToken' })
    try {
      const resA = await originalFetch(`${srvUnconfigured.baseUrl}/api/telegram/updates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offset: 0 }),
      })
      const jsonA = await resA.json()
      expect(jsonA.ok).toBe(true)
      expect(jsonA.commands).toEqual([])
      expect(jsonA.blockedCommandsCount).toBe(6)
      expect(jsonA.ownerLockWarning).toContain('TELEGRAM_OWNER_CHAT_ID')

      const cfgA = await (await originalFetch(`${srvUnconfigured.baseUrl}/api/config`)).json()
      expect(cfgA.defaultChatId).toBe('')
    } finally {
      await srvUnconfigured.close()
    }

    // Case B: Configured owner 4242 -> ONLY owner's command passes; stranger's /brief, /cue, /shield, /vip are blocked
    const srvConfigured = await startTestServer({
      TELEGRAM_BOT_TOKEN: '555:MockBotToken',
      TELEGRAM_OWNER_CHAT_ID: '4242',
    })
    try {
      const resB = await originalFetch(`${srvConfigured.baseUrl}/api/telegram/updates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offset: 0 }),
      })
      const jsonB = await resB.json()
      expect(jsonB.ok).toBe(true)
      expect(jsonB.commands.length).toBe(1)
      expect(jsonB.commands[0].chatId).toBe(4242)
      expect(jsonB.commands[0].command).toBe('cue')
      expect(jsonB.blockedCommandsCount).toBe(5)
    } finally {
      await srvConfigured.close()
    }
  })
})
