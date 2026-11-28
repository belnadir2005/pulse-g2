import {
  AudioInputSource,
  CreateStartUpPageContainer,
  EvenAppBridge,
  EventSourceType,
  MenuContainerProperty,
  MenuItemProperty,
  OsEventTypeList,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  validateEvenHubPageContainer,
  waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import {
  buildHudFrame,
  computePcmRms,
  enforceMenuLabel,
  eventTypeOf,
  getDrawerOptionsForMessage,
} from './formatter'
import {
  concatPcmChunks,
  encodePcm16ToWav,
  G2_SAMPLE_RATE,
  synthesizeDemoPcm16,
  uint8ToBase64,
} from '../audio/pcmWav'
import { startBrowserPcmMic, type BrowserMicHandle } from '../audio/browserMic'
import { heuristicTriage, heuristicTranslatePhrase, triageWithAi } from '../services/ai'
import {
  fetchBackendConfig,
  fetchBackendHealth,
  isStaticDemoHost,
  pollTelegramViaBackend,
  resolveApiBaseUrl,
  saveBackendConfig,
  sendTelegramViaBackend,
  setActiveRelaySecret,
  testAiViaBackend,
  testTelegramViaBackend,
  transcribeVoiceViaBackend,
} from '../services/backend'
import { JUDGE_DEMO_MESSAGES, parseLocalTelegramCommand } from '../services/telegram'
import type {
  AppSettings,
  BackendStatus,
  CueCard,
  HudFrame,
  HudMode,
  PendingUndoSend,
  TargetLang,
  TelegramCommandEvent,
  TelegramMessageItem,
  TelemetryEntry,
  VoiceDraft,
} from '../types'

const STORAGE_KEY = 'pulseg2_settings_v2'
const CUES_STORAGE_KEY = 'pulseg2_cues_v2'
const LANG_CYCLE: TargetLang[] = ['EN', 'FR', 'ES', 'AR']
const MAX_PCM_BYTES = G2_SAMPLE_RATE * 2 * 20 // 20 seconds max @ 16kHz 16-bit mono

export const MENU_IDS = {
  MODE_INBOX: 1,
  MODE_TRANSLATE: 2,
  MODE_CUES: 3,
  MODE_QUIET: 4,
  CYCLE_LANG: 5,
  PIN_TO_CUE: 6,
} as const

export const DEFAULT_SETTINGS: AppSettings = {
  defaultChatId: '',
  aiProvider: 'heuristic',
  aiModel: 'gemini-3-flash-preview',
  targetLang: 'EN',
  quickReplies: ['On it - 2 mins', 'Approved, ship it', 'In class, call at 13:00'],
  lvglSafeAscii: true,
  vipOnlyInQuiet: true,
  autoSendOnTimeout: false,
  vipHandles: ['@elena_cto'],
  backendUrl: '',
  relaySecret: '',
}

export const DEFAULT_CUES: CueCard[] = [
  {
    id: 'cue-1',
    title: 'Demo Day Pitch (1/3)',
    line1: 'Problem: Phone checks break eyes-up flow.',
    line2: 'PulseG2: 12w AI + 1-tap actions + 16kHz voice.',
    done: false,
    source: 'manual',
  },
  {
    id: 'cue-2',
    title: 'Even G2 SDK 0.0.16 (2/3)',
    line1: '3-zone 576x288 LVGL + EventSource L/R/Ring.',
    line2: 'Zero-value click guard + 120ms BLE queue.',
    done: false,
    source: 'manual',
  },
  {
    id: 'cue-3',
    title: 'Telegram Bot Commands (3/3)',
    line1: '/brief, /shield on|off, /cue <note>, /vip @user',
    line2: 'Backend proxy keeps API keys off client bundle.',
    done: false,
    source: 'manual',
  },
]

export type ControllerListener = () => void

function sourceLabel(src?: EventSourceType): string {
  if (src === EventSourceType.TOUCH_EVENT_FROM_GLASSES_L) return 'GLASSES_L'
  if (src === EventSourceType.TOUCH_EVENT_FROM_RING) return 'RING'
  if (src === EventSourceType.TOUCH_EVENT_FROM_GLASSES_R) return 'GLASSES_R'
  return 'DEFAULT'
}

export class PulseG2Controller {
  private bridge: EvenAppBridge | null = null
  private nativeConnected = false
  private bridgeConnecting = false
  private unsubscribeHub: (() => void) | null = null
  private unsubscribeStatus: (() => void) | null = null
  private lateBridgeListener: (() => void) | null = null

  private backendStatus: BackendStatus = {
    online: false,
    baseUrl: resolveApiBaseUrl(''),
    hasTelegramToken: false,
    telegramTokenMask: '',
    telegramSource: 'none',
    aiProvider: 'heuristic',
    hasAiKey: false,
    aiKeyMask: '',
    aiSource: 'none',
    aiModel: 'gemini-3-flash-preview',
    sttEngine: 'web-speech-fallback',
  }

  private settings: AppSettings = { ...DEFAULT_SETTINGS, vipHandles: [...DEFAULT_SETTINGS.vipHandles] }
  private mode: HudMode = 'INBOX'
  private messages: TelegramMessageItem[] = []
  private selectedMsgIndex = 0
  private replyDrawerOpen = false
  private selectedReplyIndex = 0

  private cues: CueCard[] = DEFAULT_CUES.map(c => ({ ...c }))
  private selectedCueIndex = 0

  // 16 kHz Temple Mic PCM capture + STT state
  private micActive = false
  private micStartedAt = 0
  private micDurationMs = 0
  private micDurationTimer: number | null = null
  private audioRms = 0
  private pcmChunks: Uint8Array[] = []
  private pcmTotalBytes = 0
  private receivedSdkAudioFrames = false
  private browserMic: BrowserMicHandle | null = null
  private liveTranscript = ''
  private liveTranslated = ''
  private voiceProcessing = false
  private pendingVoiceDraft: VoiceDraft | null = null
  private pendingUndoSend: PendingUndoSend | null = null
  private undoTickTimer: number | null = null
  private lastSttEngine = 'Ready'

  private quietHeldCount = 0
  private statusFlash: string | null = null
  private flashTimer: number | null = null

  // Real-time instrumentation for judges (verified timings + 0-send cancel proof)
  private sendMessageCallCount = 0
  private cancelledSendCount = 0
  private lastTriageLatencyMs: number | null = null
  private lastAlertToSendMs: number | null = null

  private telegramConnected = false
  private telegramBotHandle = ''
  private telegramPollTimer: number | null = null
  private telegramOffset = 0
  private demoCursor = 0

  // 20s Judge Demo Sequence state
  private demoRunning = false
  private demoAbortToken = 0
  private demoStepLabel = ''

  private telemetry: TelemetryEntry[] = []
  private telemetrySeq = 1
  private listeners = new Set<ControllerListener>()

  // BLE render serialization + 120ms debounce
  private renderTimer: number | null = null
  private renderChain: Promise<void> = Promise.resolve()
  private lastSentHeader = ''
  private lastSentBody = ''
  private lastSentFooter = ''

  // Optional browser Web Speech API fallback when testing without glasses PCM mic
  private speechRec: any = null

  constructor() {
    this.loadLocalState()
    setActiveRelaySecret(this.settings.relaySecret || '')
    this.seedInitialDemoMessages()
  }

  public subscribe(listener: ControllerListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emitChange() {
    for (const fn of this.listeners) fn()
  }

  private log(kind: TelemetryEntry['kind'], detail: string) {
    const now = new Date()
    const time = now.toTimeString().slice(0, 8)
    this.telemetry.unshift({
      id: this.telemetrySeq++,
      time,
      kind,
      detail,
    })
    if (this.telemetry.length > 60) this.telemetry.length = 60
  }

  private getClockString(): string {
    return new Date().toTimeString().slice(0, 5)
  }

  public getSnapshot() {
    const frame = this.getCurrentFrame()
    return {
      nativeConnected: this.nativeConnected,
      backendStatus: { ...this.backendStatus },
      telegramConnected: this.telegramConnected,
      telegramBotHandle: this.telegramBotHandle,
      settings: {
        ...this.settings,
        quickReplies: [...this.settings.quickReplies] as [string, string, string],
        vipHandles: [...this.settings.vipHandles],
      },
      mode: this.mode,
      messages: [...this.messages],
      selectedMsgIndex: this.selectedMsgIndex,
      replyDrawerOpen: this.replyDrawerOpen,
      selectedReplyIndex: this.selectedReplyIndex,
      cues: [...this.cues],
      selectedCueIndex: this.selectedCueIndex,
      micActive: this.micActive,
      micDurationMs: this.micDurationMs,
      audioRms: this.audioRms,
      liveTranscript: this.liveTranscript,
      liveTranslated: this.liveTranslated,
      voiceProcessing: this.voiceProcessing,
      pendingVoiceDraft: this.pendingVoiceDraft ? { ...this.pendingVoiceDraft } : null,
      pendingUndoSend: this.pendingUndoSend ? { ...this.pendingUndoSend } : null,
      lastSttEngine: this.lastSttEngine,
      quietHeldCount: this.quietHeldCount,
      sendMessageCallCount: this.sendMessageCallCount,
      cancelledSendCount: this.cancelledSendCount,
      lastTriageLatencyMs: this.lastTriageLatencyMs,
      lastAlertToSendMs: this.lastAlertToSendMs,
      demoRunning: this.demoRunning,
      demoStepLabel: this.demoStepLabel,
      frame,
      telemetry: [...this.telemetry],
    }
  }

  public getCurrentFrame(): HudFrame {
    return buildHudFrame({
      mode: this.mode,
      messages: this.messages,
      selectedMsgIndex: this.selectedMsgIndex,
      replyDrawerOpen: this.replyDrawerOpen,
      selectedReplyIndex: this.selectedReplyIndex,
      cues: this.cues,
      selectedCueIndex: this.selectedCueIndex,
      targetLang: this.settings.targetLang,
      liveTranscript: this.liveTranscript,
      liveTranslated: this.liveTranslated,
      micActive: this.micActive,
      micDurationMs: this.micDurationMs,
      audioRms: this.audioRms,
      pendingVoiceDraft: this.pendingVoiceDraft,
      pendingUndoSend: this.pendingUndoSend,
      voiceProcessing: this.voiceProcessing,
      quietHeldCount: this.quietHeldCount,
      statusFlash: this.statusFlash,
      telegramConnected: this.telegramConnected,
      lvglSafeAscii: this.settings.lvglSafeAscii,
      clockStr: this.getClockString(),
    })
  }

  public buildStartupPayload(): CreateStartUpPageContainer {
    const frame = this.getCurrentFrame()

    const headerContainer = new TextContainerProperty({
      xPosition: 0,
      yPosition: 0,
      width: 576,
      height: 34,
      borderWidth: 0,
      borderColor: 0,
      paddingLength: 4,
      containerID: 1,
      containerName: 'hudHeader',
      zOrderIndex: 1,
      textColor: 2,
      content: frame.header,
      isEventCapture: 0,
    })

    const bodyContainer = new TextContainerProperty({
      xPosition: 0,
      yPosition: 36,
      width: 576,
      height: 210,
      borderWidth: 1,
      borderColor: 4,
      borderRadius: 4,
      paddingLength: 6,
      containerID: 2,
      containerName: 'hudBody',
      zOrderIndex: 2,
      textColor: 4,
      content: frame.body,
      isEventCapture: 1,
    })

    const footerContainer = new TextContainerProperty({
      xPosition: 0,
      yPosition: 250,
      width: 576,
      height: 38,
      borderWidth: 0,
      borderColor: 0,
      paddingLength: 4,
      containerID: 3,
      containerName: 'hudFooter',
      zOrderIndex: 3,
      textColor: 2,
      content: frame.footer,
      isEventCapture: 0,
    })

    const menuObject = new MenuContainerProperty({
      menuItems: [
        new MenuItemProperty({ itemID: MENU_IDS.MODE_INBOX, itemName: enforceMenuLabel('Inbox HUD') }),
        new MenuItemProperty({ itemID: MENU_IDS.MODE_TRANSLATE, itemName: enforceMenuLabel('Lens Translate') }),
        new MenuItemProperty({ itemID: MENU_IDS.MODE_CUES, itemName: enforceMenuLabel('Cue Cards') }),
        new MenuItemProperty({ itemID: MENU_IDS.MODE_QUIET, itemName: enforceMenuLabel('Quiet Shield') }),
        new MenuItemProperty({ itemID: MENU_IDS.CYCLE_LANG, itemName: enforceMenuLabel('Switch Language') }),
        new MenuItemProperty({ itemID: MENU_IDS.PIN_TO_CUE, itemName: enforceMenuLabel('Pin Msg to Cue') }),
      ],
    })

    return new CreateStartUpPageContainer({
      containerTotalNum: 3,
      textObject: [headerContainer, bodyContainer, footerContainer],
      menuObject,
    })
  }

  /**
   * Non-blocking startup: hydrates backend `.env` capabilities AND connects the EvenHub bridge
   * concurrently with strict timeouts so Companion UI stays 100% interactive at 0ms.
   */
  public async connectBridge(): Promise<void> {
    await Promise.allSettled([
      this.hydrateFromBackend(),
      this.attachEvenHubBridge(),
    ])
    this.emitChange()
  }

  public async hydrateFromBackend(): Promise<void> {
    const baseUrl = this.settings.backendUrl
    if (isStaticDemoHost(baseUrl)) {
      this.backendStatus = { ...this.backendStatus, online: false, baseUrl: '' }
      this.log('backend', 'Static Demo Mode Active — Click ▶ Run 20s Judge Demo Sequence.')
      this.emitChange()
      return
    }
    try {
      const health = await fetchBackendHealth(baseUrl)
      if (!health?.ok) throw new Error('Backend health returned not ok')

      const cfg = await fetchBackendConfig(baseUrl)
      this.backendStatus = {
        online: true,
        baseUrl: resolveApiBaseUrl(baseUrl) || 'same-origin (/api)',
        hasTelegramToken: cfg.hasTelegramToken,
        telegramTokenMask: cfg.telegramTokenMask,
        telegramSource: cfg.telegramSource,
        aiProvider: cfg.aiProvider,
        hasAiKey: cfg.hasAiKey,
        aiKeyMask: cfg.aiKeyMask,
        aiSource: cfg.aiSource,
        aiModel: cfg.aiModel,
        sttEngine: cfg.sttEngine,
      }

      this.settings.aiProvider = cfg.aiProvider
      this.settings.aiModel = cfg.aiModel || this.settings.aiModel
      if (cfg.defaultChatId && !this.settings.defaultChatId) {
        this.settings.defaultChatId = cfg.defaultChatId
      }
      if (Array.isArray(cfg.vipHandles) && cfg.vipHandles.length > 0) {
        this.settings.vipHandles = cfg.vipHandles
      }
      this.lastSttEngine = cfg.sttEngine

      this.log(
        'backend',
        `Backend online · TG:${cfg.hasTelegramToken ? cfg.telegramSource : 'demo'} · AI:${cfg.aiProvider}${cfg.hasAiKey ? ` (${cfg.aiSource})` : ''} · STT:${cfg.sttEngine}`,
      )

      // Auto-start Telegram polling immediately if `.env` / backend already has a token!
      if (cfg.hasTelegramToken && !this.telegramConnected) {
        void this.startTelegramLivePolling()
      }
    } catch {
      this.backendStatus = {
        ...this.backendStatus,
        online: false,
        baseUrl: resolveApiBaseUrl(baseUrl),
      }
      this.log('backend', 'Local backend offline — Zero-Key Browser Demo Mode active.')
    }
    this.emitChange()
  }

  private async attachEvenHubBridge(): Promise<void> {
    if (this.nativeConnected || this.bridgeConnecting) return
    this.bridgeConnecting = true

    try {
      const bridge = await Promise.race([
        waitForEvenAppBridge(),
        new Promise<null>(resolve => window.setTimeout(() => resolve(null), 1200)),
      ])

      if (!bridge) {
        this.nativeConnected = false
        this.log('bridge', 'Web Mirror active (Even WebView host not detected within 1.2s).')
        // Passive listener so a late-attaching native host still connects without blocking UI
        if (!this.lateBridgeListener) {
          const onReady = () => {
            window.removeEventListener('evenAppBridgeReady', onReady)
            this.lateBridgeListener = null
            void this.attachEvenHubBridge()
          }
          window.addEventListener('evenAppBridgeReady', onReady)
          this.lateBridgeListener = () => window.removeEventListener('evenAppBridgeReady', onReady)
        }
        return
      }

      const payload = this.buildStartupPayload()
      const validation = validateEvenHubPageContainer(payload)
      if (!validation.valid) {
        this.log('bridge', `Container validation error: ${validation.code} - ${validation.message}`)
        return
      }

      const res = await Promise.race([
        bridge.createStartUpPageContainer(payload),
        new Promise<null>(resolve => window.setTimeout(() => resolve(null), 2500)),
      ])

      if (res === StartUpPageCreateResult.success) {
        this.bridge = bridge
        this.nativeConnected = true
        const frame = this.getCurrentFrame()
        this.lastSentHeader = frame.header
        this.lastSentBody = frame.body
        this.lastSentFooter = frame.footer
        this.log('bridge', 'Even G2 startup page created (3 zones + 6 OS menu actions).')

        this.unsubscribeHub?.()
        this.unsubscribeStatus?.()
        this.unsubscribeHub = bridge.onEvenHubEvent(ev => this.handleEvenHubEvent(ev))
        this.unsubscribeStatus = bridge.onDeviceStatusChanged(st => {
          this.log('bridge', `G2 status: ${st.connectType} (battery ${st.batteryLevel ?? '--'}%)`)
          this.emitChange()
        })

        // Sync non-secret preferences from Even App host storage if available
        try {
          const savedHost = await Promise.race([
            bridge.getLocalStorage(STORAGE_KEY),
            new Promise<string>(resolve => window.setTimeout(() => resolve(''), 800)),
          ])
          if (savedHost) {
            this.applyParsedSettings(JSON.parse(savedHost))
          }
        } catch {
          // Optional in simulator
        }
      } else {
        this.nativeConnected = false
        this.log('bridge', `Startup container did not succeed (${String(res)}); Web Mirror active.`)
      }
    } catch (err) {
      this.nativeConnected = false
      const msg = err instanceof Error ? err.message : String(err)
      this.log('bridge', `Web Mirror active (${msg}).`)
    } finally {
      this.bridgeConnecting = false
      this.emitChange()
    }
  }

  public handleEvenHubEvent(event: {
    sysEvent?: { eventType?: OsEventTypeList; eventSource?: EventSourceType }
    textEvent?: { eventType?: OsEventTypeList }
    audioEvent?: { audioPcm?: Uint8Array }
    menuItemClickEvent?: { itemID?: number }
  }) {
    // 1. Real 16 kHz Mono PCM Audio Stream from G2 Temple Mic / Simulator
    const pcm = event.audioEvent?.audioPcm
    if (pcm && pcm.byteLength > 0) {
      this.audioRms = computePcmRms(pcm)
      if (this.micActive && this.pcmTotalBytes < MAX_PCM_BYTES) {
        if (!this.receivedSdkAudioFrames) {
          // Prefer authentic G2/simulator audioEvent stream; stop duplicate browser mic if active
          this.receivedSdkAudioFrames = true
          this.pcmChunks = []
          this.pcmTotalBytes = 0
          this.browserMic?.stop()
          this.browserMic = null
          this.log('audio', 'Receiving live 16 kHz PCM audioEvent stream from Even G2 / Simulator.')
        }
        const copy = new Uint8Array(pcm.byteLength)
        copy.set(pcm)
        this.pcmChunks.push(copy)
        this.pcmTotalBytes += copy.byteLength
        this.micDurationMs = Math.round((this.pcmTotalBytes / (G2_SAMPLE_RATE * 2)) * 1000)
      }
      this.emitChange()
      this.scheduleGlassesRender()
    }

    // 2. Native OS contextual menu selection (SDK 0.0.16 MenuContainerProperty)
    if (event.menuItemClickEvent?.itemID) {
      this.handleMenuAction(event.menuItemClickEvent.itemID)
      return
    }

    // 3. Resolve sysEvent and textEvent safely (CLICK_EVENT = 0 is omitted on wire!)
    const sysType = eventTypeOf(event.sysEvent)
    const textType = eventTypeOf(event.textEvent)
    const eventSource = event.sysEvent?.eventSource
    const isLeftTemple = eventSource === EventSourceType.TOUCH_EVENT_FROM_GLASSES_L

    // Mandatory root-level Even OS exit gesture: DOUBLE_CLICK_EVENT (3) checked BEFORE CLICK_EVENT (0)
    if (sysType === OsEventTypeList.DOUBLE_CLICK_EVENT || textType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      this.log('input', `Double-tap (${sourceLabel(eventSource)}) -> Even OS exit dialog.`)
      if (this.bridge && this.nativeConnected) {
        void this.bridge.shutDownPageContainer(1)
      }
      this.flashStatus('Exit requested on G2.\nConfirm on glasses or tap to stay.')
      return
    }

    if (sysType === OsEventTypeList.SYSTEM_EXIT_EVENT || sysType === OsEventTypeList.ABNORMAL_EXIT_EVENT) {
      this.cleanup()
      return
    }

    // Long-press push-to-talk (9 = start, 10 = release)
    if (sysType === OsEventTypeList.LONG_PRESS_EVENT || textType === OsEventTypeList.LONG_PRESS_EVENT) {
      if (isLeftTemple) {
        this.mode = 'TRANSLATE'
        this.log('input', 'L-Temple Long Press -> Live Lens Interpreter voice capture.')
      } else {
        this.log('input', `Long Press (${sourceLabel(eventSource)}) -> Start 16 kHz temple mic.`)
      }
      void this.startVoiceCapture()
      return
    }
    if (sysType === OsEventTypeList.LONG_PRESS_RELEASE_EVENT || textType === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) {
      this.log('input', `Long Press Release (${sourceLabel(eventSource)}) -> Processing WAV via /api/stt.`)
      void this.finishVoiceCapture()
      return
    }

    // Scroll gestures (1 = up/top, 2 = down/bottom) checked BEFORE fallback CLICK_EVENT (0)
    if (textType === OsEventTypeList.SCROLL_TOP_EVENT || sysType === OsEventTypeList.SCROLL_TOP_EVENT) {
      if (isLeftTemple) {
        this.cycleTargetLang(-1)
        return
      }
      this.handleScroll(-1)
      return
    }
    if (textType === OsEventTypeList.SCROLL_BOTTOM_EVENT || sysType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
      if (isLeftTemple) {
        this.cycleTargetLang(1)
        return
      }
      this.handleScroll(1)
      return
    }

    // Single tap fallback checked LAST
    if (sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT) {
      if (isLeftTemple) {
        this.toggleQuietShield('GLASSES_L tap')
        return
      }
      void this.handleSingleTap(sourceLabel(eventSource))
    }
  }

  public toggleQuietShield(origin = 'Control') {
    this.clearFlash()
    this.replyDrawerOpen = false
    this.pendingVoiceDraft = null
    if (this.mode === 'QUIET') {
      this.mode = 'INBOX'
      this.log('input', `${origin} -> Quiet Commute Shield OFF (Inbox active).`)
      this.flashStatus('QUIET SHIELD OFF\nBack to live Priority Inbox.', 1200)
    } else {
      this.mode = 'QUIET'
      this.log('input', `${origin} -> Quiet Commute Shield ON.`)
      this.syncAll()
    }
  }

  public cycleTargetLang(delta: -1 | 1 = 1) {
    const nextIdx = (LANG_CYCLE.indexOf(this.settings.targetLang) + delta + LANG_CYCLE.length) % LANG_CYCLE.length
    this.setTargetLang(LANG_CYCLE[nextIdx])
    this.flashStatus(`Target Lens Language -> [${this.settings.targetLang}]`, 1200)
  }

  public handleMenuAction(itemId: number) {
    this.replyDrawerOpen = false
    this.pendingVoiceDraft = null
    this.clearFlash()
    switch (itemId) {
      case MENU_IDS.MODE_INBOX:
        this.mode = 'INBOX'
        this.log('input', 'OS Menu -> INBOX HUD.')
        break
      case MENU_IDS.MODE_TRANSLATE:
        this.mode = 'TRANSLATE'
        this.log('input', 'OS Menu -> LENS TRANSLATE.')
        break
      case MENU_IDS.MODE_CUES:
        this.mode = 'CUES'
        this.log('input', 'OS Menu -> CUE CARDS.')
        break
      case MENU_IDS.MODE_QUIET:
        this.mode = 'QUIET'
        this.log('input', 'OS Menu -> QUIET COMMUTE SHIELD.')
        break
      case MENU_IDS.CYCLE_LANG:
        this.cycleTargetLang(1)
        return
      case MENU_IDS.PIN_TO_CUE:
        this.pinActiveMessageToCue()
        return
      default:
        break
    }
    this.syncAll()
  }

  public setMode(mode: HudMode) {
    this.mode = mode
    this.replyDrawerOpen = false
    this.pendingVoiceDraft = null
    this.clearFlash()
    this.log('input', `Mode -> ${mode}`)
    this.syncAll()
  }

  public setTargetLang(lang: TargetLang) {
    this.settings.targetLang = lang
    this.messages = this.messages.map(m => {
      const triaged = heuristicTriage(m.rawText, lang, this.settings.quickReplies, m.handle, this.settings.vipHandles)
      return {
        ...m,
        translatedText: triaged.translatedText,
      }
    })
    if (this.liveTranscript) {
      this.liveTranslated = heuristicTranslatePhrase(this.liveTranscript, lang)
    }
    this.saveLocalState()
    this.log('ai', `Lens target language -> ${lang}.`)
    this.syncAll()
  }

  public handleScroll(delta: -1 | 1) {
    this.clearFlash()

    // 3-Second Hardware Undo Guard: Scroll IMMEDIATELY cancels outbound Telegram send!
    if (this.pendingUndoSend) {
      this.cancelPendingUndoSend()
      return
    }

    // Scroll safely cancels a pending Voice Reply draft (never accidental blind send!)
    if (this.pendingVoiceDraft) {
      this.log('audio', `Voice draft cancelled ("${this.pendingVoiceDraft.replyText}").`)
      this.pendingVoiceDraft = null
      this.flashStatus('Voice draft cancelled.\nNothing was sent to Telegram.', 1300)
      return
    }

    if (this.mode === 'INBOX') {
      if (this.replyDrawerOpen && this.messages[this.selectedMsgIndex]) {
        const opts = getDrawerOptionsForMessage(this.messages[this.selectedMsgIndex])
        this.selectedReplyIndex = (this.selectedReplyIndex + delta + opts.length) % opts.length
        this.log('input', `Scroll -> Option ${this.selectedReplyIndex + 1}/${opts.length}: ${opts[this.selectedReplyIndex].label}`)
      } else if (this.messages.length > 0) {
        this.selectedMsgIndex = (this.selectedMsgIndex + delta + this.messages.length) % this.messages.length
        this.log('input', `Scroll -> Message ${this.selectedMsgIndex + 1}/${this.messages.length}`)
      }
    } else if (this.mode === 'TRANSLATE') {
      this.cycleTargetLang(delta)
      return
    } else if (this.mode === 'CUES' && this.cues.length > 0) {
      this.selectedCueIndex = (this.selectedCueIndex + delta + this.cues.length) % this.cues.length
      this.log('input', `Scroll -> Cue ${this.selectedCueIndex + 1}/${this.cues.length}`)
    }
    this.syncAll()
  }

  public async handleSingleTap(source = 'TAP'): Promise<void> {
    // 3-Second Hardware Undo Guard: Tap again to SEND NOW immediately (0ms wait)!
    if (this.pendingUndoSend) {
      this.log('input', `${source} -> Confirmed SEND NOW (bypassing remaining undo timer).`)
      await this.commitPendingUndoSend()
      return
    }

    if (this.statusFlash) {
      this.clearFlash()
      this.syncAll()
      return
    }

    // 1-Tap Confirm for Voice Reply Draft -> ALWAYS Default-NO unless autoSendOnTimeout is enabled!
    if (this.pendingVoiceDraft) {
      const draft = this.pendingVoiceDraft
      this.pendingVoiceDraft = null
      const summary = draft.replyLang !== draft.detectedLang
        ? `EN meaning: ${draft.backTranslation || draft.transcript}`
        : undefined
      this.log('audio', `${source} -> Voice draft armed for Default-NO confirm gate.`)
      this.queueReplyWithUndo(draft.targetMsgId, draft.replyText, 4000, {
        forceDefaultNo: !this.settings.autoSendOnTimeout,
        actionSummary: summary,
      })
      return
    }

    if (this.micActive) {
      await this.finishVoiceCapture()
      return
    }

    if (this.mode === 'INBOX') {
      if (this.messages.length === 0) return
      const msg = this.messages[this.selectedMsgIndex]
      if (!this.replyDrawerOpen) {
        this.replyDrawerOpen = true
        this.selectedReplyIndex = 0
        this.log('input', `${source} -> Opened 1-Tap Action & Smart Reply drawer.`)
        this.syncAll()
        return
      }
      const opts = getDrawerOptionsForMessage(msg)
      const chosen = opts[this.selectedReplyIndex] ?? opts[0]
      if (!chosen) return
      if (chosen.kind === 'action' && msg.actionIntent) {
        this.queueActionWithUndo(msg.id)
      } else {
        this.queueReplyWithUndo(msg.id, chosen.replyText)
      }
      return
    }

    if (this.mode === 'TRANSLATE') {
      const activeMsg = this.messages[this.selectedMsgIndex] ?? this.messages[0]
      const outbound = this.liveTranslated || activeMsg?.translatedText
      if (activeMsg && outbound) {
        this.pendingVoiceDraft = {
          targetMsgId: activeMsg.id,
          targetHandle: activeMsg.handle,
          transcript: this.liveTranscript || activeMsg.rawText,
          replyText: outbound,
          translatedText: outbound,
          detectedLang: this.settings.targetLang,
          replyLang: this.settings.targetLang,
          engine: 'lens-translate',
        }
        this.log('input', 'Tap -> Staged translated line for 1-tap Telegram confirmation.')
        this.syncAll()
      } else {
        this.flashStatus(`Lens Interpreter [${this.settings.targetLang}] ready.\nHold temple mic to speak.`, 1500)
      }
      return
    }

    if (this.mode === 'CUES') {
      if (this.cues.length === 0) return
      const current = this.cues[this.selectedCueIndex]
      current.done = !current.done
      this.log('input', `Tap -> Cue "${current.title}" marked ${current.done ? 'DONE' : 'ACTIVE'}.`)
      if (current.done && this.cues.length > 1) {
        this.selectedCueIndex = (this.selectedCueIndex + 1) % this.cues.length
      }
      this.saveLocalState()
      this.syncAll()
      return
    }

    if (this.mode === 'QUIET') {
      this.mode = 'INBOX'
      this.log('input', 'Tap -> Exited Quiet Commute Shield to Priority Inbox.')
      this.syncAll()
    }
  }

  /**
   * Hardware Safety Gate (Default-NO by default, or optional 3s Auto-Send Undo Window):
   * - Default-NO (`timeoutBehavior: 'cancel'`): Tap = SEND NOW, Scroll or Timeout = CANCEL (0 bytes sent!).
   * - Undo Window (`timeoutBehavior: 'send'`, opt-in): Scroll = UNDO (0 bytes sent), Tap = SEND NOW, Timeout = send.
   */
  public queueActionWithUndo(messageId: string, windowMs = 4000) {
    const msg = this.messages.find(m => m.id === messageId)
    if (!msg?.actionIntent) return
    this.startUndoCountdown({
      messageId: msg.id,
      targetHandle: msg.handle,
      replyText: msg.actionIntent.replyText,
      isActionIntent: true,
      actionCueTitle: msg.actionIntent.cueTitle,
      actionSummary: `${msg.actionIntent.kind}: ${msg.actionIntent.chipLabel}`,
      timeoutBehavior: this.settings.autoSendOnTimeout ? 'send' : 'cancel',
      windowMs,
    })
  }

  public queueReplyWithUndo(
    messageId: string,
    replyText: string,
    windowMs = 3000,
    opts?: { forceDefaultNo?: boolean; actionSummary?: string },
  ) {
    const msg = this.messages.find(m => m.id === messageId)
    if (!msg) return
    const behavior: 'cancel' | 'send' = opts?.forceDefaultNo || !this.settings.autoSendOnTimeout
      ? 'cancel'
      : 'send'
    this.startUndoCountdown({
      messageId: msg.id,
      targetHandle: msg.handle,
      replyText,
      isActionIntent: false,
      actionSummary: opts?.actionSummary,
      timeoutBehavior: behavior,
      windowMs,
    })
  }

  private startUndoCountdown(params: {
    messageId: string
    targetHandle: string
    replyText: string
    isActionIntent: boolean
    actionCueTitle?: string
    actionSummary?: string
    timeoutBehavior: 'cancel' | 'send'
    windowMs: number
  }) {
    this.clearUndoTimer()
    this.replyDrawerOpen = false
    this.clearFlash()
    const totalMs = Math.max(400, params.windowMs)
    const startedAt = Date.now()
    this.pendingUndoSend = {
      id: 'undo-' + startedAt,
      messageId: params.messageId,
      targetHandle: params.targetHandle,
      replyText: params.replyText,
      isActionIntent: params.isActionIntent,
      actionCueTitle: params.actionCueTitle,
      actionSummary: params.actionSummary,
      timeoutBehavior: params.timeoutBehavior,
      remainingMs: totalMs,
      totalMs,
    }
    this.log(
      'input',
      params.timeoutBehavior === 'cancel'
        ? `Default-NO Safety Gate armed (${(totalMs / 1000).toFixed(0)}s) for ${params.targetHandle} — Tap to SEND, Scroll/Wait = 0 bytes sent.`
        : `Undo Window armed (${(totalMs / 1000).toFixed(0)}s) for ${params.targetHandle} — Scroll = UNDO (0 bytes sent), Tap = SEND NOW.`,
    )
    this.syncAll()

    this.undoTickTimer = window.setInterval(() => {
      if (!this.pendingUndoSend) {
        this.clearUndoTimer()
        return
      }
      const elapsed = Date.now() - startedAt
      const remaining = Math.max(0, totalMs - elapsed)
      if (remaining <= 0) {
        if (this.pendingUndoSend.timeoutBehavior === 'cancel') {
          this.cancelPendingUndoSend('Timed out (Default-NO)')
        } else {
          void this.commitPendingUndoSend()
        }
      } else {
        this.pendingUndoSend = { ...this.pendingUndoSend, remainingMs: remaining }
        this.syncAll()
      }
    }, 200)
  }

  private clearUndoTimer() {
    if (this.undoTickTimer !== null) {
      window.clearInterval(this.undoTickTimer)
      this.undoTickTimer = null
    }
  }

  public cancelPendingUndoSend(reason = 'Hardware Scroll UNDO') {
    if (!this.pendingUndoSend) return
    const cancelled = this.pendingUndoSend
    this.clearUndoTimer()
    this.pendingUndoSend = null
    this.cancelledSendCount++
    this.log(
      'input',
      `${reason}: Cancelled outbound message to ${cancelled.targetHandle} (0 bytes sent | sendMessage calls: ${this.sendMessageCallCount}).`,
    )
    this.flashStatus(
      `CANCELLED SAFELY (0 BYTES SENT)\n${reason} -> nothing sent to ${cancelled.targetHandle}.`,
      1700,
    )
  }

  public async commitPendingUndoSend(): Promise<void> {
    if (!this.pendingUndoSend) return
    const pending = this.pendingUndoSend
    this.clearUndoTimer()
    this.pendingUndoSend = null
    if (pending.isActionIntent) {
      await this.executeActionIntent(pending.messageId)
    } else {
      await this.dispatchReplyToMessage(pending.messageId, pending.replyText)
    }
  }

  /**
   * 1-Tap Action-Intent Execution:
   * BOTH dispatches the structured Telegram confirmation reply AND pins the Cue Card onto G2!
   */
  public async executeActionIntent(messageId: string): Promise<void> {
    const idx = this.messages.findIndex(m => m.id === messageId)
    if (idx === -1) return
    const msg = this.messages[idx]
    const intent = msg.actionIntent
    if (!intent) return

    this.replyDrawerOpen = false
    msg.actionExecuted = true

    this.addCueCard(intent.cueTitle, intent.cueLine1, intent.cueLine2, 'action')
    await this.dispatchReplyToMessage(
      msg.id,
      intent.replyText,
      `SENT + PINNED CUE: ${intent.cueTitle}\n"${intent.replyText}"`,
    )
    this.log('ai', `Executed 1-tap action [${intent.chipLabel}] -> replied & pinned cue "${intent.cueTitle}".`)
  }

  public async dispatchReplyToMessage(
    messageId: string,
    replyText: string,
    customFlash?: string,
  ): Promise<void> {
    const idx = this.messages.findIndex(m => m.id === messageId)
    if (idx === -1) return
    const target = this.messages[idx]
    this.replyDrawerOpen = false

    const rawChatId = String(target.chatId || '').trim()
    const defaultChatId = this.settings.defaultChatId.trim()
    const targetChatId = (!rawChatId || rawChatId.startsWith('demo-')) ? defaultChatId : rawChatId
    const isRealChat = Boolean(targetChatId) && !targetChatId.startsWith('demo-')

    if (this.backendStatus.online && this.telegramConnected && isRealChat) {
      try {
        const res = await sendTelegramViaBackend(targetChatId, replyText, this.settings.backendUrl)
        if (!res.ok) throw new Error(res.error || 'Telegram sendMessage failed')
        target.repliedWith = replyText
        this.sendMessageCallCount++
        this.lastAlertToSendMs = Math.max(100, Date.now() - target.timestamp)
        const secStr = (this.lastAlertToSendMs / 1000).toFixed(1)
        this.log(
          'telegram',
          `Sent live Telegram reply #${this.sendMessageCallCount} (${secStr}s alert->sent) to ${target.handle}: "${replyText}"`,
        )
        this.flashStatus(customFlash || `SENT TO TELEGRAM (${target.handle})\n"${replyText}"`, 1800)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        this.log('telegram', `Telegram send error: ${msg}`)
        this.flashStatus(`TG SEND FAILED\n${msg.slice(0, 64)}`, 2200)
      }
      return
    }

    target.repliedWith = replyText
    this.sendMessageCallCount++
    this.lastAlertToSendMs = Math.max(100, Date.now() - target.timestamp)
    const secStr = (this.lastAlertToSendMs / 1000).toFixed(1)
    this.log('telegram', `[Demo] Sent reply #${this.sendMessageCallCount} (${secStr}s alert->sent) to ${target.handle}: "${replyText}"`)
    this.flashStatus(customFlash || `SENT TO ${target.handle}\n"${replyText}"`, 1600)
  }

  public async startVoiceCapture(): Promise<void> {
    if (this.micActive) return
    this.micActive = true
    this.pendingVoiceDraft = null
    this.voiceProcessing = false
    this.micStartedAt = Date.now()
    this.micDurationMs = 0
    this.pcmChunks = []
    this.pcmTotalBytes = 0
    this.receivedSdkAudioFrames = false
    this.audioRms = 12
    this.liveTranscript = ''
    this.liveTranslated = ''
    this.clearFlash()
    this.log('audio', `Started 16 kHz mic capture (workflow: ${this.mode}) — speak now, then release/click to transcribe.`)

    if (this.micDurationTimer !== null) window.clearInterval(this.micDurationTimer)
    this.micDurationTimer = window.setInterval(() => {
      if (this.micActive && this.pcmTotalBytes === 0) {
        this.micDurationMs = Date.now() - this.micStartedAt
        this.emitChange()
      }
    }, 200)

    if (this.bridge && this.nativeConnected) {
      try {
        await this.bridge.audioControl(true, AudioInputSource.Glasses)
      } catch {
        // Ignore if host audio device unavailable
      }
    }

    // Real PC/WebView2 16 kHz PCM mic capture so recording works seamlessly in desktop simulator & browser!
    startBrowserPcmMic((pcmChunk, rms) => {
      if (!this.micActive || this.receivedSdkAudioFrames) return
      if (this.pcmTotalBytes >= MAX_PCM_BYTES) return
      this.pcmChunks.push(pcmChunk)
      this.pcmTotalBytes += pcmChunk.byteLength
      this.audioRms = rms
      this.micDurationMs = Math.round((this.pcmTotalBytes / (G2_SAMPLE_RATE * 2)) * 1000)
      this.emitChange()
      this.scheduleGlassesRender()
    })
      .then(handle => {
        if (!this.micActive || this.receivedSdkAudioFrames) {
          handle?.stop()
          return
        }
        this.browserMic = handle
        if (handle) {
          this.log('audio', 'PC/WebView2 16 kHz PCM microphone active (streaming to RIFF/WAV -> /api/stt).')
        }
      })
      .catch(err => {
        const msg = err instanceof Error ? err.message : String(err)
        this.log('audio', `Browser mic unavailable (${msg}); using G2 audioEvent / Web Speech fallback.`)
      })

    // Parallel browser Web Speech API fallback when testing in Chrome without physical glasses mic
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (SpeechRec) {
      try {
        this.speechRec = new SpeechRec()
        this.speechRec.continuous = false
        this.speechRec.interimResults = true
        this.speechRec.lang = this.settings.targetLang === 'FR'
          ? 'fr-FR'
          : this.settings.targetLang === 'ES'
            ? 'es-ES'
            : this.settings.targetLang === 'AR'
              ? 'ar-SA'
              : 'en-US'
        this.speechRec.onresult = (ev: any) => {
          let text = ''
          for (let i = 0; i < ev.results.length; i++) {
            text += ev.results[i][0].transcript
          }
          if (text.trim()) {
            this.liveTranscript = text.trim()
            this.liveTranslated = heuristicTranslatePhrase(this.liveTranscript, this.settings.targetLang)
            this.syncAll()
          }
        }
        this.speechRec.start()
      } catch {
        this.speechRec = null
      }
    }

    this.syncAll()
  }

  public async finishVoiceCapture(injectedPhrase?: string, includeSyntheticPcm = false): Promise<void> {
    if (!this.micActive && !injectedPhrase) return
    this.micActive = false
    this.audioRms = 0

    if (this.micDurationTimer !== null) {
      window.clearInterval(this.micDurationTimer)
      this.micDurationTimer = null
    }
    if (this.browserMic) {
      this.browserMic.stop()
      this.browserMic = null
    }

    if (this.speechRec) {
      try {
        this.speechRec.stop()
      } catch {
        // Ignore
      }
      this.speechRec = null
    }

    if (this.bridge && this.nativeConnected) {
      try {
        await this.bridge.audioControl(false)
      } catch {
        // Ignore
      }
    }

    if (includeSyntheticPcm && this.pcmChunks.length === 0) {
      this.pcmChunks.push(synthesizeDemoPcm16(500))
    }

    const mergedPcm = concatPcmChunks(this.pcmChunks)
    this.pcmChunks = []
    this.pcmTotalBytes = 0

    let audioBase64 = ''
    if (mergedPcm.byteLength >= 320) {
      const wavBytes = encodePcm16ToWav(mergedPcm, G2_SAMPLE_RATE, 1)
      audioBase64 = uint8ToBase64(wavBytes)
      this.log('audio', `Encoded ${mergedPcm.byteLength} PCM bytes -> ${wavBytes.byteLength}B RIFF/WAV (16 kHz mono).`)
    }

    const workflow: 'reply' | 'translate' | 'cue' = this.mode === 'TRANSLATE'
      ? 'translate'
      : this.mode === 'CUES'
        ? 'cue'
        : 'reply'

    const activeMsg = this.messages[this.selectedMsgIndex]
    const browserTranscript = (injectedPhrase || this.liveTranscript || '').trim()
    const replyTargetLang = activeMsg && ['EN', 'FR', 'ES', 'AR'].includes(activeMsg.sourceLang)
      ? (activeMsg.sourceLang as TargetLang)
      : this.settings.targetLang

    this.voiceProcessing = true
    this.syncAll()

    let transcript = browserTranscript || 'On my way, confirmed for 17:30!'
    let detectedLang = 'EN'
    let replyLang: string = replyTargetLang
    let cleanReply = replyTargetLang !== 'EN'
      ? heuristicTranslatePhrase(transcript, replyTargetLang)
      : transcript
    let translatedText = heuristicTranslatePhrase(transcript, this.settings.targetLang)
    let cueTitle = `Voice Cue (${this.getClockString()})`
    let cueLine1 = transcript
    let cueLine2 = translatedText
    let engine = browserTranscript ? 'web-speech-local' : 'zero-key-voice'

    if (this.backendStatus.online) {
      try {
        const sttRes = await transcribeVoiceViaBackend(
          {
            audioBase64: audioBase64 || undefined,
            mimeType: 'audio/wav',
            browserTranscript: browserTranscript || undefined,
            targetLang: this.settings.targetLang,
            replyTargetLang,
            workflow,
            contextMessage: activeMsg?.rawText,
            activeSender: activeMsg?.handle,
          },
          this.settings.backendUrl,
        )
        if (sttRes.ok) {
          transcript = sttRes.transcript || transcript
          detectedLang = sttRes.detectedLang || detectedLang
          replyLang = sttRes.replyLang || replyTargetLang
          cleanReply = sttRes.cleanReply || cleanReply
          translatedText = sttRes.translatedText || translatedText
          cueTitle = sttRes.cueTitle || cueTitle
          cueLine1 = sttRes.cueLine1 || cueLine1
          cueLine2 = sttRes.cueLine2 || cueLine2
          engine = sttRes.engine || engine
        }
      } catch (err) {
        this.log('audio', `/api/stt fallback (${err instanceof Error ? err.message : String(err)}).`)
      }
    }

    this.voiceProcessing = false
    this.lastSttEngine = engine
    this.liveTranscript = transcript
    this.liveTranslated = translatedText

    this.log('audio', `STT [${engine}] (${workflow}, ${detectedLang}->${replyLang}): "${transcript}" -> "${cleanReply}"`)

    // Workflow 1: Voice Reply -> STAGED FOR 1-TAP CONFIRMATION (auto-matched to sender's language!)
    if (workflow === 'reply' && activeMsg) {
      this.pendingVoiceDraft = {
        targetMsgId: activeMsg.id,
        targetHandle: activeMsg.handle,
        transcript,
        replyText: cleanReply,
        backTranslation: detectedLang === 'EN' ? transcript : heuristicTranslatePhrase(transcript, 'EN'),
        translatedText,
        detectedLang,
        replyLang,
        engine,
      }
      this.log('audio', `Staged Voice Draft [${detectedLang}->${replyLang}] for ${activeMsg.handle} — awaiting 1-tap confirmation on G2.`)
      this.syncAll()
      return
    }

    // Workflow 3: Voice-to-Cue -> pins directly to Cue Cards
    if (workflow === 'cue') {
      this.addCueCard(cueTitle, cueLine1, cueLine2, 'voice')
      this.flashStatus(`VOICE CUE PINNED\n${cueTitle}: ${cueLine1}`, 1700)
      return
    }

    // Workflow 2: Live Lens Interpreter -> renders LVGL-safe translation directly on lens
    this.syncAll()
  }

  public cancelVoiceDraft() {
    if (!this.pendingVoiceDraft) return
    this.pendingVoiceDraft = null
    this.log('audio', 'Cancelled pending Voice Reply draft.')
    this.syncAll()
  }

  public pinActiveMessageToCue() {
    const msg = this.messages[this.selectedMsgIndex]
    if (!msg) {
      this.flashStatus('No active message to pin.', 1400)
      return
    }
    this.addCueCard(`From ${msg.handle}`, msg.summary12w, msg.translatedText, 'manual')
    this.mode = 'CUES'
    this.selectedCueIndex = 0
    this.log('input', `Pinned ${msg.handle} message into Cue Cards.`)
    this.flashStatus(`PINNED TO CUES\n${msg.summary12w}`, 1500)
  }

  public addCueCard(
    title: string,
    line1: string,
    line2: string,
    source: CueCard['source'] = 'manual',
  ) {
    this.cues.unshift({
      id: 'cue-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      title: title.trim() || 'Untitled Cue',
      line1: line1.trim() || '-',
      line2: line2.trim() || '-',
      done: false,
      source,
    })
    this.selectedCueIndex = 0
    this.saveLocalState()
    this.syncAll()
  }

  public deleteCueCard(id: string) {
    this.cues = this.cues.filter(c => c.id !== id)
    if (this.selectedCueIndex >= this.cues.length) {
      this.selectedCueIndex = Math.max(0, this.cues.length - 1)
    }
    this.saveLocalState()
    this.syncAll()
  }

  /**
   * Handles bidirectional Telegram bot commands (`/brief`, `/shield on|off`, `/cue <text>`, `/vip <@handle>`).
   * Security: Restricts remote HUD control strictly to the owner chat ID (from .env or first /start).
   */
  public async handleTelegramCommand(cmd: TelegramCommandEvent): Promise<string> {
    const incomingChat = String(cmd.chatId ?? '').trim()
    const isDemoChat = !incomingChat || incomingChat.startsWith('demo-')
    const ownerChat = this.settings.defaultChatId.trim()

    if (!isDemoChat) {
      if (!ownerChat && cmd.command === 'help') {
        // Lock owner chat ID on first /start or /help when none was configured
        this.settings.defaultChatId = incomingChat
        this.saveLocalState()
        this.log('telegram', `Locked Telegram command owner to chat ${incomingChat}.`)
      } else if (ownerChat && incomingChat !== ownerChat) {
        this.log('telegram', `Blocked unauthorized /${cmd.command} command from non-owner chat ${incomingChat}.`)
        return ''
      }
    }

    let replyToTelegram = ''

    if (cmd.command === 'brief') {
      const urgent = this.messages.filter(m => m.priority === 'URGENT' && !m.repliedWith)
      const top = urgent[0] || this.messages[0]
      const activeCues = this.cues.filter(c => !c.done).length
      const digest = [
        `PULSE BRIEF: ${urgent.length} urgent | ${this.messages.length} msgs | ${activeCues} cues`,
        top ? `TOP: ${top.sender} - ${top.summary12w}` : 'TOP: Inbox all clear!',
        `MODE: ${this.mode} | LANG: ${this.settings.targetLang}`,
      ].join('\n')
      this.flashStatus(digest, 3500)
      replyToTelegram = `PulseG2 HUD Digest:\n${digest}`
      this.log('telegram', `Bot command /brief -> pushed 3-line digest to G2 & Telegram.`)
    } else if (cmd.command === 'shield') {
      const nextQuiet = cmd.state === 'on' ? true : cmd.state === 'off' ? false : this.mode !== 'QUIET'
      this.mode = nextQuiet ? 'QUIET' : 'INBOX'
      this.replyDrawerOpen = false
      const statusText = nextQuiet
        ? 'Quiet Commute Shield ON. Only [!URGENT] & VIP alerts break through.'
        : 'Quiet Commute Shield OFF. Priority Inbox restored.'
      this.flashStatus(`REMOTE /shield ${nextQuiet ? 'ON' : 'OFF'}\n${statusText}`, 2200)
      replyToTelegram = `PulseG2: ${statusText}`
      this.log('telegram', `Bot command /shield -> ${nextQuiet ? 'QUIET ON' : 'QUIET OFF'}.`)
    } else if (cmd.command === 'cue') {
      const text = (cmd.text || '').trim()
      if (!text) {
        replyToTelegram = 'Usage: /cue <reminder text to pin to Even G2 glasses>'
      } else {
        const title = `TG /cue (${this.getClockString()})`
        this.addCueCard(title, text.slice(0, 64), `Synced from ${cmd.handle}`, 'telegram-cmd')
        this.mode = 'CUES'
        this.selectedCueIndex = 0
        this.flashStatus(`REMOTE /cue PINNED TO G2\n* ${text.slice(0, 64)}`, 2400)
        replyToTelegram = `Pinned to Even G2 Cue Cards: "${text}"`
        this.log('telegram', `Bot command /cue -> pinned "${text}" remotely to glasses.`)
      }
    } else if (cmd.command === 'vip') {
      const arg = (cmd.arg || '').trim()
      if (!arg || arg.toLowerCase() === 'list') {
        replyToTelegram = `PulseG2 VIP Priority Senders: ${this.settings.vipHandles.join(', ') || '(none)'}`
      } else if (arg.toLowerCase() === 'clear') {
        this.settings.vipHandles = []
        this.saveLocalState()
        if (this.backendStatus.online) {
          void saveBackendConfig({ vipHandles: [] }, this.settings.backendUrl)
        }
        replyToTelegram = 'Cleared PulseG2 VIP list.'
      } else {
        const normalized = arg.startsWith('@') ? arg.toLowerCase() : `@${arg.toLowerCase()}`
        if (!this.settings.vipHandles.includes(normalized)) {
          this.settings.vipHandles = [...this.settings.vipHandles, normalized]
          this.saveLocalState()
          if (this.backendStatus.online) {
            void saveBackendConfig({ vipHandles: this.settings.vipHandles }, this.settings.backendUrl)
          }
        }
        this.flashStatus(`VIP PRIORITY ADDED\n${normalized} breaks through Quiet Shield.`, 2000)
        replyToTelegram = `Added ${normalized} to PulseG2 VIP priority senders.`
      }
      this.log('telegram', `Bot command /vip ${arg || 'list'} processed.`)
    } else {
      replyToTelegram = [
        'PulseG2 Glasses Remote Commands:',
        '/brief - Push 3-line priority digest to G2',
        '/shield on | off - Toggle Quiet Commute Shield',
        '/cue <text> - Pin a Cue Card remotely to G2',
        '/vip @handle - Prioritize a VIP sender',
      ].join('\n')
      this.log('telegram', 'Bot command /help processed.')
    }

    const isRealChat = Boolean(cmd.chatId) && !String(cmd.chatId).startsWith('demo-')
    if (replyToTelegram && this.backendStatus.online && this.telegramConnected && isRealChat) {
      try {
        await sendTelegramViaBackend(cmd.chatId, replyToTelegram, this.settings.backendUrl)
      } catch (err) {
        this.log('telegram', `Command ack send failed: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    this.syncAll()
    return replyToTelegram
  }

  public async ingestIncomingMessage(params: {
    sender: string
    handle: string
    rawText: string
    chatId?: number | string
    updateId?: number
    timestamp?: number
  }): Promise<TelegramMessageItem | null> {
    // Support remote Telegram bot commands even from Companion injection / demo mode!
    const localCmd = parseLocalTelegramCommand(params.rawText, {
      chatId: params.chatId,
      sender: params.sender,
      handle: params.handle,
    })
    if (localCmd) {
      await this.handleTelegramCommand(localCmd)
      return null
    }

    const triageStarted = Date.now()
    const triaged = await triageWithAi(
      params.rawText,
      this.settings,
      params.handle,
      this.backendStatus.online,
    )
    this.lastTriageLatencyMs = Math.max(1, Date.now() - triageStarted)
    const item: TelegramMessageItem = {
      id: 'msg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      updateId: params.updateId,
      chatId: params.chatId ?? 'demo-chat',
      sender: params.sender.trim(),
      handle: params.handle.trim(),
      rawText: params.rawText.trim(),
      sourceLang: triaged.sourceLang,
      summary12w: triaged.summary12w,
      translatedText: triaged.translatedText,
      priority: triaged.priority,
      isVip: triaged.isVip,
      smartReplies: triaged.smartReplies,
      actionIntent: triaged.actionIntent,
      timestamp: params.timestamp ?? Date.now(),
    }

    this.messages.unshift(item)
    if (this.messages.length > 30) this.messages.length = 30
    this.selectedMsgIndex = 0
    this.replyDrawerOpen = false

    const actionNote = item.actionIntent ? ` | Action: [${item.actionIntent.chipLabel}]` : ''
    this.log(
      'telegram',
      `Incoming [${item.isVip ? 'VIP' : item.priority}] ${item.handle} (${item.sourceLang}, ${triaged.engine || 'heuristic'}): "${item.summary12w}"${actionNote}`,
    )

    if (this.mode === 'QUIET' && item.priority !== 'URGENT' && this.settings.vipOnlyInQuiet) {
      this.quietHeldCount++
      this.log('telegram', `Quiet Commute Shield held low-priority msg from ${item.handle} (${this.quietHeldCount} held).`)
      this.syncAll()
    } else {
      this.syncAll()
    }
    return item
  }

  public async simulateNextJudgeMessage(customIndex?: number): Promise<TelegramMessageItem | null> {
    const preset = JUDGE_DEMO_MESSAGES[
      typeof customIndex === 'number'
        ? customIndex % JUDGE_DEMO_MESSAGES.length
        : this.demoCursor++ % JUDGE_DEMO_MESSAGES.length
    ]
    return this.ingestIncomingMessage({
      sender: preset.sender,
      handle: preset.handle,
      rawText: preset.text,
      chatId: 'demo-chat',
    })
  }

  /**
   * 1-Click 20s Judge Demo Sequence showcasing all 5 winning criteria end-to-end:
   * Urgent Action-Intent -> 1-Tap Reply+Cue -> Live 16kHz Voice Translation -> Quiet Shield -> Remote /cue.
   */
  public async runJudgeDemoSequence(): Promise<void> {
    if (this.demoRunning) {
      this.stopJudgeDemoSequence()
      return
    }
    this.demoRunning = true
    const token = ++this.demoAbortToken
    const wait = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms))
    const cancelled = () => !this.demoRunning || this.demoAbortToken !== token

    const setStep = (label: string) => {
      this.demoStepLabel = label
      this.log('input', `[20s Demo] ${label}`)
      this.emitChange()
    }

    try {
      setStep('1/6 Urgent Telegram + Action-Intent extraction')
      this.setMode('INBOX')
      await this.simulateNextJudgeMessage(0) // Elena CTO: Move 4pm call to 5:30?
      await wait(2400)
      if (cancelled()) return

      setStep('2/6 1-Tap Action Chip + 3s Hardware Undo Guard -> Reply & Pin Cue')
      await this.handleSingleTap('DEMO') // Open drawer (Option 1 = [1-TAP: ACCEPT + PIN 17:30 CUE])
      await wait(1400)
      if (cancelled()) return
      await this.handleSingleTap('DEMO') // Arms 3s Hardware Undo Guard!
      await wait(1400)
      if (cancelled()) return
      await this.handleSingleTap('DEMO') // Tap again = SEND NOW + Auto-Pin Cue!
      await wait(2000)
      if (cancelled()) return

      setStep('3/6 Arabic/French Lens Interpreter (LVGL-safe)')
      await this.simulateNextJudgeMessage(2) // Arabic morning meeting
      this.setMode('TRANSLATE')
      this.setTargetLang('FR')
      await wait(2200)
      if (cancelled()) return

      setStep('4/6 16 kHz Voice -> Auto-Match Sender Language -> Confirm & Send')
      this.setMode('INBOX')
      await this.startVoiceCapture()
      await wait(1200)
      if (cancelled()) return
      await this.finishVoiceCapture('Confirmed for tomorrow meeting, on my way!', true)
      await wait(2000)
      if (cancelled()) return
      await this.handleSingleTap('DEMO') // Confirm voice draft -> 3s Undo Guard
      await wait(1100)
      if (cancelled()) return
      await this.handleSingleTap('DEMO') // Send now!
      await wait(1800)
      if (cancelled()) return

      setStep('5/6 Left-Temple Quiet Commute Shield + VIP breakthrough')
      this.handleEvenHubEvent({
        sysEvent: { eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L },
      })
      await wait(1400)
      if (cancelled()) return
      await this.simulateNextJudgeMessage(5) // Low-priority coffee chatter held silently
      await wait(1800)
      if (cancelled()) return

      setStep('6/6 Remote Telegram /cue sync straight onto G2 lens')
      await this.handleTelegramCommand({
        chatId: 'demo-chat',
        sender: 'Your Phone',
        handle: '@owner',
        rawText: '/cue Pitch PulseG2 Live on Demo Day @ 18:00',
        command: 'cue',
        text: 'Pitch PulseG2 Live on Demo Day @ 18:00',
      })
      await wait(2600)
      if (cancelled()) return

      this.clearFlash()
      this.syncAll()
      setStep('20s Judge Demo complete!')
    } finally {
      if (this.demoAbortToken === token) {
        this.demoRunning = false
        window.setTimeout(() => {
          if (!this.demoRunning) {
            this.demoStepLabel = ''
            this.emitChange()
          }
        }, 2500)
        this.emitChange()
      }
    }
  }

  public stopJudgeDemoSequence() {
    this.demoAbortToken++
    this.demoRunning = false
    this.demoStepLabel = ''
    this.emitChange()
  }

  public async updateSettings(
    partial: Partial<AppSettings>,
    secrets?: {
      telegramBotToken?: string
      clearTelegramToken?: boolean
      aiApiKey?: string
      clearAiKey?: boolean
    },
  ): Promise<void> {
    this.settings = {
      ...this.settings,
      ...partial,
      vipHandles: partial.vipHandles ? [...partial.vipHandles] : this.settings.vipHandles,
    }
    setActiveRelaySecret(this.settings.relaySecret || '')
    this.saveLocalState()

    if (this.bridge && this.nativeConnected) {
      try {
        await this.bridge.setLocalStorage(STORAGE_KEY, JSON.stringify(this.settings))
      } catch {
        // Ignore
      }
    }

    // Push config & optional key overrides securely to local backend (never persisted in client bundle)
    try {
      const cfg = await saveBackendConfig(
        {
          telegramBotToken: secrets?.telegramBotToken,
          clearTelegramToken: secrets?.clearTelegramToken,
          defaultChatId: this.settings.defaultChatId,
          aiProvider: this.settings.aiProvider,
          aiApiKey: secrets?.aiApiKey,
          clearAiKey: secrets?.clearAiKey,
          aiModel: this.settings.aiModel,
          vipHandles: this.settings.vipHandles,
        },
        this.settings.backendUrl,
      )
      if (cfg.ok) {
        this.backendStatus = {
          online: true,
          baseUrl: resolveApiBaseUrl(this.settings.backendUrl) || 'same-origin (/api)',
          hasTelegramToken: cfg.hasTelegramToken,
          telegramTokenMask: cfg.telegramTokenMask,
          telegramSource: cfg.telegramSource,
          aiProvider: cfg.aiProvider,
          hasAiKey: cfg.hasAiKey,
          aiKeyMask: cfg.aiKeyMask,
          aiSource: cfg.aiSource,
          aiModel: cfg.aiModel,
          sttEngine: cfg.sttEngine,
        }
        this.lastSttEngine = cfg.sttEngine
      }
    } catch {
      this.backendStatus.online = false
    }

    this.log('ai', `Settings saved (AI: ${this.settings.aiProvider}, Lang: ${this.settings.targetLang}).`)
    this.syncAll()
  }

  public async testTelegramConnection(tokenOverride?: string): Promise<{ ok: boolean; detail: string }> {
    try {
      const res = await testTelegramViaBackend(tokenOverride, Boolean(tokenOverride?.trim()), this.settings.backendUrl)
      if (!res.ok || !res.bot) {
        return { ok: false, detail: res.error || 'Telegram verification failed' }
      }
      this.telegramBotHandle = `@${res.bot.username}`
      this.backendStatus.online = true
      this.backendStatus.hasTelegramToken = true
      this.log('telegram', `Verified Telegram Bot @${res.bot.username} (ID ${res.bot.id}, ${res.bot.latencyMs ?? '--'}ms).`)
      this.emitChange()
      return {
        ok: true,
        detail: `Connected: @${res.bot.username} (ID ${res.bot.id}, ${res.bot.latencyMs ?? 0}ms)`,
      }
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : 'Backend unreachable — start server with npm run dev',
      }
    }
  }

  public async testAiKeyConnection(override?: {
    aiProvider?: AppSettings['aiProvider']
    aiApiKey?: string
    aiModel?: string
  }): Promise<{ ok: boolean; detail: string }> {
    try {
      const res = await testAiViaBackend(
        {
          aiProvider: override?.aiProvider || this.settings.aiProvider,
          aiApiKey: override?.aiApiKey,
          aiModel: override?.aiModel || this.settings.aiModel,
        },
        this.settings.backendUrl,
      )
      if (!res.ok) {
        return { ok: false, detail: res.error || 'AI key test failed' }
      }
      this.log('ai', `Verified AI Engine: ${res.detail}`)
      this.emitChange()
      return { ok: true, detail: res.detail || `${res.provider} live` }
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : 'Backend unreachable — start server with npm run dev',
      }
    }
  }

  public async startTelegramLivePolling(): Promise<{ ok: boolean; detail: string }> {
    this.stopTelegramLivePolling()

    if (!this.backendStatus.online) {
      await this.hydrateFromBackend()
    }
    if (!this.backendStatus.online) {
      return { ok: false, detail: 'Local backend (:8787) offline. Run `npm run dev` first.' }
    }

    try {
      const verify = await testTelegramViaBackend('', false, this.settings.backendUrl)
      if (!verify.ok || !verify.bot) {
        this.telegramConnected = false
        this.telegramBotHandle = ''
        this.syncAll()
        return { ok: false, detail: verify.error || 'Paste a @BotFather token or set TELEGRAM_BOT_TOKEN in .env.' }
      }

      this.telegramConnected = true
      this.telegramBotHandle = `@${verify.bot.username}`
      this.log('telegram', `Connected live to Telegram Bot @${verify.bot.username} via /api/telegram/*. Polling every 3s.`)
      await this.pollTelegramOnce()
      this.telegramPollTimer = window.setInterval(() => {
        void this.pollTelegramOnce()
      }, 3000)
      this.syncAll()
      return { ok: true, detail: `Connected to @${verify.bot.username}` }
    } catch (err) {
      this.telegramConnected = false
      this.telegramBotHandle = ''
      const msg = err instanceof Error ? err.message : String(err)
      this.log('telegram', `Telegram connection failed: ${msg}`)
      this.syncAll()
      return { ok: false, detail: msg }
    }
  }

  public stopTelegramLivePolling() {
    if (this.telegramPollTimer !== null) {
      window.clearInterval(this.telegramPollTimer)
      this.telegramPollTimer = null
    }
    this.telegramConnected = false
    this.telegramBotHandle = ''
    this.syncAll()
  }

  private async pollTelegramOnce(): Promise<void> {
    if (!this.backendStatus.online) return
    try {
      const res = await pollTelegramViaBackend(this.telegramOffset, this.settings.backendUrl)
      if (!res.ok) return
      this.telegramOffset = res.nextOffset

      // Process remote bidirectional bot commands (/brief, /shield, /cue, /vip, /help)
      for (const cmd of res.commands || []) {
        if (!this.settings.defaultChatId && cmd.chatId) {
          this.settings.defaultChatId = String(cmd.chatId)
          this.saveLocalState()
        }
        await this.handleTelegramCommand(cmd)
      }

      // Process standard incoming Telegram messages
      for (const raw of res.items || []) {
        if (!this.settings.defaultChatId && raw.chatId) {
          this.settings.defaultChatId = String(raw.chatId)
          this.saveLocalState()
        }
        await this.ingestIncomingMessage({
          sender: raw.sender,
          handle: raw.handle,
          rawText: raw.text,
          chatId: raw.chatId,
          updateId: raw.updateId,
          timestamp: raw.timestamp,
        })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.log('telegram', `Poll warning: ${msg}`)
    }
  }

  public flashStatus(message: string, durationMs = 1600) {
    this.clearFlash()
    this.statusFlash = message
    this.syncAll()
    this.flashTimer = window.setTimeout(() => {
      this.statusFlash = null
      this.flashTimer = null
      this.syncAll()
    }, durationMs)
  }

  private clearFlash() {
    if (this.flashTimer !== null) {
      window.clearTimeout(this.flashTimer)
      this.flashTimer = null
    }
    this.statusFlash = null
  }

  private syncAll() {
    this.emitChange()
    this.scheduleGlassesRender()
  }

  private scheduleGlassesRender() {
    if (!this.bridge || !this.nativeConnected) return
    if (this.renderTimer !== null) return

    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = null
      const frame = this.getCurrentFrame()
      const bridge = this.bridge
      if (!bridge) return

      this.renderChain = this.renderChain.then(async () => {
        try {
          if (frame.header !== this.lastSentHeader) {
            this.lastSentHeader = frame.header
            await bridge.textContainerUpgrade(
              new TextContainerUpgrade({
                containerID: 1,
                containerName: 'hudHeader',
                content: frame.header,
              }),
            )
          }
          if (frame.body !== this.lastSentBody) {
            this.lastSentBody = frame.body
            await bridge.textContainerUpgrade(
              new TextContainerUpgrade({
                containerID: 2,
                containerName: 'hudBody',
                content: frame.body,
              }),
            )
          }
          if (frame.footer !== this.lastSentFooter) {
            this.lastSentFooter = frame.footer
            await bridge.textContainerUpgrade(
              new TextContainerUpgrade({
                containerID: 3,
                containerName: 'hudFooter',
                content: frame.footer,
              }),
            )
          }
        } catch (err) {
          console.error('G2 render upgrade error:', err)
        }
      })
    }, 120)
  }

  private seedInitialDemoMessages() {
    const seeded: TelegramMessageItem[] = JUDGE_DEMO_MESSAGES.slice(0, 4).map((d, idx) => {
      const triaged = heuristicTriage(
        d.text,
        this.settings.targetLang,
        this.settings.quickReplies,
        d.handle,
        this.settings.vipHandles,
      )
      return {
        id: `seed-${idx + 1}`,
        chatId: 'demo-chat',
        sender: d.sender.trim(),
        handle: d.handle,
        rawText: d.text,
        sourceLang: triaged.sourceLang,
        summary12w: triaged.summary12w,
        translatedText: triaged.translatedText,
        priority: triaged.priority,
        isVip: triaged.isVip,
        smartReplies: triaged.smartReplies,
        actionIntent: triaged.actionIntent,
        timestamp: Date.now() - idx * 180_000,
      }
    })
    this.messages = seeded
    this.demoCursor = 4
  }

  private applyParsedSettings(parsed: Partial<AppSettings>) {
    if (!parsed || typeof parsed !== 'object') return
    this.settings = {
      ...this.settings,
      ...parsed,
      quickReplies: Array.isArray(parsed.quickReplies) && parsed.quickReplies.length === 3
        ? [String(parsed.quickReplies[0]), String(parsed.quickReplies[1]), String(parsed.quickReplies[2])]
        : this.settings.quickReplies,
      vipHandles: Array.isArray(parsed.vipHandles)
        ? parsed.vipHandles.map(s => String(s).trim()).filter(Boolean)
        : this.settings.vipHandles,
    }
  }

  private loadLocalState() {
    try {
      const rawSettings = localStorage.getItem(STORAGE_KEY)
      if (rawSettings) this.applyParsedSettings(JSON.parse(rawSettings))
      const rawCues = localStorage.getItem(CUES_STORAGE_KEY)
      if (rawCues) {
        const parsedCues = JSON.parse(rawCues)
        if (Array.isArray(parsedCues) && parsedCues.length > 0) {
          this.cues = parsedCues
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }

  private saveLocalState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings))
      localStorage.setItem(CUES_STORAGE_KEY, JSON.stringify(this.cues))
    } catch {
      // Ignore storage write errors
    }
  }

  public cleanup() {
    this.stopJudgeDemoSequence()
    this.stopTelegramLivePolling()
    this.clearFlash()
    this.clearUndoTimer()
    this.pendingUndoSend = null
    if (this.micDurationTimer !== null) {
      window.clearInterval(this.micDurationTimer)
      this.micDurationTimer = null
    }
    if (this.browserMic) {
      this.browserMic.stop()
      this.browserMic = null
    }
    if (this.renderTimer !== null) {
      window.clearTimeout(this.renderTimer)
      this.renderTimer = null
    }
    if (this.bridge && this.nativeConnected && this.micActive) {
      void this.bridge.audioControl(false)
    }
    this.lateBridgeListener?.()
    this.lateBridgeListener = null
    this.unsubscribeHub?.()
    this.unsubscribeStatus?.()
    this.unsubscribeHub = null
    this.unsubscribeStatus = null
  }
}
