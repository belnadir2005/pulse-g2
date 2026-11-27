export type HudMode = 'INBOX' | 'TRANSLATE' | 'CUES' | 'QUIET'

export type TargetLang = 'EN' | 'FR' | 'ES' | 'AR'

export type PriorityLevel = 'URGENT' | 'WORK' | 'INFO'

export type AiProvider = 'heuristic' | 'gemini' | 'openrouter'

export type ActionIntentKind = 'MEETING' | 'DEADLINE' | 'LOCATION' | 'TASK'

export interface ActionIntent {
  kind: ActionIntentKind
  chipLabel: string
  replyText: string
  cueTitle: string
  cueLine1: string
  cueLine2: string
}

export interface TelegramMessageItem {
  id: string
  updateId?: number
  chatId: number | string
  sender: string
  handle: string
  rawText: string
  sourceLang: string
  summary12w: string
  translatedText: string
  priority: PriorityLevel
  isVip?: boolean
  smartReplies: [string, string, string]
  actionIntent?: ActionIntent | null
  actionExecuted?: boolean
  timestamp: number
  repliedWith?: string
}

export interface CueCard {
  id: string
  title: string
  line1: string
  line2: string
  done: boolean
  source?: 'manual' | 'action' | 'voice' | 'telegram-cmd'
}

export interface VoiceDraft {
  targetMsgId: string
  targetHandle: string
  transcript: string
  replyText: string
  backTranslation?: string
  translatedText: string
  detectedLang: string
  replyLang: string
  engine: string
}

export interface PendingUndoSend {
  id: string
  messageId: string
  targetHandle: string
  replyText: string
  isActionIntent: boolean
  actionCueTitle?: string
  actionSummary?: string
  timeoutBehavior: 'cancel' | 'send'
  remainingMs: number
  totalMs: number
}

export interface BackendStatus {
  online: boolean
  baseUrl: string
  hasTelegramToken: boolean
  telegramTokenMask: string
  telegramSource: 'env' | 'runtime' | 'none'
  aiProvider: AiProvider
  hasAiKey: boolean
  aiKeyMask: string
  aiSource: 'env' | 'runtime' | 'none'
  aiModel: string
  sttEngine: string
}

export interface TelegramCommandEvent {
  updateId?: number
  chatId: number | string
  sender: string
  handle: string
  rawText: string
  command: 'brief' | 'shield' | 'cue' | 'vip' | 'help'
  arg?: string
  state?: 'on' | 'off' | 'toggle'
  text?: string
  timestamp?: number
}

export interface AppSettings {
  defaultChatId: string
  aiProvider: AiProvider
  aiModel: string
  targetLang: TargetLang
  quickReplies: [string, string, string]
  lvglSafeAscii: boolean
  vipOnlyInQuiet: boolean
  autoSendOnTimeout: boolean
  vipHandles: string[]
  backendUrl: string
  relaySecret: string
}

export interface HudFrame {
  header: string
  body: string
  footer: string
  mode: HudMode
  replyDrawerOpen: boolean
  micActive: boolean
  audioRms: number
}

export interface TelemetryEntry {
  id: number
  time: string
  kind: 'bridge' | 'telegram' | 'ai' | 'input' | 'audio' | 'backend'
  detail: string
}
