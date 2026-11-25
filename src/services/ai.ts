import { clampWords } from '../hud/formatter'
import { triageViaBackend } from './backend'
import type { ActionIntent, AppSettings, PriorityLevel, TargetLang } from '../types'

export interface AiTriageResult {
  summary12w: string
  priority: PriorityLevel
  isVip?: boolean
  translatedText: string
  smartReplies: [string, string, string]
  sourceLang: string
  actionIntent: ActionIntent | null
  engine?: string
}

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

const PHRASE_TRANSLATIONS: Record<string, Record<TargetLang, string>> = {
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

export function detectLanguageCode(text: string): string {
  if (/[\u0600-\u06FF]/.test(text)) return 'AR'
  const lower = text.toLowerCase()
  if (/\b(salut|bonjour|peux-tu|maquette|demain|avant|merci|reunion|decaler|appel)\b/.test(lower)) return 'FR'
  if (/\b(hola|puedes|cambiaron|manana|mañana|aula|gracias|hoy|llamada|enviar)\b/.test(lower)) return 'ES'
  return 'EN'
}

function normalizeExtractedTime(rawText: string): string {
  const moveMatch = rawText.match(/\b(?:to|at|@|for|before|by|a las|avant|a)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?\b/i)
  if (moveMatch) {
    let hour = Number(moveMatch[1])
    const mins = moveMatch[2] || '00'
    const meridiem = (moveMatch[3] || '').toLowerCase()
    const contextPm = /\b(pm|afternoon|evening)\b/i.test(rawText) || (/\b4\s*pm\b/i.test(rawText) && hour >= 1 && hour <= 11)
    if (meridiem === 'pm' && hour < 12) hour += 12
    else if (!meridiem && contextPm && hour >= 1 && hour <= 11) hour += 12
    else if (meridiem === 'am' && hour === 12) hour = 0
    return `${String(hour).padStart(2, '0')}:${mins}`
  }

  const hhmmMatch = rawText.match(/\b(\d{1,2}):(\d{2})\b/)
  if (hhmmMatch) return `${String(Number(hhmmMatch[1])).padStart(2, '0')}:${hhmmMatch[2]}`

  const ampmMatch = rawText.match(/\b(\d{1,2})\s*(am|pm)\b/i)
  if (ampmMatch) {
    let hour = Number(ampmMatch[1])
    const m = ampmMatch[2].toLowerCase()
    if (m === 'pm' && hour < 12) hour += 12
    if (m === 'am' && hour === 12) hour = 0
    return `${String(hour).padStart(2, '0')}:00`
  }

  if (/\b(noon|midi|mediodia)\b/i.test(rawText)) return '12:00'
  if (/(التاسعة صباحا|9am|09:00)/i.test(rawText)) return '09:00'
  return ''
}

export function extractActionIntent(rawText: string, senderHandle = '@contact'): ActionIntent | null {
  const clean = rawText.trim().replace(/\s+/g, ' ')
  const lower = clean.toLowerCase()
  const timeStr = normalizeExtractedTime(clean)
  const shortSummary = clampWords(clean, 9)

  const locMatch = clean.match(/\b(?:lab(?:oratorio|o)?|room|hall|aula|gate|building|office)\s+([a-z]?-?\d+[a-z0-9-]*)\b/i)
  if (locMatch) {
    const place = locMatch[0].replace(/laboratorio/i, 'Lab').trim()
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

  const isMeeting = /\b(call|meeting|sync|standup|demo|reunion|zoom|interview|اجتماع|موعد)\b/i.test(clean)
  if (isMeeting && timeStr) {
    return {
      kind: 'MEETING',
      chipLabel: `ACCEPT + PIN ${timeStr} CUE`.slice(0, 28),
      replyText: `Confirmed for ${timeStr} - added to my G2 cues!`,
      cueTitle: `Meeting @ ${timeStr}`,
      cueLine1: `${timeStr} confirmed with ${senderHandle}`,
      cueLine2: shortSummary,
    }
  }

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
      replyText: `On it - ${subject} ready before ${timeStr}.`,
      cueTitle: `Due ${timeStr}: ${subject}`.slice(0, 32),
      cueLine1: `Requested by ${senderHandle}`,
      cueLine2: shortSummary,
    }
  }

  if (/\b(send|review|approve|deploy|check|confirm|fix|update|envoyer|enviar)\b/i.test(lower)) {
    return {
      kind: 'TASK',
      chipLabel: 'ACK + PIN TASK CUE',
      replyText: 'Got it - pinned to my G2 cues, on it now.',
      cueTitle: `Action: ${senderHandle}`.slice(0, 32),
      cueLine1: shortSummary,
      cueLine2: 'Pinned via 1-tap PulseG2 action',
    }
  }

  return null
}

export function heuristicTriage(
  rawText: string,
  targetLang: TargetLang,
  fallbackReplies: [string, string, string],
  handle = '@contact',
  vipHandles: string[] = [],
): AiTriageResult {
  const clean = rawText.trim().replace(/\s+/g, ' ')
  const lower = clean.toLowerCase()
  const sourceLang = detectLanguageCode(clean)
  const normHandle = handle.trim().toLowerCase()
  const isVip = vipHandles.some(v => v.toLowerCase() === normHandle && normHandle.length > 1)

  let priority: PriorityLevel = 'INFO'
  if (isVip || URGENT_KEYWORDS.some(k => lower.includes(k))) {
    priority = 'URGENT'
  } else if (WORK_KEYWORDS.some(k => lower.includes(k)) || clean.includes('?')) {
    priority = 'WORK'
  }

  const exactLookup = PHRASE_TRANSLATIONS[lower]
  const englishBase = exactLookup ? exactLookup.EN : clean
  const summary12w = clampWords(englishBase, 12)

  let translatedText: string
  if (exactLookup) {
    translatedText = exactLookup[targetLang]
  } else if (sourceLang === targetLang) {
    translatedText = clampWords(clean, 14)
  } else {
    translatedText = heuristicTranslatePhrase(clean, targetLang)
  }

  const smartReplies: [string, string, string] = priority === 'URGENT'
    ? ['On it now - 2 mins', 'Rolling back / fixing', fallbackReplies[2] || 'Call me if critical']
    : clean.includes('?')
      ? ['Confirmed, works for me', 'Sending link shortly', fallbackReplies[1] || 'Will reply shortly']
      : [...fallbackReplies]

  return {
    summary12w,
    priority,
    isVip,
    translatedText,
    smartReplies,
    sourceLang,
    actionIntent: extractActionIntent(clean, handle),
    engine: 'heuristic',
  }
}

export function heuristicTranslatePhrase(text: string, targetLang: TargetLang): string {
  const clean = text.trim()
  const lower = clean.toLowerCase()
  if (PHRASE_TRANSLATIONS[lower]) {
    return PHRASE_TRANSLATIONS[lower][targetLang]
  }

  const miniDict: Array<[RegExp, Record<TargetLang, string>]> = [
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
      result = result.replace(regex, map[targetLang])
    }
  }
  return clampWords(result, 14)
}

/**
 * Routes AI triage through the PulseG2 backend (`/api/ai/triage`) so no API keys ever exist
 * in the browser bundle, falling back seamlessly to instant local heuristics when offline.
 */
export async function triageWithAi(
  rawText: string,
  settings: AppSettings,
  handle = '@contact',
  backendOnline = true,
): Promise<AiTriageResult> {
  const fallback = heuristicTriage(
    rawText,
    settings.targetLang,
    settings.quickReplies,
    handle,
    settings.vipHandles,
  )

  if (!backendOnline) return fallback

  try {
    const res = await triageViaBackend(
      {
        rawText,
        targetLang: settings.targetLang,
        quickReplies: settings.quickReplies,
        handle,
        vipHandles: settings.vipHandles,
        aiProvider: settings.aiProvider,
        aiModel: settings.aiModel,
      },
      settings.backendUrl,
    )
    if (res.ok && res.result) {
      return {
        ...res.result,
        actionIntent: res.result.actionIntent ?? fallback.actionIntent,
        engine: res.engine,
      }
    }
  } catch {
    // Graceful zero-key fallback if backend is unavailable
  }

  return fallback
}
