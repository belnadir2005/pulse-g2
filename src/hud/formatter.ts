import { OsEventTypeList, utf8ByteLength } from '@evenrealities/even_hub_sdk'
import type { CueCard, HudFrame, HudMode, PendingUndoSend, TargetLang, TelegramMessageItem, VoiceDraft } from '../types'

/**
 * Even G2 Firmware / Simulator protocol limits:
 * - Startup/rebuild text container max payload: 999 UTF-8 bytes
 * - Contextual menu itemName max payload: 32 UTF-8 bytes
 * - Display geometry: 576x288 px (~44-48 chars per line at default LVGL font)
 */
export const MAX_CONTAINER_BYTES = 900
export const MAX_MENU_BYTES = 32
export const MAX_LINE_CHARS = 46

const ARABIC_WORD_MAP: Array<[RegExp, string]> = [
  [/السلام عليكم/g, 'Al-salam alaykum'],
  [/وعليكم السلام/g, 'Wa alaykum al-salam'],
  [/نادر/g, 'Nadir'],
  [/مرحبا/g, 'Marhaba'],
  [/شكرا/g, 'Shukran'],
  [/إن شاء الله|ان شاء الله/g, 'Inshallah'],
  [/اجتماع/g, 'ijtima'],
  [/موعد/g, 'mawid'],
  [/الغد|غدا/g, 'al-ghad'],
  [/صباحا/g, 'sabahan'],
  [/عاجل/g, 'ajil'],
]

const ARABIC_TRANSLIT_MAP: Record<string, string> = {
  'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'aa', 'ب': 'b', 'ت': 't', 'ث': 'th',
  'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z',
  'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': "'",
  'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n',
  'ه': 'h', 'ة': 'a', 'و': 'w', 'ي': 'y', 'ى': 'a', 'ء': "'", 'ئ': 'y',
  'ؤ': 'w', 'لا': 'la', '؟': '?', '،': ',', '؛': ';',
}

/**
 * Resolves OsEventTypeList safely inside an envelope check.
 * Protobuf omits zero-value fields on the wire, so CLICK_EVENT (0) arrives
 * with `eventType === undefined` inside a present envelope.
 */
export function eventTypeOf(envelope?: { eventType?: OsEventTypeList } | null): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

/**
 * Converts scripts unsupported by G2's built-in LVGL bitmap font (such as RTL Arabic
 * or heavy emoji) into clean, readable Latin/ASCII glyphs so zero placeholder boxes
 * ever appear on the 576x288 micro-LED lens.
 */
export function sanitizeForG2Lvgl(input: string, safeAscii = true): string {
  if (!input) return ''
  let out = input
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2026/g, '...')

  if (!safeAscii) return truncateUtf8(out, MAX_CONTAINER_BYTES)

  const hasArabic = /[\u0600-\u06FF]/.test(out)
  if (hasArabic) {
    for (const [pattern, replacement] of ARABIC_WORD_MAP) {
      out = out.replace(pattern, replacement)
    }
    let translit = ''
    for (const ch of out) {
      if (ARABIC_TRANSLIT_MAP[ch] !== undefined) {
        translit += ARABIC_TRANSLIT_MAP[ch]
      } else if (/[\u064B-\u065F\u0670]/.test(ch)) {
        continue
      } else {
        translit += ch
      }
    }
    out = translit
  }

  // Strip astral-plane emojis and pictographs that trigger LVGL placeholder boxes on G2
  out = out.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/[ \t]{2,}/g, ' ')
  return truncateUtf8(out.trim(), MAX_CONTAINER_BYTES)
}

export function truncateUtf8(text: string, maxBytes: number): string {
  if (utf8ByteLength(text) <= maxBytes) return text
  let result = ''
  for (const ch of text) {
    const next = result + ch
    if (utf8ByteLength(next + '...') > maxBytes) {
      return result.trimEnd() + '...'
    }
    result = next
  }
  return result
}

export function enforceMenuLabel(label: string): string {
  const clean = label.trim()
  if (utf8ByteLength(clean) <= MAX_MENU_BYTES) return clean
  let out = ''
  for (const ch of clean) {
    if (utf8ByteLength(out + ch) > MAX_MENU_BYTES) break
    out += ch
  }
  return out.trimEnd()
}

export function clampWords(text: string, maxWords = 12): string {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length <= maxWords) return words.join(' ')
  return words.slice(0, maxWords).join(' ') + '...'
}

export function wrapHudLines(text: string, maxCharsPerLine = MAX_LINE_CHARS, maxLines = 4): string {
  const rawLines = text.split('\n')
  const wrapped: string[] = []

  for (const raw of rawLines) {
    const words = raw.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0) continue
    let current = ''
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (candidate.length <= maxCharsPerLine) {
        current = candidate
      } else {
        if (current) wrapped.push(current)
        current = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine - 1) + '-' : word
      }
    }
    if (current) wrapped.push(current)
  }

  if (wrapped.length <= maxLines) return wrapped.join('\n')
  const sliced = wrapped.slice(0, maxLines)
  const last = sliced[maxLines - 1].replace(/\.+$/, '')
  sliced[maxLines - 1] = last.length > maxCharsPerLine - 3
    ? last.slice(0, maxCharsPerLine - 3).trimEnd().replace(/\.+$/, '') + '...'
    : last + '...'
  return sliced.join('\n')
}

export function computePcmRms(pcm: Uint8Array): number {
  if (!pcm || pcm.byteLength < 2) return 0
  const samples = Math.floor(pcm.byteLength / 2)
  const view = new DataView(pcm.buffer, pcm.byteOffset, samples * 2)
  let sumSq = 0
  for (let i = 0; i < samples; i++) {
    const sample = view.getInt16(i * 2, true) / 32768
    sumSq += sample * sample
  }
  const rms = Math.sqrt(sumSq / samples)
  return Math.min(100, Math.round(rms * 320))
}

export function renderLevelBar(level0to100: number): string {
  const filled = Math.max(0, Math.min(10, Math.round(level0to100 / 10)))
  return '[' + '#'.repeat(filled) + '-'.repeat(10 - filled) + ']'
}

export interface DrawerOption {
  kind: 'action' | 'reply'
  label: string
  replyText: string
}

export function getDrawerOptionsForMessage(msg: TelegramMessageItem): DrawerOption[] {
  const options: DrawerOption[] = []
  if (msg.actionIntent && !msg.actionExecuted) {
    options.push({
      kind: 'action',
      label: `[1-TAP: ${msg.actionIntent.chipLabel}]`,
      replyText: msg.actionIntent.replyText,
    })
  }
  for (const r of msg.smartReplies) {
    options.push({
      kind: 'reply',
      label: r,
      replyText: r,
    })
  }
  return options
}

export interface BuildHudInput {
  mode: HudMode
  messages: TelegramMessageItem[]
  selectedMsgIndex: number
  replyDrawerOpen: boolean
  selectedReplyIndex: number
  cues: CueCard[]
  selectedCueIndex: number
  targetLang: TargetLang
  liveTranscript: string
  liveTranslated: string
  micActive: boolean
  micDurationMs: number
  audioRms: number
  pendingVoiceDraft: VoiceDraft | null
  pendingUndoSend: PendingUndoSend | null
  voiceProcessing: boolean
  quietHeldCount: number
  statusFlash: string | null
  telegramConnected: boolean
  lvglSafeAscii: boolean
  clockStr: string
}

export function buildHudFrame(state: BuildHudInput): HudFrame {
  const urgentCount = state.messages.filter(m => m.priority === 'URGENT' && !m.repliedWith).length
  const tgBadge = state.telegramConnected ? 'TG:LIVE' : 'TG:DEMO'
  const micBadge = state.pendingUndoSend
    ? `${state.pendingUndoSend.timeoutBehavior === 'cancel' ? 'CONFIRM' : 'UNDO'}:${Math.max(1, Math.ceil(state.pendingUndoSend.remainingMs / 1000))}s`
    : state.micActive
      ? `MIC ${renderLevelBar(state.audioRms)}`
      : state.pendingVoiceDraft
        ? 'VOICE:DRAFT'
        : `LANG:${state.targetLang}`

  const headerRaw = `PULSEG2 [${state.mode}]  ${tgBadge}  ${micBadge}  ${state.clockStr}`
  const header = sanitizeForG2Lvgl(headerRaw, state.lvglSafeAscii)

  if (state.pendingUndoSend) {
    const u = state.pendingUndoSend
    const secs = Math.max(1, Math.ceil(u.remainingMs / 1000))
    const pct = Math.max(0, Math.min(100, Math.round((u.remainingMs / Math.max(1, u.totalMs)) * 100)))
    const isDefaultNo = u.timeoutBehavior === 'cancel'
    const headline = isDefaultNo
      ? `CONFIRM -> ${u.targetHandle} (${secs}s=CANCEL) ${renderLevelBar(pct)}`
      : `SENDING -> ${u.targetHandle} IN ${secs}s... ${renderLevelBar(pct)}`
    const cueNote = u.isActionIntent && u.actionCueTitle
      ? `\n+ Pin Cue: ${u.actionCueTitle}`
      : u.actionSummary
        ? `\n(${wrapHudLines(u.actionSummary, 40, 1)})`
        : ''
    const bodyRaw = [
      headline,
      `"${wrapHudLines(u.replyText, 40, 1)}"${cueNote}`,
    ].join('\n')
    return {
      header,
      body: sanitizeForG2Lvgl(bodyRaw, state.lvglSafeAscii),
      footer: isDefaultNo
        ? 'Tap: SEND NOW  |  Scroll/Wait: CANCEL (0 sent)'
        : 'Scroll: UNDO (0 sent)  |  Tap: SEND NOW',
      mode: state.mode,
      replyDrawerOpen: false,
      micActive: false,
      audioRms: 0,
    }
  }

  if (state.statusFlash) {
    return {
      header,
      body: sanitizeForG2Lvgl(state.statusFlash, state.lvglSafeAscii),
      footer: 'Tap: continue  |  Scroll: navigate  |  2xTap: exit',
      mode: state.mode,
      replyDrawerOpen: state.replyDrawerOpen,
      micActive: state.micActive,
      audioRms: state.audioRms,
    }
  }

  if (state.voiceProcessing) {
    return {
      header,
      body: sanitizeForG2Lvgl(
        `PROCESSING 16kHz AUDIO -> /api/stt...\nTranscribing & formatting for [${state.mode}] (${state.targetLang})`,
        state.lvglSafeAscii,
      ),
      footer: 'Please wait...  |  2xTap: exit',
      mode: state.mode,
      replyDrawerOpen: false,
      micActive: false,
      audioRms: 0,
    }
  }

  if (state.pendingVoiceDraft) {
    const d = state.pendingVoiceDraft
    const isTranslated = Boolean(d.replyLang && d.replyLang !== d.detectedLang)
    const langTag = isTranslated ? `${d.detectedLang}->${d.replyLang}` : d.detectedLang
    const meaningLine = isTranslated
      ? `MEANING: "${wrapHudLines(d.backTranslation || d.transcript, 33, 1)}"`
      : `HEARD: "${wrapHudLines(d.transcript, 36, 1)}"`
    const bodyRaw = [
      `VOICE DRAFT -> ${d.targetHandle} [${langTag}]`,
      `SEND:  "${wrapHudLines(d.replyText, 36, 1)}"`,
      meaningLine,
    ].join('\n')
    return {
      header,
      body: sanitizeForG2Lvgl(bodyRaw, state.lvglSafeAscii),
      footer: 'Tap: ARM CONFIRM (Default-NO) | Scroll: cancel',
      mode: state.mode,
      replyDrawerOpen: false,
      micActive: false,
      audioRms: 0,
    }
  }

  if (state.micActive) {
    const secs = (state.micDurationMs / 1000).toFixed(1)
    const flowLabel = state.mode === 'TRANSLATE'
      ? `VOICE TRANSLATE -> [${state.targetLang}]`
      : state.mode === 'CUES'
        ? 'VOICE-TO-CUE CAPTURE'
        : 'VOICE REPLY (1-TAP CONFIRM)'
    const spoken = state.liveTranscript
      ? wrapHudLines(state.liveTranscript, MAX_LINE_CHARS, 2)
      : 'Listening on G2 16kHz temple mic... Speak clearly.'
    const trLine = state.liveTranslated
      ? `\n-> [${state.targetLang}] ${wrapHudLines(state.liveTranslated, 38, 1)}`
      : ''
    return {
      header,
      body: sanitizeForG2Lvgl(
        `${flowLabel} ${renderLevelBar(state.audioRms)} ${secs}s\n${spoken}${trLine}`,
        state.lvglSafeAscii,
      ),
      footer: 'Release / Tap: transcribe  |  2xTap: exit',
      mode: state.mode,
      replyDrawerOpen: false,
      micActive: true,
      audioRms: state.audioRms,
    }
  }

  if (state.mode === 'INBOX') {
    if (state.messages.length === 0) {
      return {
        header,
        body: 'Inbox clear. Zero unread Telegram alerts.\nSend a message to your bot or run the 20s Judge Demo.',
        footer: 'Menu: modes  |  L-Tap: shield  |  Hold: voice',
        mode: 'INBOX',
        replyDrawerOpen: false,
        micActive: false,
        audioRms: 0,
      }
    }

    const idx = Math.max(0, Math.min(state.messages.length - 1, state.selectedMsgIndex))
    const msg = state.messages[idx]
    const pTag = msg.isVip
      ? '[!VIP]'
      : msg.priority === 'URGENT'
        ? '[!URGENT]'
        : msg.priority === 'WORK'
          ? '[WORK]'
          : '[INFO]'
    const repliedTag = msg.repliedWith ? ' [SENT]' : ''

    if (state.replyDrawerOpen) {
      const options = getDrawerOptionsForMessage(msg)
      const selIdx = Math.max(0, Math.min(options.length - 1, state.selectedReplyIndex))
      // Render a 3-item sliding window so 4 items never overflow 210px height
      const winStart = options.length <= 3 ? 0 : Math.min(Math.max(0, selIdx - 1), options.length - 3)
      const visible = options.slice(winStart, winStart + 3)
      const lines = visible.map((opt, vIdx) => {
        const absIdx = winStart + vIdx
        const cursor = absIdx === selIdx ? '>> ' : '   '
        return `${cursor}${absIdx + 1}. ${opt.label}`
      })
      const bodyRaw = `ACTION / REPLY -> ${msg.handle} (${selIdx + 1}/${options.length})\n${lines.join('\n')}`
      return {
        header,
        body: sanitizeForG2Lvgl(bodyRaw, state.lvglSafeAscii),
        footer: 'Scroll: pick  |  Tap: EXECUTE/SEND  |  Hold: voice',
        mode: 'INBOX',
        replyDrawerOpen: true,
        micActive: false,
        audioRms: 0,
      }
    }

    const line1 = `${idx + 1}/${state.messages.length} ${pTag} ${msg.sender} (${msg.handle})${repliedTag}`
    const line2 = `AI: ${wrapHudLines(msg.summary12w, 44, 2)}`
    const line3 = msg.repliedWith
      ? `Replied: "${wrapHudLines(msg.repliedWith, 36, 1)}"`
      : msg.actionIntent && !msg.actionExecuted
        ? `[1-TAP: ${msg.actionIntent.chipLabel}]`
        : msg.sourceLang !== state.targetLang
          ? `[${state.targetLang}] ${wrapHudLines(msg.translatedText, 42, 2)}`
          : `Quick Reply: "${msg.smartReplies[0]}"`

    return {
      header,
      body: sanitizeForG2Lvgl(`${line1}\n${line2}\n${line3}`, state.lvglSafeAscii),
      footer: 'Tap: actions/reply  |  Scroll: next  |  Hold: voice',
      mode: 'INBOX',
      replyDrawerOpen: false,
      micActive: false,
      audioRms: 0,
    }
  }

  if (state.mode === 'TRANSLATE') {
    const latest = state.messages[state.selectedMsgIndex] ?? state.messages[0]
    const srcText = state.liveTranscript || (latest ? `${latest.sender}: ${latest.rawText}` : 'Hold temple mic to translate live speech.')
    const dstText = state.liveTranslated || (latest ? latest.translatedText : 'LVGL-safe EN / FR / ES / AR-Latin subtitles ready.')
    const bodyRaw = `LENS INTERPRETER -> [${state.targetLang}]\nSRC: ${wrapHudLines(srcText, 40, 1)}\nOUT: ${wrapHudLines(dstText, 40, 2)}`
    return {
      header,
      body: sanitizeForG2Lvgl(bodyRaw, state.lvglSafeAscii),
      footer: 'Scroll: lang  |  Tap: stage TG send  |  Hold: mic',
      mode: 'TRANSLATE',
      replyDrawerOpen: false,
      micActive: false,
      audioRms: 0,
    }
  }

  if (state.mode === 'CUES') {
    if (state.cues.length === 0) {
      return {
        header,
        body: 'CUE CARDS (0/0)\nHold temple mic for voice cue or send /cue on Telegram.',
        footer: 'Menu: switch mode  |  Hold: voice cue  |  2xTap: exit',
        mode: 'CUES',
        replyDrawerOpen: false,
        micActive: false,
        audioRms: 0,
      }
    }
    const cIdx = Math.max(0, Math.min(state.cues.length - 1, state.selectedCueIndex))
    const cue = state.cues[cIdx]
    const check = cue.done ? '[DONE]' : '[ACTIVE]'
    const bodyRaw = `CUE ${cIdx + 1}/${state.cues.length} ${check} ${cue.title}\n* ${wrapHudLines(cue.line1, 43, 1)}\n* ${wrapHudLines(cue.line2, 43, 2)}`
    return {
      header,
      body: sanitizeForG2Lvgl(bodyRaw, state.lvglSafeAscii),
      footer: 'Tap: done & next  |  Scroll: next  |  Hold: voice cue',
      mode: 'CUES',
      replyDrawerOpen: false,
      micActive: false,
      audioRms: 0,
    }
  }

  // QUIET (Focus & Commute Safety Shield)
  const urgentMsg = state.messages.find(m => m.priority === 'URGENT' && !m.repliedWith)
  const quietBody = urgentMsg
    ? `QUIET SHIELD: ${urgentCount} URGENT BREAKTHROUGH\n${urgentMsg.isVip ? '[VIP] ' : ''}${urgentMsg.sender}: ${wrapHudLines(urgentMsg.summary12w, 34, 1)}\n${state.quietHeldCount} low-priority chats held silently.`
    : `QUIET COMMUTE SHIELD ACTIVE  (${state.clockStr})\n${state.quietHeldCount} low-priority chats held silently.\nOnly [!URGENT] & VIP alerts break through.`

  return {
    header,
    body: sanitizeForG2Lvgl(quietBody, state.lvglSafeAscii),
    footer: 'Tap / L-Tap: exit Shield  |  Menu: modes  |  2xTap: exit',
    mode: 'QUIET',
    replyDrawerOpen: false,
    micActive: false,
    audioRms: 0,
  }
}
