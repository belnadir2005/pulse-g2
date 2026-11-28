import { EventSourceType, OsEventTypeList } from '@evenrealities/even_hub_sdk'
import { MENU_IDS, PulseG2Controller } from '../hud/controller'
import { isStaticDemoHost } from '../services/backend'
import { isEditableEventTarget, shouldIgnoreGlobalEvent } from './inputGuard'
import type { AiProvider, HudMode, TargetLang } from '../types'

function esc(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function pasteIntoInput(
  input: HTMLInputElement,
  statusEl: HTMLElement,
  fieldLabel: string,
): Promise<void> {
  input.focus()
  input.select()
  if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
    try {
      const text = (await navigator.clipboard.readText()).trim()
      if (text) {
        input.value = text
        input.dispatchEvent(new Event('input', { bubbles: true }))
        statusEl.className = 'status-line'
        statusEl.textContent = `Pasted ${fieldLabel} from clipboard (${text.length} chars).`
        return
      }
      statusEl.className = 'status-line is-warn'
      statusEl.textContent = `Clipboard is empty. Copy your ${fieldLabel} first, or press Ctrl+V directly in the box.`
      return
    } catch {
      // Fall through to graceful WebView fallback
    }
  }

  // Graceful fallback when WebView blocks navigator.clipboard.readText()
  try {
    const pasted = document.execCommand?.('paste')
    if (pasted && input.value.trim()) {
      statusEl.className = 'status-line'
      statusEl.textContent = `Pasted ${fieldLabel}.`
      return
    }
  } catch {
    // Ignore
  }

  statusEl.className = 'status-line is-warn'
  statusEl.textContent = `Focused ${fieldLabel} field — press Ctrl+V (or right-click → Paste), or put your key in .env.`
}

export function mountCompanionUi(controller: PulseG2Controller) {
  const root = document.getElementById('app')
  if (!root) return

  root.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div>
          <div class="brand-title">
            <span class="brand-dot" aria-hidden="true"></span>
            <h1>PulseG2 v2 · Glanceable AI, 16kHz Voice &amp; Telegram HUD</h1>
          </div>
          <p class="brand-sub">Even Realities G2 (576×288 4-bit Micro-LED · SDK 0.0.16) · Backend-Proxied Keys · Zero-Key Demo Ready</p>
        </div>
        <div class="chips" aria-label="Live Connection Status">
          <span class="chip" id="chip-backend">Backend: Checking…</span>
          <span class="chip" id="chip-tg">Telegram: Demo Stream</span>
          <span class="chip" id="chip-ai">AI Engine: Heuristic</span>
          <span class="chip" id="chip-stt">Mic STT: Ready</span>
          <span class="chip" id="chip-bridge">G2 Bridge: Checking…</span>
        </div>
      </header>

      <main>
        <section class="demo-strip" aria-label="Judge Instant Demo Controls">
          <div class="demo-strip-meta">
            <div class="demo-strip-title">Action Chips + Default-NO Safety Gate (Works With Live Bot or Zero Keys):</div>
            <div class="demo-step-status" id="demo-step-status" role="status" aria-live="polite"></div>
            <div id="metrics-readout" style="font-size:0.75rem;color:var(--er-muted);font-family:ui-monospace,Consolas,monospace;">sendMessage calls: 0 · Cancelled safely: 0 · AI triage: -- · Alert→Sent: --</div>
          </div>
          <div class="demo-strip-actions">
            <button type="button" class="btn btn-green" id="btn-demo-20s">▶ Run 20s Judge Demo Sequence</button>
            <button type="button" class="btn" id="btn-sim-msg">+ Push Telegram Msg</button>
            <button type="button" class="btn" id="btn-sim-voice">Simulate 16kHz Voice</button>
          </div>
        </section>

        <section class="voice-confirm-bar" id="voice-confirm-bar" hidden aria-label="Voice Draft Confirmation">
          <div>
            <strong id="voice-confirm-title">Voice Draft Ready (1-Tap Confirm — Never Blind-Sends)</strong>
            <div id="voice-confirm-detail" style="font-size:0.84rem;color:var(--er-text);"></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-green" id="btn-voice-confirm">✓ Confirm &amp; Queue (3s Undo)</button>
            <button type="button" class="btn btn-danger" id="btn-voice-cancel">✕ Cancel Draft</button>
          </div>
        </section>

        <section class="undo-send-bar" id="undo-send-bar" hidden aria-label="3-Second Hardware Undo Send Guard">
          <div>
            <strong id="undo-send-title" style="color:var(--er-amber);">Hardware Undo Guard Active</strong>
            <div id="undo-send-detail" style="font-size:0.84rem;color:var(--er-text);"></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-danger" id="btn-undo-cancel">✕ UNDO (Cancel Send)</button>
            <button type="button" class="btn btn-green" id="btn-undo-now">⚡ Send Now</button>
          </div>
        </section>

        <section class="hud-stage" aria-label="Live Even G2 HUD Mirror and Hardware Controls" style="margin-top:14px;">
          <div class="lens-frame-wrap">
            <div class="lens-screen" id="lens-mirror" role="region" aria-label="576 by 288 Even G2 Display Preview">
              <div class="lens-header" id="lens-header"></div>
              <div class="lens-body" id="lens-body"></div>
              <div class="lens-footer" id="lens-footer"></div>
            </div>
          </div>

          <div class="touchpad-deck">
            <p class="deck-heading">Right Temple / R1 Ring (Primary SDK 0.0.16)</p>
            <div class="btn-grid">
              <button type="button" class="btn btn-green" id="pad-tap">R-Temple: Single Tap</button>
              <button type="button" class="btn" id="pad-up">Scroll ▲ (Prev)</button>
              <button type="button" class="btn" id="pad-down">Scroll ▼ (Next)</button>
              <button type="button" class="btn" id="pad-hold">Hold Mic (16kHz PCM)</button>
              <button type="button" class="btn" id="pad-pin">Pin Msg → Cue</button>
              <button type="button" class="btn" id="pad-cycle-lang">Cycle Lens Lang</button>
            </div>

            <p class="deck-heading">Left Temple Hardware Shortcuts (EventSourceType.GLASSES_L)</p>
            <div class="btn-grid">
              <button type="button" class="btn" id="pad-left-shield">L-Tap: Quiet Shield</button>
              <button type="button" class="btn" id="pad-left-lang">L-Scroll: Next Lang</button>
              <button type="button" class="btn" id="pad-left-voice">L-Hold: Voice Translate</button>
            </div>

            <p class="deck-heading">OS Contextual Menu Modes (6-Item MenuContainer)</p>
            <div class="btn-grid" id="mode-buttons">
              <button type="button" class="btn btn-mode" data-mode="INBOX" aria-pressed="true">1. Inbox HUD</button>
              <button type="button" class="btn btn-mode" data-mode="TRANSLATE" aria-pressed="false">2. Lens Translate</button>
              <button type="button" class="btn btn-mode" data-mode="CUES" aria-pressed="false">3. Cue Cards</button>
              <button type="button" class="btn btn-mode" data-mode="QUIET" aria-pressed="false">4. Quiet Shield</button>
            </div>
          </div>
        </section>

        <div id="companion-tabs" style="margin-top:14px;">
          <div class="tablist" role="tablist" aria-label="PulseG2 Companion Sections">
            <button type="button" role="tab" id="tab-inbox" aria-selected="true" aria-controls="panel-inbox" tabindex="0" data-panel="panel-inbox">Live Telegram Feed</button>
            <button type="button" role="tab" id="tab-tg-setup" aria-selected="false" aria-controls="panel-tg-setup" tabindex="-1" data-panel="panel-tg-setup">Setup &amp; Live Keys</button>
            <button type="button" role="tab" id="tab-cues" aria-selected="false" aria-controls="panel-cues" tabindex="-1" data-panel="panel-cues">Cue Cards &amp; Replies</button>
            <button type="button" role="tab" id="tab-logs" aria-selected="false" aria-controls="panel-logs" tabindex="-1" data-panel="panel-logs">SDK Telemetry</button>
          </div>

          <div class="panels-container">
            <section role="tabpanel" id="panel-inbox" aria-labelledby="tab-inbox">
              <div class="panel-inner">
                <div class="card">
                  <h2 id="form-custom-msg-title">Inject Custom Message or Test Remote Telegram Bot Commands</h2>
                  <div class="cmd-strip" aria-label="Simulate Remote Telegram Bot Commands">
                    <button type="button" class="btn" data-sim-cmd="/brief">Test /brief</button>
                    <button type="button" class="btn" data-sim-cmd="/shield on">Test /shield on</button>
                    <button type="button" class="btn" data-sim-cmd="/shield off">Test /shield off</button>
                    <button type="button" class="btn" data-sim-cmd="/cue Pitch PulseG2 at Demo Day 18:00">Test /cue</button>
                    <button type="button" class="btn" data-sim-cmd="/vip @marc_design">Test /vip @marc_design</button>
                  </div>
                  <form id="form-inject-msg" class="form-stack" aria-labelledby="form-custom-msg-title">
                    <div class="input-row">
                      <div class="field" style="flex: 0 0 190px;">
                        <label for="inj-handle">Sender Handle</label>
                        <input type="text" id="inj-handle" name="handle" value="@alex_pm" autocorrect="off" autocapitalize="none" spellcheck="false" required />
                      </div>
                      <div class="field" style="flex: 1 1 280px;">
                        <label for="inj-text">Message or /command (EN / FR / ES / AR)</label>
                        <input type="text" id="inj-text" name="text" value="Move 4pm call to 5:30? Send pitch deck before 6!" enterkeyhint="send" required />
                      </div>
                    </div>
                    <div>
                      <button type="submit" class="btn btn-green">Triage, Extract Action &amp; Beam to G2 HUD</button>
                    </div>
                  </form>
                </div>

                <div class="card">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                    <h2>Priority Inbox Stream &amp; 1-Tap Action Chips</h2>
                    <span class="copy-wrap">
                      <button type="button" class="btn" id="btn-copy-frame">Copy Current G2 Frame</button>
                      <span class="copy-tip" id="copy-frame-tip" role="status" aria-live="polite"></span>
                    </span>
                  </div>
                  <pre id="hud-snapshot-code" class="visually-hidden"></pre>
                  <div class="msg-list" id="msg-list-root"></div>
                </div>
              </div>
            </section>

            <section role="tabpanel" id="panel-tg-setup" aria-labelledby="tab-tg-setup" hidden inert>
              <div class="panel-inner">
                <div class="card">
                  <h2 id="tg-form-heading">Backend Proxy, Telegram Bot &amp; AI Key Configuration</h2>

                  <div class="env-banner" id="env-status-banner">
                    <span id="env-banner-text">Checking local Node backend (<code>.env</code> / <code>.env.local</code>)…</span>
                    <button type="button" class="btn" id="btn-refresh-backend" style="min-height:34px;padding:4px 10px;">↻ Refresh Backend</button>
                  </div>

                  <form id="form-settings" class="form-stack" aria-labelledby="tg-form-heading">
                    <div class="field">
                      <label for="cfg-tg-token">Telegram Bot Token (from @BotFather)</label>
                      <span class="field-hint" id="tg-token-hint">Format: <code>123456789:AAH...</code> — Sent ONLY to your local Node backend (<code>/api/config</code>); or put <code>TELEGRAM_BOT_TOKEN=...</code> in <code>.env</code> to auto-load!</span>
                      <div class="input-row">
                        <input type="password" id="cfg-tg-token" name="telegramBotToken" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" aria-describedby="tg-token-hint" placeholder="Paste @BotFather token or leave blank to use .env" />
                        <button type="button" class="btn" id="btn-paste-tg" aria-label="Paste Telegram Bot Token">Paste</button>
                        <button type="button" class="btn" id="btn-toggle-tg-vis" aria-pressed="false" aria-label="Show Telegram Bot Token">Show</button>
                        <button type="button" class="btn btn-action" id="btn-test-tg" aria-label="Test Telegram Bot Connection">Test Telegram</button>
                      </div>
                      <div class="status-line" id="tg-test-status" role="status" aria-live="polite"></div>
                    </div>

                    <div class="field">
                      <label for="cfg-chat-id">Default Reply Chat ID (Auto-detected on your first bot message)</label>
                      <div class="input-row">
                        <input type="text" id="cfg-chat-id" name="defaultChatId" inputmode="numeric" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="e.g. 512345678" />
                        <button type="button" class="btn" id="btn-paste-chat" aria-label="Paste Default Chat ID">Paste</button>
                      </div>
                    </div>

                    <fieldset>
                      <legend>AI Distillation, Action Extraction &amp; 16 kHz Speech-to-Text Engine</legend>
                      <div class="radio-row">
                        <label><input type="radio" name="aiProvider" value="heuristic" checked /> <span>Zero-Key Built-in Heuristic</span></label>
                        <label><input type="radio" name="aiProvider" value="gemini" /> <span>Google Gemini (Native Audio STT + AI)</span></label>
                        <label><input type="radio" name="aiProvider" value="openrouter" /> <span>OpenRouter API</span></label>
                      </div>
                    </fieldset>

                    <div class="field">
                      <label for="cfg-ai-key">Gemini or OpenRouter API Key</label>
                      <span class="field-hint" id="ai-key-hint">Routed strictly through local backend <code>/api/ai/*</code> &amp; <code>/api/stt</code>. Or set <code>GEMINI_API_KEY</code> / <code>OPENROUTER_API_KEY</code> in <code>.env</code>.</span>
                      <div class="input-row">
                        <input type="password" id="cfg-ai-key" name="aiApiKey" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" aria-describedby="ai-key-hint" placeholder="Paste Gemini/OpenRouter key or leave blank to use .env" />
                        <button type="button" class="btn" id="btn-paste-ai" aria-label="Paste AI API Key">Paste</button>
                        <button type="button" class="btn" id="btn-toggle-ai-vis" aria-pressed="false" aria-label="Show AI API Key">Show</button>
                        <button type="button" class="btn btn-action" id="btn-test-ai" aria-label="Test AI API Connection">Test AI Key</button>
                      </div>
                      <div class="status-line" id="ai-test-status" role="status" aria-live="polite"></div>
                    </div>

                    <div class="input-row">
                      <div class="field" style="flex: 1 1 220px;">
                        <label for="cfg-ai-model">AI Model ID</label>
                        <input type="text" id="cfg-ai-model" name="aiModel" value="gemini-3-flash-preview" autocorrect="off" autocapitalize="none" spellcheck="false" />
                      </div>
                      <div class="field" style="flex: 1 1 220px;">
                        <label for="cfg-vip-handles">VIP Priority Senders (comma-separated, break Quiet Shield)</label>
                        <input type="text" id="cfg-vip-handles" name="vipHandles" value="@elena_cto" autocorrect="off" autocapitalize="none" spellcheck="false" />
                      </div>
                    </div>

                    <fieldset>
                      <legend>Target Lens Translation Language</legend>
                      <div class="radio-row">
                        <label><input type="radio" name="targetLang" value="EN" checked /> <span>English (EN)</span></label>
                        <label><input type="radio" name="targetLang" value="FR" /> <span>French (FR)</span></label>
                        <label><input type="radio" name="targetLang" value="ES" /> <span>Spanish (ES)</span></label>
                        <label><input type="radio" name="targetLang" value="AR" /> <span>Arabic-Latin (AR)</span></label>
                      </div>
                    </fieldset>

                    <div class="input-row">
                      <div class="field" style="flex: 1 1 220px;">
                        <label for="cfg-backend-url">Optional Backend URL Override (leave blank for local <code>/api</code> proxy)</label>
                        <input type="url" id="cfg-backend-url" name="backendUrl" placeholder="http://127.0.0.1:8787" autocorrect="off" autocapitalize="none" spellcheck="false" />
                      </div>
                      <div class="field" style="flex: 1 1 200px;">
                        <label for="cfg-relay-secret">Optional Relay Pairing Secret (for remote HTTPS relay)</label>
                        <input type="password" id="cfg-relay-secret" name="relaySecret" placeholder="Matches PULSEG2_RELAY_SECRET" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" />
                      </div>
                    </div>

                    <label class="check-label" for="cfg-lvgl-ascii">
                      <input type="checkbox" id="cfg-lvgl-ascii" name="lvglSafeAscii" checked />
                      <span>Enforce G2 LVGL-safe ASCII/Latin glyph transliteration (prevents missing-glyph boxes on glasses)</span>
                    </label>

                    <label class="check-label" for="cfg-auto-send">
                      <input type="checkbox" id="cfg-auto-send" name="autoSendOnTimeout" />
                      <span>Enable hands-free auto-send when Undo countdown expires (unchecked = Default-NO Safe Mode: timeout cancels with 0 bytes sent)</span>
                    </label>

                    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
                      <button type="submit" class="btn btn-green">Save Config &amp; Connect Live</button>
                      <button type="button" class="btn" id="btn-disconnect-tg">Disconnect Telegram Polling</button>
                      <span id="settings-status" class="status-line" role="status" aria-live="polite"></span>
                    </div>
                  </form>
                </div>
              </div>
            </section>

            <section role="tabpanel" id="panel-cues" aria-labelledby="tab-cues" hidden inert>
              <div class="panel-inner">
                <div class="card">
                  <h2 id="replies-heading">1-Tap Smart Reply Presets</h2>
                  <form id="form-replies" class="form-stack" aria-labelledby="replies-heading">
                    <div class="field">
                      <label for="rep-1">Quick Reply 1 (≤ 26 chars)</label>
                      <input type="text" id="rep-1" name="rep1" maxlength="28" required />
                    </div>
                    <div class="field">
                      <label for="rep-2">Quick Reply 2 (≤ 26 chars)</label>
                      <input type="text" id="rep-2" name="rep2" maxlength="28" required />
                    </div>
                    <div class="field">
                      <label for="rep-3">Quick Reply 3 (≤ 26 chars)</label>
                      <input type="text" id="rep-3" name="rep3" maxlength="28" required />
                    </div>
                    <div>
                      <button type="submit" class="btn btn-green">Save Quick Replies</button>
                    </div>
                  </form>
                </div>

                <div class="card">
                  <h2 id="cue-heading">Hands-Free Cue Cards (Action-Intent, Voice-to-Cue &amp; Remote /cue)</h2>
                  <form id="form-add-cue" class="form-stack" aria-labelledby="cue-heading">
                    <div class="field">
                      <label for="cue-title">Card Title</label>
                      <input type="text" id="cue-title" name="title" maxlength="36" required />
                    </div>
                    <div class="field">
                      <label for="cue-l1">Bullet Line 1</label>
                      <input type="text" id="cue-l1" name="line1" maxlength="80" required />
                    </div>
                    <div class="field">
                      <label for="cue-l2">Bullet Line 2</label>
                      <input type="text" id="cue-l2" name="line2" maxlength="80" required />
                    </div>
                    <div>
                      <button type="submit" class="btn btn-green">+ Add Cue Card to Glasses</button>
                    </div>
                  </form>
                  <div class="msg-list" id="cues-list-root"></div>
                </div>
              </div>
            </section>

            <section role="tabpanel" id="panel-logs" aria-labelledby="tab-logs" hidden inert>
              <div class="panel-inner">
                <div class="card">
                  <h2>EvenHub SDK 0.0.16, Audio PCM &amp; Backend Event Telemetry</h2>
                  <div class="log-box" id="telemetry-root" role="log" aria-live="polite"></div>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  `

  // Accessible Tabs (NO hidden="until-found" overlap — uses hidden + inert!)
  const tabsWrap = document.getElementById('companion-tabs')!
  const tabs = Array.from(tabsWrap.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
  const panels = Array.from(tabsWrap.querySelectorAll<HTMLElement>('[role="tabpanel"]'))

  function selectTab(target: HTMLButtonElement, moveFocus = false) {
    const panelId = target.getAttribute('data-panel')
    for (const t of tabs) {
      const active = t === target
      t.setAttribute('aria-selected', String(active))
      t.tabIndex = active ? 0 : -1
    }
    for (const p of panels) {
      const active = p.id === panelId
      p.hidden = !active
      p.inert = !active
    }
    if (moveFocus) target.focus()
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => selectTab(tab))
    tab.addEventListener('keydown', e => {
      if (isEditableEventTarget(e.target)) return
      let next: HTMLButtonElement | null = null
      if (e.key === 'ArrowRight') next = tabs[(idx + 1) % tabs.length]
      else if (e.key === 'ArrowLeft') next = tabs[(idx - 1 + tabs.length) % tabs.length]
      else if (e.key === 'Home') next = tabs[0]
      else if (e.key === 'End') next = tabs[tabs.length - 1]
      if (next) {
        e.preventDefault()
        selectTab(next, true)
      }
    })
  })

  // Safe optional global keyboard shortcuts: STRICTLY guarded so inputs/textareas/selects NEVER lose events!
  const onGlobalKeydown = (ev: KeyboardEvent) => {
    if (shouldIgnoreGlobalEvent(ev) || ev.ctrlKey || ev.metaKey || ev.altKey) return
    if (ev.key === '[') {
      controller.handleEvenHubEvent({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } })
    } else if (ev.key === ']') {
      controller.handleEvenHubEvent({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } })
    }
  }
  window.addEventListener('keydown', onGlobalKeydown)

  // Copy G2 Frame button
  document.getElementById('btn-copy-frame')!.addEventListener('click', async () => {
    const text = document.getElementById('hud-snapshot-code')!.textContent?.trim() || ''
    const tip = document.getElementById('copy-frame-tip')!
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      tip.textContent = 'Copied G2 frame!'
    } catch {
      tip.textContent = 'Copy unavailable in WebView'
    }
    window.setTimeout(() => {
      tip.textContent = ''
    }, 1800)
  })

  // Right Temple / R1 Ring Virtual Touchpad
  document.getElementById('pad-tap')!.addEventListener('click', () => {
    controller.handleEvenHubEvent({
      sysEvent: { eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_R }, // authentic zero-value CLICK_EVENT!
    })
  })
  document.getElementById('pad-up')!.addEventListener('click', () => {
    controller.handleEvenHubEvent({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } })
  })
  document.getElementById('pad-down')!.addEventListener('click', () => {
    controller.handleEvenHubEvent({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } })
  })

  const holdBtn = document.getElementById('pad-hold') as HTMLButtonElement
  holdBtn.addEventListener('click', () => {
    const snap = controller.getSnapshot()
    if (!snap.micActive) {
      controller.handleEvenHubEvent({
        sysEvent: {
          eventType: OsEventTypeList.LONG_PRESS_EVENT,
          eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_R,
        },
      })
    } else {
      controller.handleEvenHubEvent({
        sysEvent: {
          eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT,
          eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_R,
        },
      })
    }
  })

  document.getElementById('pad-pin')!.addEventListener('click', () => {
    controller.handleMenuAction(MENU_IDS.PIN_TO_CUE)
  })
  document.getElementById('pad-cycle-lang')!.addEventListener('click', () => {
    controller.handleMenuAction(MENU_IDS.CYCLE_LANG)
  })

  // Left Temple Hardware Shortcut Controls (SDK 0.0.16 EventSourceType.TOUCH_EVENT_FROM_GLASSES_L)
  document.getElementById('pad-left-shield')!.addEventListener('click', () => {
    controller.handleEvenHubEvent({
      sysEvent: { eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L },
    })
  })
  document.getElementById('pad-left-lang')!.addEventListener('click', () => {
    controller.handleEvenHubEvent({
      sysEvent: {
        eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT,
        eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L,
      },
    })
  })
  document.getElementById('pad-left-voice')!.addEventListener('click', async () => {
    const snap = controller.getSnapshot()
    if (!snap.micActive) {
      controller.handleEvenHubEvent({
        sysEvent: {
          eventType: OsEventTypeList.LONG_PRESS_EVENT,
          eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_L,
        },
      })
    } else {
      await controller.finishVoiceCapture(undefined, true)
    }
  })

  document.getElementById('mode-buttons')!.addEventListener('click', ev => {
    const btn = (ev.target as HTMLElement)?.closest<HTMLButtonElement>('[data-mode]')
    if (!btn) return
    controller.setMode(btn.getAttribute('data-mode') as HudMode)
  })

  // Judge Demo Strip
  const demo20Btn = document.getElementById('btn-demo-20s') as HTMLButtonElement
  demo20Btn.addEventListener('click', () => {
    void controller.runJudgeDemoSequence()
  })

  document.getElementById('btn-sim-msg')!.addEventListener('click', () => {
    void controller.simulateNextJudgeMessage()
  })

  document.getElementById('btn-sim-voice')!.addEventListener('click', async () => {
    await controller.startVoiceCapture()
    window.setTimeout(() => {
      void controller.finishVoiceCapture('On my way, confirmed for 5:30 and sending staging link!', true)
    }, 850)
  })

  // Voice Draft Confirmation & 3-Second Hardware Undo Guard Buttons
  document.getElementById('btn-voice-confirm')!.addEventListener('click', () => {
    void controller.handleSingleTap('UI-CONFIRM')
  })
  document.getElementById('btn-voice-cancel')!.addEventListener('click', () => {
    controller.cancelVoiceDraft()
  })
  document.getElementById('btn-undo-cancel')!.addEventListener('click', () => {
    controller.cancelPendingUndoSend()
  })
  document.getElementById('btn-undo-now')!.addEventListener('click', () => {
    void controller.commitPendingUndoSend()
  })

  // Remote Bot Command Quick-Simulators
  document.querySelectorAll<HTMLButtonElement>('[data-sim-cmd]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cmdText = btn.getAttribute('data-sim-cmd') || ''
      if (!cmdText) return
      void controller.ingestIncomingMessage({
        sender: 'Your Phone',
        handle: '@owner',
        rawText: cmdText,
        chatId: 'demo-chat',
      })
    })
  })

  // Custom message injection form (IME-safe)
  const injectForm = document.getElementById('form-inject-msg') as HTMLFormElement
  const injText = document.getElementById('inj-text') as HTMLInputElement
  injText.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && ev.isComposing) ev.preventDefault()
  })
  injectForm.addEventListener('submit', async ev => {
    ev.preventDefault()
    const handleInput = document.getElementById('inj-handle') as HTMLInputElement
    const text = injText.value.trim()
    if (!text) return
    const handle = handleInput.value.trim() || '@telegram_user'
    await controller.ingestIncomingMessage({
      sender: handle.replace(/^@/, ''),
      handle: handle.startsWith('@') ? handle : `@${handle}`,
      rawText: text,
    })
    injText.value = ''
  })

  // Setup Tab: Paste, Show/Hide, Test Telegram, Test AI, Refresh Backend
  const tgTokenInput = document.getElementById('cfg-tg-token') as HTMLInputElement
  const chatIdInput = document.getElementById('cfg-chat-id') as HTMLInputElement
  const aiKeyInput = document.getElementById('cfg-ai-key') as HTMLInputElement
  const aiModelInput = document.getElementById('cfg-ai-model') as HTMLInputElement
  const vipInput = document.getElementById('cfg-vip-handles') as HTMLInputElement
  const backendUrlInput = document.getElementById('cfg-backend-url') as HTMLInputElement
  const tgTestStatus = document.getElementById('tg-test-status')!
  const aiTestStatus = document.getElementById('ai-test-status')!
  const settingsStatus = document.getElementById('settings-status')!

  function wireSecretToggle(btnId: string, input: HTMLInputElement, label: string) {
    const btn = document.getElementById(btnId) as HTMLButtonElement
    btn.addEventListener('click', () => {
      const showing = input.type === 'text'
      input.type = showing ? 'password' : 'text'
      btn.setAttribute('aria-pressed', String(!showing))
      btn.textContent = showing ? 'Show' : 'Hide'
      btn.setAttribute('aria-label', `${showing ? 'Show' : 'Hide'} ${label}`)
    })
  }
  wireSecretToggle('btn-toggle-tg-vis', tgTokenInput, 'Telegram Bot Token')
  wireSecretToggle('btn-toggle-ai-vis', aiKeyInput, 'AI API Key')

  document.getElementById('btn-paste-tg')!.addEventListener('click', () => {
    void pasteIntoInput(tgTokenInput, tgTestStatus, 'Telegram Bot Token')
  })
  document.getElementById('btn-paste-chat')!.addEventListener('click', () => {
    void pasteIntoInput(chatIdInput, settingsStatus, 'Default Chat ID')
  })
  document.getElementById('btn-paste-ai')!.addEventListener('click', () => {
    void pasteIntoInput(aiKeyInput, aiTestStatus, 'AI API Key')
  })

  document.getElementById('btn-test-tg')!.addEventListener('click', async () => {
    tgTestStatus.className = 'status-line is-warn'
    tgTestStatus.textContent = 'Testing Telegram Bot token via /api/telegram/test (getMe)…'
    const res = await controller.testTelegramConnection(tgTokenInput.value.trim())
    tgTestStatus.className = res.ok ? 'status-line' : 'status-line is-error'
    tgTestStatus.textContent = res.ok ? `✓ ${res.detail}` : `✕ ${res.detail}`
  })

  const settingsForm = document.getElementById('form-settings') as HTMLFormElement

  document.getElementById('btn-test-ai')!.addEventListener('click', async () => {
    const fd = new FormData(settingsForm)
    const provider = (fd.get('aiProvider') as AiProvider) || 'heuristic'
    aiTestStatus.className = 'status-line is-warn'
    aiTestStatus.textContent = `Testing ${provider} via /api/ai/test…`
    const res = await controller.testAiKeyConnection({
      aiProvider: provider,
      aiApiKey: aiKeyInput.value.trim(),
      aiModel: aiModelInput.value.trim(),
    })
    aiTestStatus.className = res.ok ? 'status-line' : 'status-line is-error'
    aiTestStatus.textContent = res.ok ? `✓ ${res.detail}` : `✕ ${res.detail}`
  })

  document.getElementById('btn-refresh-backend')!.addEventListener('click', async () => {
    settingsStatus.className = 'status-line is-warn'
    settingsStatus.textContent = 'Re-checking local backend…'
    await controller.hydrateFromBackend()
    const snap = controller.getSnapshot()
    settingsStatus.className = snap.backendStatus.online ? 'status-line' : 'status-line is-error'
    settingsStatus.textContent = snap.backendStatus.online
      ? '✓ Backend online and synced.'
      : '✕ Backend offline — run `npm run dev` to start :8787.'
  })

  settingsForm.addEventListener('submit', async ev => {
    ev.preventDefault()
    const fd = new FormData(settingsForm)
    const vipList = String(fd.get('vipHandles') || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(h => (h.startsWith('@') ? h.toLowerCase() : `@${h.toLowerCase()}`))

    const newTgToken = String(fd.get('telegramBotToken') || '').trim()
    const newAiKey = String(fd.get('aiApiKey') || '').trim()

    await controller.updateSettings(
      {
        defaultChatId: String(fd.get('defaultChatId') || '').trim(),
        targetLang: (fd.get('targetLang') as TargetLang) || 'EN',
        aiProvider: (fd.get('aiProvider') as AiProvider) || 'heuristic',
        aiModel: String(fd.get('aiModel') || 'gemini-3-flash-preview').trim(),
        lvglSafeAscii: fd.get('lvglSafeAscii') !== null,
        autoSendOnTimeout: fd.get('autoSendOnTimeout') !== null,
        vipHandles: vipList,
        backendUrl: String(fd.get('backendUrl') || '').trim(),
        relaySecret: String(fd.get('relaySecret') || '').trim(),
      },
      {
        telegramBotToken: newTgToken || undefined,
        aiApiKey: newAiKey || undefined,
      },
    )

    const snap = controller.getSnapshot()
    if (snap.backendStatus.hasTelegramToken || newTgToken) {
      settingsStatus.className = 'status-line is-warn'
      settingsStatus.textContent = 'Connecting live Telegram polling via backend…'
      const res = await controller.startTelegramLivePolling()
      settingsStatus.className = res.ok ? 'status-line' : 'status-line is-error'
      settingsStatus.textContent = res.ok ? `✓ ${res.detail}` : `Telegram error: ${res.detail}`
    } else {
      settingsStatus.className = 'status-line'
      settingsStatus.textContent = '✓ Saved (Zero-Key Demo Mode active).'
    }
  })

  document.getElementById('btn-disconnect-tg')!.addEventListener('click', () => {
    controller.stopTelegramLivePolling()
    settingsStatus.className = 'status-line is-warn'
    settingsStatus.textContent = 'Telegram live polling stopped (Demo Stream active).'
  })

  // Quick replies form
  document.getElementById('form-replies')!.addEventListener('submit', async ev => {
    ev.preventDefault()
    const r1 = (document.getElementById('rep-1') as HTMLInputElement).value.trim()
    const r2 = (document.getElementById('rep-2') as HTMLInputElement).value.trim()
    const r3 = (document.getElementById('rep-3') as HTMLInputElement).value.trim()
    if (r1 && r2 && r3) {
      await controller.updateSettings({ quickReplies: [r1, r2, r3] })
    }
  })

  // Add Cue form
  document.getElementById('form-add-cue')!.addEventListener('submit', ev => {
    ev.preventDefault()
    const titleEl = document.getElementById('cue-title') as HTMLInputElement
    const l1El = document.getElementById('cue-l1') as HTMLInputElement
    const l2El = document.getElementById('cue-l2') as HTMLInputElement
    controller.addCueCard(titleEl.value, l1El.value, l2El.value, 'manual')
    titleEl.value = ''
    l1El.value = ''
    l2El.value = ''
  })

  document.getElementById('cues-list-root')!.addEventListener('click', ev => {
    const delBtn = (ev.target as HTMLElement)?.closest<HTMLButtonElement>('[data-del-cue]')
    if (delBtn) controller.deleteCueCard(delBtn.getAttribute('data-del-cue')!)
  })

  document.getElementById('msg-list-root')!.addEventListener('click', ev => {
    const actionBtn = (ev.target as HTMLElement)?.closest<HTMLButtonElement>('[data-exec-action]')
    if (actionBtn) {
      controller.queueActionWithUndo(actionBtn.getAttribute('data-exec-action')!)
      return
    }
    const quickBtn = (ev.target as HTMLElement)?.closest<HTMLButtonElement>('[data-send-msg]')
    if (quickBtn) {
      const msgId = quickBtn.getAttribute('data-send-msg')!
      const reply = quickBtn.getAttribute('data-reply-text')!
      controller.queueReplyWithUndo(msgId, reply)
    }
  })

  // Populate initial non-secret form values once (NEVER clobber user typing during live renders!)
  let hydratedBackendFormOnce = false
  function syncFormInputsInitial() {
    const snap = controller.getSnapshot()
    if (document.activeElement !== chatIdInput) chatIdInput.value = snap.settings.defaultChatId
    if (document.activeElement !== aiModelInput) aiModelInput.value = snap.settings.aiModel
    if (document.activeElement !== vipInput) vipInput.value = snap.settings.vipHandles.join(', ')
    if (document.activeElement !== backendUrlInput) backendUrlInput.value = snap.settings.backendUrl
    ;(document.getElementById('cfg-lvgl-ascii') as HTMLInputElement).checked = snap.settings.lvglSafeAscii
    ;(document.getElementById('cfg-auto-send') as HTMLInputElement).checked = snap.settings.autoSendOnTimeout
    ;(document.getElementById('rep-1') as HTMLInputElement).value = snap.settings.quickReplies[0]
    ;(document.getElementById('rep-2') as HTMLInputElement).value = snap.settings.quickReplies[1]
    ;(document.getElementById('rep-3') as HTMLInputElement).value = snap.settings.quickReplies[2]

    const langRadio = settingsForm.querySelector<HTMLInputElement>(`input[name="targetLang"][value="${snap.settings.targetLang}"]`)
    if (langRadio) langRadio.checked = true
    const aiRadio = settingsForm.querySelector<HTMLInputElement>(`input[name="aiProvider"][value="${snap.settings.aiProvider}"]`)
    if (aiRadio) aiRadio.checked = true
  }
  syncFormInputsInitial()

  function render() {
    const snap = controller.getSnapshot()
    const bs = snap.backendStatus

    if (bs.online && !hydratedBackendFormOnce) {
      hydratedBackendFormOnce = true
      syncFormInputsInitial()
    }

    // 5 Live Connection Status Pills
    const staticDemo = !bs.online && isStaticDemoHost(snap.settings.backendUrl)
    const backendChip = document.getElementById('chip-backend')!
    backendChip.textContent = bs.online
      ? 'Backend: Live (:8787)'
      : staticDemo
        ? 'Static Demo Mode (0-Key)'
        : 'Backend: Offline (Local)'
    backendChip.className = bs.online || staticDemo ? 'chip chip-live' : 'chip chip-warn'

    const tgChip = document.getElementById('chip-tg')!
    tgChip.textContent = snap.telegramConnected
      ? `Telegram Live: ${snap.telegramBotHandle}`
      : bs.hasTelegramToken
        ? 'Telegram: Key Ready'
        : 'Telegram: Demo Stream'
    tgChip.className = snap.telegramConnected ? 'chip chip-live' : bs.hasTelegramToken ? 'chip chip-info' : 'chip'

    const aiChip = document.getElementById('chip-ai')!
    aiChip.textContent = bs.hasAiKey
      ? `AI Engine: ${bs.aiProvider.toUpperCase()} (${bs.aiSource})`
      : 'AI Engine: Heuristic (0-Key)'
    aiChip.className = bs.hasAiKey ? 'chip chip-live' : 'chip chip-info'

    const sttChip = document.getElementById('chip-stt')!
    sttChip.textContent = snap.micActive
      ? `Mic STT: REC ${(snap.micDurationMs / 1000).toFixed(1)}s`
      : `Mic STT: ${snap.lastSttEngine}`
    sttChip.className = snap.micActive ? 'chip chip-live' : 'chip chip-info'

    const bridgeChip = document.getElementById('chip-bridge')!
    bridgeChip.textContent = snap.nativeConnected ? 'G2 Bridge: Connected' : 'G2 Bridge: Web Mirror'
    bridgeChip.className = snap.nativeConnected ? 'chip chip-live' : 'chip chip-warn'

    // Backend .env banner inside Setup tab
    const envBannerText = document.getElementById('env-banner-text')!
    if (bs.online) {
      const tgInfo = bs.hasTelegramToken
        ? `Telegram loaded (${bs.telegramSource}: ${bs.telegramTokenMask})`
        : 'Telegram not set (Demo Mode)'
      const aiInfo = bs.hasAiKey
        ? `${bs.aiProvider} loaded (${bs.aiSource}: ${bs.aiKeyMask})`
        : 'AI zero-key heuristic'
      envBannerText.textContent = `Backend Online · ${tgInfo} · ${aiInfo} · STT: ${bs.sttEngine}`
    } else {
      envBannerText.textContent = 'Backend Offline — run `npm run dev` to enable `.env` auto-loading & server-side Telegram/AI/STT proxy.'
    }

    // 20s Demo status + Real-time instrumentation readout
    demo20Btn.textContent = snap.demoRunning ? '■ Stop 20s Demo Sequence' : '▶ Run 20s Judge Demo Sequence'
    document.getElementById('demo-step-status')!.textContent =
      snap.demoStepLabel || (staticDemo ? 'Static Demo Mode Active — Click ▶ Run 20s Judge Demo Sequence' : '')
    const triageStr = snap.lastTriageLatencyMs !== null ? `${snap.lastTriageLatencyMs}ms` : '--'
    const e2eStr = snap.lastAlertToSendMs !== null ? `${(snap.lastAlertToSendMs / 1000).toFixed(1)}s` : '--'
    document.getElementById('metrics-readout')!.textContent =
      `sendMessage calls: ${snap.sendMessageCallCount} · Cancelled safely (0 bytes): ${snap.cancelledSendCount} · AI triage: ${triageStr} · Alert→Sent: ${e2eStr}`

    // Voice Confirm Bar (Default-NO: requires explicit confirmation + shows EN meaning on translations!)
    const voiceBar = document.getElementById('voice-confirm-bar')!
    if (snap.pendingVoiceDraft) {
      voiceBar.hidden = false
      const d = snap.pendingVoiceDraft
      const isTranslated = Boolean(d.replyLang && d.replyLang !== d.detectedLang)
      const langBadge = isTranslated
        ? `${d.detectedLang} → ${d.replyLang} Auto-Match`
        : d.detectedLang
      document.getElementById('voice-confirm-title')!.textContent =
        `Voice Draft -> ${d.targetHandle} [${langBadge} · ${d.engine}]`
      document.getElementById('voice-confirm-detail')!.textContent = isTranslated
        ? `Will send (${d.replyLang}): "${d.replyText}"  |  EN meaning: "${d.backTranslation || d.transcript}"`
        : `Heard: "${d.transcript}"  →  Will send: "${d.replyText}"`
    } else {
      voiceBar.hidden = true
    }

    // Hardware Safety Gate / Undo Window Bar
    const undoBar = document.getElementById('undo-send-bar')!
    if (snap.pendingUndoSend) {
      undoBar.hidden = false
      const u = snap.pendingUndoSend
      const secs = (u.remainingMs / 1000).toFixed(1)
      const isDefaultNo = u.timeoutBehavior === 'cancel'
      document.getElementById('undo-send-title')!.textContent = isDefaultNo
        ? `Default-NO Safety Gate — Tap SEND NOW or auto-cancels in ${secs}s (0 bytes sent)`
        : `Undo Window — Sending to ${u.targetHandle} in ${secs}s (Scroll = UNDO, 0 bytes sent)`
      const metaParts = [
        `"${u.replyText}"`,
        u.isActionIntent && u.actionCueTitle ? `(+ Pin Cue: ${u.actionCueTitle})` : '',
        u.actionSummary ? `[${u.actionSummary}]` : '',
      ].filter(Boolean)
      document.getElementById('undo-send-detail')!.textContent = metaParts.join('  ')
    } else {
      undoBar.hidden = true
    }

    // 576x288 optical mirror
    document.getElementById('lens-header')!.textContent = snap.frame.header
    document.getElementById('lens-body')!.textContent = snap.frame.body
    document.getElementById('lens-footer')!.textContent = snap.frame.footer
    document.getElementById('hud-snapshot-code')!.textContent =
      `${snap.frame.header}\n---\n${snap.frame.body}\n---\n${snap.frame.footer}`

    holdBtn.textContent = snap.micActive
      ? `■ Release Mic (${(snap.micDurationMs / 1000).toFixed(1)}s)`
      : 'Hold Mic (16kHz PCM)'

    document.querySelectorAll<HTMLButtonElement>('#mode-buttons [data-mode]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-mode') === snap.mode))
    })

    // Messages list with 1-Tap Action Chips
    document.getElementById('msg-list-root')!.innerHTML = snap.messages.map((m, idx) => `
      <article class="msg-row" data-selected="${idx === snap.selectedMsgIndex}">
        <div class="msg-meta">
          <span><strong>[${esc(m.isVip ? '!VIP' : m.priority)}]</strong> ${esc(m.sender)} (${esc(m.handle)}) · Lang: ${esc(m.sourceLang)}</span>
          <span>${m.repliedWith ? `✓ Sent: "${esc(m.repliedWith)}"` : 'Unread'}</span>
        </div>
        <div class="msg-raw">${esc(m.rawText)}</div>
        <div class="msg-ai">HUD 12w: ${esc(m.summary12w)}  |  [${esc(snap.settings.targetLang)}]: ${esc(m.translatedText)}</div>
        <div class="action-chip-row">
          ${m.actionIntent ? `
            <button type="button" class="btn btn-action" style="min-height:34px;padding:4px 10px;font-size:0.76rem;" data-exec-action="${esc(m.id)}">
              ${m.actionExecuted ? '✓ Executed: ' : '⚡ 1-TAP: '}${esc(m.actionIntent.chipLabel)}
            </button>
          ` : ''}
          ${m.smartReplies.map(r => `
            <button type="button" class="btn" style="min-height:34px;padding:4px 10px;font-size:0.76rem;" data-send-msg="${esc(m.id)}" data-reply-text="${esc(r)}">
              Reply: ${esc(r)}
            </button>
          `).join('')}
        </div>
      </article>
    `).join('')

    // Cues list
    document.getElementById('cues-list-root')!.innerHTML = snap.cues.map((c, idx) => `
      <div class="msg-row" data-selected="${idx === snap.selectedCueIndex}">
        <div class="msg-meta">
          <strong>${c.done ? '✓ [DONE]' : '[ACTIVE]'} ${esc(c.title)}${c.source ? ` · (${esc(c.source)})` : ''}</strong>
          <button type="button" class="btn" style="min-height:30px;padding:2px 9px;font-size:0.74rem;" data-del-cue="${esc(c.id)}">Remove</button>
        </div>
        <div class="msg-raw">• ${esc(c.line1)}<br/>• ${esc(c.line2)}</div>
      </div>
    `).join('')

    // Telemetry log
    document.getElementById('telemetry-root')!.innerHTML = snap.telemetry.map(
      t => `<div><span style="color:var(--er-muted);">[${esc(t.time)}]</span> <strong style="color:var(--er-green);">${esc(t.kind.toUpperCase())}</strong> ${esc(t.detail)}</div>`
    ).join('')
  }

  controller.subscribe(render)
  render()
}
