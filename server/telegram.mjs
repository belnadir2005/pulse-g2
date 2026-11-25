/**
 * Parses bidirectional PulseG2 bot commands sent from Telegram mobile/desktop:
 * - /brief
 * - /shield on | /shield off | /shield
 * - /cue <reminder text>
 * - /vip <@handle> | /vip list | /vip clear
 * - /help | /start
 * @param {string} rawText
 */
export function parseTelegramCommand(rawText) {
  const clean = String(rawText || '').trim()
  if (!clean.startsWith('/')) return null

  const match = clean.match(/^\/([a-zA-Z0-9_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/)
  if (!match) return null

  const name = match[1].toLowerCase()
  const arg = (match[2] || '').trim()

  if (name === 'brief' || name === 'digest') {
    return { command: 'brief', arg }
  }
  if (name === 'shield' || name === 'quiet') {
    const mode = arg.toLowerCase()
    const state = mode === 'off' || mode === '0' || mode === 'disable'
      ? 'off'
      : mode === 'on' || mode === '1' || mode === 'enable'
        ? 'on'
        : 'toggle'
    return { command: 'shield', state, arg }
  }
  if (name === 'cue' || name === 'pin') {
    return { command: 'cue', text: arg }
  }
  if (name === 'vip') {
    return { command: 'vip', arg }
  }
  if (name === 'help' || name === 'start') {
    return { command: 'help', arg }
  }
  return null
}

/**
 * Calls Telegram getMe to verify bot token and fetch @username.
 */
export async function telegramGetMe(token) {
  const clean = String(token || '').trim()
  if (!clean) throw new Error('Telegram Bot Token is empty.')
  const started = Date.now()
  const res = await fetch(`https://api.telegram.org/bot${clean}/getMe`)
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.ok || !json?.result) {
    throw new Error(json?.description || `Telegram HTTP ${res.status}`)
  }
  return {
    id: Number(json.result.id),
    username: String(json.result.username || 'bot'),
    firstName: String(json.result.first_name || 'PulseG2 Bot'),
    latencyMs: Date.now() - started,
  }
}

/**
 * Polls Telegram getUpdates server-side and classifies messages vs remote bot commands.
 */
export async function telegramGetUpdates(token, offset = 0) {
  const clean = String(token || '').trim()
  if (!clean) throw new Error('Telegram Bot Token is not configured.')

  const url = `https://api.telegram.org/bot${clean}/getUpdates?offset=${Number(offset) || 0}&limit=20&timeout=0`
  const res = await fetch(url)
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.ok || !Array.isArray(json.result)) {
    throw new Error(json?.description || `Telegram getUpdates failed (${res.status})`)
  }

  let nextOffset = Number(offset) || 0
  const items = []
  const commands = []

  for (const upd of json.result) {
    const uid = Number(upd.update_id)
    if (uid >= nextOffset) nextOffset = uid + 1

    const msg = upd.message || upd.edited_message
    if (!msg) continue
    const text = String(msg.text || msg.caption || '').trim()
    if (!text) continue

    const from = msg.from || {}
    const sender = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || msg.chat?.title || 'Telegram User'
    const handle = from.username ? `@${from.username}` : `chat:${msg.chat?.id ?? 0}`
    const chatId = Number(msg.chat?.id ?? 0)
    const timestamp = Number(msg.date ? msg.date * 1000 : Date.now())

    const parsedCmd = parseTelegramCommand(text)
    if (parsedCmd) {
      commands.push({
        updateId: uid,
        chatId,
        sender,
        handle,
        rawText: text,
        timestamp,
        ...parsedCmd,
      })
    } else {
      items.push({
        updateId: uid,
        chatId,
        sender,
        handle,
        text,
        timestamp,
      })
    }
  }

  return { nextOffset, items, commands }
}

/**
 * Sends a Telegram text message via Bot API server-side.
 */
export async function telegramSendMessage(token, chatId, text) {
  const clean = String(token || '').trim()
  if (!clean) throw new Error('Telegram Bot Token is not configured.')
  if (!chatId) throw new Error('Target chatId is missing.')
  const msgText = String(text || '').trim()
  if (!msgText) throw new Error('Reply text is empty.')

  const res = await fetch(`https://api.telegram.org/bot${clean}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: msgText,
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.ok) {
    throw new Error(json?.description || `Telegram sendMessage failed (${res.status})`)
  }
  return {
    ok: true,
    messageId: Number(json.result?.message_id ?? 0),
  }
}
