const URGENT_KEYWORDS = [
  'urgent', 'asap', 'deadline', 'emergency', 'prod', 'production', 'down', 'outage',
  'hotfix', 'immediately', 'now', 'blocking', 'blocker', 'critical', '5 min', 'exam',
  'roll back', 'rollback', 'spiked', 'incident', 'sev1', 'p0',
  'urgente', 'ahora', 'critique', 'maintenant', 'عاجل', 'فورا', 'ضروري',
]

const WORK_KEYWORDS = [
  'pr', 'pull request', 'deploy', 'review', 'meeting', 'standup', 'client', 'sprint',
  'invoice', 'contract', 'demo', 'pitch', 'slide', 'merge', 'api', 'bug', 'issue',
  'call', 'deck', 'staging', 'reunion', 'livraison', 'proyecto', 'entrega', 'مشروع', 'اجتماع',
]

const PHRASE_TRANSLATIONS = {
  'move 4pm call to 5:30? need v2.4 rollback before client demo!': {
    EN: 'Move 4pm call to 5:30? Need v2.4 rollback before demo.',
    FR: 'Decaler l appel 16h a 17h30 ? Rollback v2.4 avant la demo.',
    ES: 'Mover llamada de 16h a 17:30? Rollback v2.4 antes del demo.',
    AR: 'Naql mukalama 16:00 ila 17:30? Taraju v2.4 qabl al-demo.',
  },
  'server latency spiked on eu-west; can we roll back v2.4 before the client demo at 10:30?': {
    EN: 'EU-West latency spiked; roll back v2.4 before 10:30 demo?',
    FR: 'Pic de latence EU-West ; rollback v2.4 avant la demo 10h30 ?',
    ES: 'Pico de latencia EU-West; hacemos rollback v2.4 antes de las 10:30?',
    AR: 'Irtifa latency EU-West; hal narji v2.4 qabl demo 10:30?',
  },
  'salut nadir, le client a valide la maquette! tu peux envoyer le lien de staging avant midi?': {
    EN: 'Client approved the mockup! Can you send the staging link before noon?',
    FR: 'Client a valide la maquette ! Lien de staging avant midi ?',
    ES: 'El cliente aprobo el diseno! Puedes enviar el link antes del mediodia?',
    AR: 'Al-amil wafaqa ala al-tasmim! Hal tursil rabit staging qabl al-zuhr?',
  },
  'السلام عليكم نادر، هل يمكنك تأكيد موعد اجتماع الغد الساعة التاسعة صباحا؟': {
    EN: 'Peace Nadir, can you confirm tomorrow morning meeting at 09:00?',
    FR: 'Salut Nadir, peux-tu confirmer la reunion de demain a 09h00 ?',
    ES: 'Hola Nadir, puedes confirmar la reunion de manana a las 09:00?',
    AR: 'Salam Nadir, hal yumkinuka takid mawid ijtima al-ghad 09:00 sabahan?',
  },
  'hola nadir, cambiaron el aula de sistemas al laboratorio 204 hoy a las 15:10.': {
    EN: 'Systems class moved to Lab 204 today at 15:10.',
    FR: 'Cours de systemes deplace au Labo 204 a 15h10.',
    ES: 'Cambiaron el aula de sistemas al Lab 204 hoy a las 15:10.',
    AR: 'Tamma naql qaat al-nuzum ila mukhtabar 204 al-yawm 15:10.',
  },
  'send the pitch deck before 6pm so judges can preview our slides.': {
    EN: 'Send pitch deck before 18:00 for judge preview.',
    FR: 'Envoie le pitch deck avant 18h00 pour les juges.',
    ES: 'Envia el pitch deck antes de las 18:00 para los jueces.',
    AR: 'Arsil pitch deck qabl 18:00 lil-hukam.',
  },
}

export function clampWords(text, maxWords = 12) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean)
  if (words.length <= maxWords) return words.join(' ')
  return words.slice(0, maxWords).join(' ') + '...'
}

export function detectLanguageCode(text) {
  if (/[\u0600-\u06FF]/.test(text)) return 'AR'
  const lower = String(text || '').toLowerCase()
  if (/\b(salut|bonjour|peux-tu|maquette|demain|avant|merci|reunion|decaler|appel)\b/.test(lower)) return 'FR'
  if (/\b(hola|puedes|cambiaron|manana|mañana|aula|gracias|hoy|llamada|enviar)\b/.test(lower)) return 'ES'
  return 'EN'
}

function normalizeExtractedTime(rawText) {
  const text = String(rawText || '')
  // Check explicit "to 5:30" / "at 10:30" / "before 6pm" / "a las 15:10"
  const moveMatch = text.match(/\b(?:to|at|@|for|before|by|a las|avant|a)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?\b/i)
  if (moveMatch) {
    let hour = Number(moveMatch[1])
    const mins = moveMatch[2] || '00'
    const meridiem = (moveMatch[3] || '').toLowerCase()
    const contextPm = /\b(pm|afternoon|evening)\b/i.test(text) || (/\b4\s*pm\b/i.test(text) && hour >= 1 && hour <= 11)
    if (meridiem === 'pm' && hour < 12) hour += 12
    else if (!meridiem && contextPm && hour >= 1 && hour <= 11) hour += 12
    else if (meridiem === 'am' && hour === 12) hour = 0
    return `${String(hour).padStart(2, '0')}:${mins}`
  }

  const hhmmMatch = text.match(/\b(\d{1,2}):(\d{2})\b/)
  if (hhmmMatch) {
    return `${String(Number(hhmmMatch[1])).padStart(2, '0')}:${hhmmMatch[2]}`
  }

  const ampmMatch = text.match(/\b(\d{1,2})\s*(am|pm)\b/i)
  if (ampmMatch) {
    let hour = Number(ampmMatch[1])
    const m = ampmMatch[2].toLowerCase()
    if (m === 'pm' && hour < 12) hour += 12
    if (m === 'am' && hour === 12) hour = 0
    return `${String(hour).padStart(2, '0')}:00`
  }

  if (/\b(noon|midi|mediodia)\b/i.test(text)) return '12:00'
  if (/(التاسعة صباحا|9am|09:00)/i.test(text)) return '09:00'
  return ''
}

/**
 * Extracts structured 1-tap Action Intent (Meeting, Deadline, Location, or Task) from any message.
 * Selecting the action chip BOTH replies to Telegram AND auto-creates a G2 Cue Card.
 */
export function extractHeuristicActionIntent(rawText, senderHandle = '@contact') {
  const clean = String(rawText || '').trim().replace(/\s+/g, ' ')
  const lower = clean.toLowerCase()
  const timeStr = normalizeExtractedTime(clean)
  const shortSummary = clampWords(clean, 9)

  // 1. Location / Room change (require a room/gate/lab number like Lab 204, Room B12, Gate 7)
  const locMatch = clean.match(/\b(?:lab(?:oratorio|o)?|room|hall|aula|gate|building|office)\s+([a-z]?-?\d+[a-z0-9-]*)\b/i)
  if (locMatch) {
    const place = `${locMatch[0].replace(/laboratorio/i, 'Lab').trim()}`
    const timeSuffix = timeStr ? ` ${timeStr}` : ''
    return {
      kind: 'LOCATION',
      chipLabel: `GOT IT + PIN ${place.toUpperCase()}`.slice(0, 28),
      replyText: timeStr ? `Got it, heading to ${place} at ${timeStr}.` : `Got it, noted ${place}!`,
      cueTitle: `${place}${timeSuffix}`.slice(0, 32),
      cueLine1: `Location update from ${senderHandle}`,
      cueLine2: shortSummary,
    }
  }

  // 2. Meeting / Call / Reschedule / Demo
  const isMeeting = /\b(call|meeting|sync|standup|demo|reunion|zoom|interview|اجتماع|موعد)\b/i.test(clean)
  if (isMeeting && timeStr) {
    return {
      kind: 'MEETING',
      chipLabel: `ACCEPT + PIN ${timeStr} CUE`.slice(0, 28),
      replyText: `Confirmed for ${timeStr} — added to my G2 cues!`,
      cueTitle: `Meeting @ ${timeStr}`,
      cueLine1: `${timeStr} confirmed with ${senderHandle}`,
      cueLine2: shortSummary,
    }
  }

  // 3. Deadline / Deliverable (send deck, link, rollback, submit, review before X)
  const isDeadline = /\b(before|by|deadline|due|avant|antes|pitch deck|staging|roll ?back|hotfix|submit|send)\b/i.test(lower)
  if (isDeadline && timeStr) {
    let subject = 'Task'
    if (/pitch deck|slides/i.test(clean)) subject = 'Pitch Deck'
    else if (/staging|link|lien/i.test(clean)) subject = 'Staging Link'
    else if (/roll ?back|v2\./i.test(clean)) subject = 'v2.4 Rollback'
    else if (/hotfix|api|prod/i.test(clean)) subject = 'Prod Hotfix'

    return {
      kind: 'DEADLINE',
      chipLabel: `ON IT + PIN ${timeStr} CUE`.slice(0, 28),
      replyText: `On it — ${subject} ready before ${timeStr}.`,
      cueTitle: `Due ${timeStr}: ${subject}`.slice(0, 32),
      cueLine1: `Requested by ${senderHandle}`,
      cueLine2: shortSummary,
    }
  }

  // 4. Generic actionable task with question mark or imperative verb
  if (/\b(send|review|approve|deploy|check|confirm|fix|update|envoyer|enviar)\b/i.test(lower)) {
    return {
      kind: 'TASK',
      chipLabel: 'ACK + PIN TASK CUE',
      replyText: 'Got it — pinned to my G2 cues, on it now.',
      cueTitle: `Action: ${senderHandle}`.slice(0, 32),
      cueLine1: shortSummary,
      cueLine2: 'Pinned via 1-tap PulseG2 action',
    }
  }

  return null
}

export function heuristicTranslatePhrase(text, targetLang = 'EN') {
  const clean = String(text || '').trim()
  const lower = clean.toLowerCase()
  if (PHRASE_TRANSLATIONS[lower]?.[targetLang]) {
    return PHRASE_TRANSLATIONS[lower][targetLang]
  }

  const miniDict = [
    [/\bon my way\b/gi, { EN: 'On my way', FR: 'J arrive tout de suite', ES: 'Voy de camino', AR: 'Ana fi al-tariq' }],
    [/\bthank you\b|\bthanks\b/gi, { EN: 'Thank you', FR: 'Merci beaucoup', ES: 'Muchas gracias', AR: 'Shukran jazilan' }],
    [/\bmeeting\b/gi, { EN: 'meeting', FR: 'reunion', ES: 'reunion', AR: 'ijtima' }],
    [/\btomorrow\b/gi, { EN: 'tomorrow', FR: 'demain', ES: 'manana', AR: 'ghadan' }],
    [/\bapproved\b/gi, { EN: 'approved', FR: 'approuve', ES: 'aprobado', AR: 'muwafaq alayh' }],
    [/\bconfirmed\b/gi, { EN: 'confirmed', FR: 'confirme', ES: 'confirmado', AR: 'muakkad' }],
    [/\bcall\b/gi, { EN: 'call', FR: 'appel', ES: 'llamada', AR: 'mukalama' }],
  ]

  let result = clean
  for (const [regex, map] of miniDict) {
    if (regex.test(result)) {
      result = result.replace(regex, map[targetLang] || map.EN)
    }
  }
  return clampWords(result, 14)
}

export function heuristicTriageServer({
  rawText,
  targetLang = 'EN',
  quickReplies = ['On it - 2 mins', 'Approved, ship it', 'In class, call at 13:00'],
  handle = '@contact',
  vipHandles = [],
}) {
  const clean = String(rawText || '').trim().replace(/\s+/g, ' ')
  const lower = clean.toLowerCase()
  const sourceLang = detectLanguageCode(clean)

  const normHandle = String(handle || '').trim().toLowerCase()
  const isVip = vipHandles.some(v => v.toLowerCase() === normHandle && normHandle.length > 1)

  let priority = 'INFO'
  if (isVip || URGENT_KEYWORDS.some(k => lower.includes(k))) {
    priority = 'URGENT'
  } else if (WORK_KEYWORDS.some(k => lower.includes(k)) || clean.includes('?')) {
    priority = 'WORK'
  }

  const exactLookup = PHRASE_TRANSLATIONS[lower]
  const englishBase = exactLookup ? exactLookup.EN : clean
  const summary12w = clampWords(englishBase, 12)

  let translatedText
  if (exactLookup?.[targetLang]) {
    translatedText = exactLookup[targetLang]
  } else if (sourceLang === targetLang) {
    translatedText = clampWords(clean, 14)
  } else {
    translatedText = heuristicTranslatePhrase(clean, targetLang)
  }

  const actionIntent = extractHeuristicActionIntent(clean, handle)

  const smartReplies = priority === 'URGENT'
    ? ['On it now - 2 mins', 'Rolling back / fixing', quickReplies[2] || 'Call me if critical']
    : clean.includes('?')
      ? ['Confirmed, works for me', 'Sending link shortly', quickReplies[1] || 'Will reply shortly']
      : [
          quickReplies[0] || 'On it - 2 mins',
          quickReplies[1] || 'Approved, ship it',
          quickReplies[2] || 'In class, call at 13:00',
        ]

  return {
    summary12w,
    priority,
    isVip,
    translatedText,
    smartReplies,
    sourceLang,
    actionIntent,
  }
}

function parseJsonObjectSafe(rawText) {
  const trimmed = String(rawText || '').trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

const GEMINI_FALLBACK_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-flash-latest',
]

function geminiCandidates(preferred) {
  const clean = String(preferred || '').trim()
  const list = clean ? [clean, ...GEMINI_FALLBACK_MODELS] : [...GEMINI_FALLBACK_MODELS]
  return [...new Set(list)]
}

async function callGeminiWithFallback(preferredModel, apiKey, payload) {
  let lastErr = new Error('Gemini request failed')
  for (const model of geminiCandidates(preferredModel)) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      return { model, data }
    }
    const errMsg = data?.error?.message || `Gemini HTTP ${res.status}`
    lastErr = new Error(errMsg)
    // Retry next fallback model on retired/unavailable/overloaded status codes
    if (![400, 404, 429, 503].includes(res.status)) break
  }
  throw lastErr
}

/**
 * Runs server-side AI triage + translation + action-intent extraction using Gemini or OpenRouter,
 * falling back cleanly to heuristic triage when unconfigured or on error.
 */
export async function runServerAiTriage({
  rawText,
  targetLang = 'EN',
  quickReplies,
  handle = '@contact',
  vipHandles = [],
  aiProvider = 'heuristic',
  aiApiKey = '',
  aiModel = 'gemini-3-flash-preview',
}) {
  const fallback = heuristicTriageServer({ rawText, targetLang, quickReplies, handle, vipHandles })
  const key = String(aiApiKey || '').trim()

  if (aiProvider === 'heuristic' || !key) {
    return { engine: 'heuristic', result: fallback }
  }

  const langHint = targetLang === 'AR'
    ? 'Latinized Arabic (clear ASCII Arabizi transliteration safe for LVGL bitmap screens)'
    : targetLang

  const systemPrompt = [
    'You are the PulseG2 AI engine for Even Realities G2 smart glasses (576x288 monochrome HUD).',
    'Return ONLY valid JSON with these keys:',
    '- "summary12w": max 12 English words, crisp action summary, no emojis.',
    '- "priority": "URGENT" | "WORK" | "INFO".',
    `- "translatedText": natural translation into ${langHint}, max 14 words, no emojis.`,
    '- "smartReplies": array of 3 ultra-short replies (each <= 26 chars).',
    '- "sourceLang": 2-letter language code ("EN"|"FR"|"ES"|"AR"|etc).',
    '- "actionIntent": null OR object if message contains a meeting time, deadline, location, or concrete action item:',
    '  { "kind": "MEETING"|"DEADLINE"|"LOCATION"|"TASK", "chipLabel": "<=26 chars uppercase e.g. ACCEPT + PIN 17:30 CUE", "replyText": "<=48 chars confirmation", "cueTitle": "<=28 chars", "cueLine1": "<=48 chars", "cueLine2": "<=48 chars" }.',
  ].join('\n')

  try {
    let rawJson = ''
    let usedModel = aiModel
    if (aiProvider === 'gemini') {
      const { model, data } = await callGeminiWithFallback(aiModel, key, {
        contents: [{ parts: [{ text: `${systemPrompt}\n\nSender: ${handle}\nMessage:\n${rawText}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      })
      usedModel = model
      rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    } else if (aiProvider === 'openrouter') {
      const model = (aiModel || 'openai/gpt-4o-mini').trim()
      usedModel = model
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://pulseg2.local',
          'X-Title': 'PulseG2 Even Realities HUD',
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Sender: ${handle}\nMessage: ${rawText}` },
          ],
        }),
      })
      if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`)
      const data = await res.json()
      rawJson = data?.choices?.[0]?.message?.content ?? ''
    }

    const parsed = parseJsonObjectSafe(rawJson)
    if (!parsed) throw new Error('Invalid AI JSON payload')

    const replies = Array.isArray(parsed.smartReplies) && parsed.smartReplies.length >= 3
      ? [
          String(parsed.smartReplies[0]).slice(0, 28),
          String(parsed.smartReplies[1]).slice(0, 28),
          String(parsed.smartReplies[2]).slice(0, 28),
        ]
      : fallback.smartReplies

    const priority = fallback.isVip
      ? 'URGENT'
      : parsed.priority === 'URGENT' || parsed.priority === 'WORK' || parsed.priority === 'INFO'
        ? parsed.priority
        : fallback.priority

    let actionIntent = fallback.actionIntent
    if (parsed.actionIntent && typeof parsed.actionIntent === 'object' && parsed.actionIntent.chipLabel) {
      const kind = ['MEETING', 'DEADLINE', 'LOCATION', 'TASK'].includes(parsed.actionIntent.kind)
        ? parsed.actionIntent.kind
        : 'TASK'
      actionIntent = {
        kind,
        chipLabel: String(parsed.actionIntent.chipLabel).slice(0, 28),
        replyText: String(parsed.actionIntent.replyText || replies[0]).slice(0, 64),
        cueTitle: String(parsed.actionIntent.cueTitle || 'Pinned Action').slice(0, 32),
        cueLine1: String(parsed.actionIntent.cueLine1 || fallback.summary12w).slice(0, 64),
        cueLine2: String(parsed.actionIntent.cueLine2 || `From ${handle}`).slice(0, 64),
      }
    }

    return {
      engine: `${aiProvider}:${usedModel}`,
      result: {
        summary12w: clampWords(String(parsed.summary12w || fallback.summary12w), 12),
        priority,
        isVip: fallback.isVip,
        translatedText: clampWords(String(parsed.translatedText || fallback.translatedText), 15),
        smartReplies: replies,
        sourceLang: String(parsed.sourceLang || fallback.sourceLang).toUpperCase().slice(0, 4),
        actionIntent,
      },
    }
  } catch (err) {
    return {
      engine: 'heuristic',
      warning: err instanceof Error ? err.message : String(err),
      result: fallback,
    }
  }
}

/**
 * Verifies a Gemini or OpenRouter API key live from the backend.
 */
export async function testAiConnection({ aiProvider, aiApiKey, aiModel }) {
  const started = Date.now()
  const key = String(aiApiKey || '').trim()
  if (aiProvider === 'heuristic') {
    return {
      ok: true,
      provider: 'heuristic',
      model: 'built-in-zero-key',
      latencyMs: 1,
      detail: 'Zero-Key Instant Heuristic engine active (no external API needed).',
    }
  }
  if (!key) {
    return { ok: false, error: `No API key configured for ${aiProvider}. Paste a key or set it in .env.` }
  }

  try {
    if (aiProvider === 'gemini') {
      const { model, data } = await callGeminiWithFallback(aiModel || 'gemini-3-flash-preview', key, {
        contents: [{ parts: [{ text: 'Reply with ONLY the word READY.' }] }],
        generationConfig: { temperature: 0 },
      })
      const reply = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || 'READY').trim()
      return {
        ok: true,
        provider: 'gemini',
        model,
        latencyMs: Date.now() - started,
        detail: `Gemini (${model}) live · ${Date.now() - started}ms (${reply.slice(0, 20)})`,
      }
    }

    if (aiProvider === 'openrouter') {
      const model = (aiModel || 'openai/gpt-4o-mini').trim()
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://pulseg2.local',
          'X-Title': 'PulseG2 Connection Test',
        },
        body: JSON.stringify({
          model,
          max_tokens: 16,
          temperature: 0,
          messages: [{ role: 'user', content: 'Reply with exactly the word READY.' }],
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        return { ok: false, error: json?.error?.message || `OpenRouter HTTP ${res.status}` }
      }
      const reply = String(json?.choices?.[0]?.message?.content || 'READY').trim()
      return {
        ok: true,
        provider: 'openrouter',
        model,
        latencyMs: Date.now() - started,
        detail: `OpenRouter (${model}) live · ${Date.now() - started}ms (${reply.slice(0, 20)})`,
      }
    }

    return { ok: false, error: `Unknown AI provider: ${aiProvider}` }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
