# PulseG2 — Telegram Action Layer & Safety-Gated Voice HUD for Even Realities G2

> **PulseG2 turns urgent Telegram conversations into concise decisions, confirmed replies, and persistent visual reminders on Even Realities G2—without reaching for your phone.**
>
> **Heads Up: Even Realities Hackathon** · Tracks: **`Track 01 (Messaging & News)`** · **`Track 04 (AI Assistants & Work)`** · Special Prize: **`Best Telegram Integration`**  
> **[▶ Watch 2-Min Live Demo](https://youtu.be/__FwQKx9qJ8)** · **[🌐 Try 1-Click Live Web Demo](https://belnadir2005.github.io/pulse-g2/)** · **[📦 Download pulse-g2.ehpk (v2.0.0)](https://github.com/belnadir2005/pulse-g2/releases/tag/v2.0.0)**

> **What PulseG2 does that Even AI cannot do alone:** Even AI answers general voice prompts, whereas PulseG2 turns live incoming Telegram chats into reversible 1-tap actions that simultaneously send confirmed replies (including `EN -> FR/ES/AR` voice replies with an on-lens English `MEANING:` check), auto-pin persistent Cue Cards, enforce a Default-NO safety gate (`0 bytes sent` on cancel/timeout), and accept remote `/cue`, `/brief`, `/shield`, and `/vip` commands back from Telegram.

*(Safety notice: designed for stationary glances or brief hands-busy checks while walking—**never for driving**.)*

---

## 3-Step Quickstart (60 Seconds)

1. **Install and launch the local backend (`:8787`) + Companion WebView (`:5173`):**
   ```powershell
   npm install
   npm run dev
   ```
   *(Optional: copy `.env.example` to `.env` and add `TELEGRAM_BOT_TOKEN` + `GEMINI_API_KEY`. Leave blank—or open the **[1-Click Live Web Demo](https://belnadir2005.github.io/pulse-g2/)**—to run in **Zero-Key Demo Mode** without credentials.)*
2. **Launch the Even Realities G2 Simulator (in a second terminal):**
   ```powershell
   npx evenhub-simulator -g http://localhost:5173
   ```
   *(On Windows, double-click `START-SIMULATOR.bat` to launch both together.)*
3. **Test the full safety-gated workflow:** Send a message to your bot (or click **`▶ Run 20s Judge Demo Sequence`**), open the Action Drawer, arm the **Default-NO Safety Gate**, test **Scroll = Cancel (`sendMessage calls: 0`)**, then tap **SEND NOW** to dispatch the reply and auto-pin a Cue Card.

### 3-Step Account Connection (Live Telegram + Gemini)
- **Step 1:** Create a private Telegram bot via `@BotFather` (30s) and paste `TELEGRAM_BOT_TOKEN` + optional `GEMINI_API_KEY` into `.env` (or leave blank for instant Zero-Key Demo Mode).
- **Step 2:** Run `npm run dev` (starts Sovereign Node Relay `:8787` + Companion `:5173`) and launch `evenhub-simulator -g http://localhost:5173` (or enter your HTTPS relay URL + optional `X-PulseG2-Secret` in **Setup → Backend URL Override** for mobile `.ehpk`).
- **Step 3:** Send `/start` to your bot (auto-locks the relay to your owner chat ID) and forward urgent threads or add the bot to your ops group.

> **Standalone `.ehpk` backend reachability:** `pulse-g2.ehpk` contains zero API keys and connects to `server/` via the configurable **Backend URL Override** + optional **Relay Pairing Secret** (`X-PulseG2-Secret`) in **Setup & Live Keys**. *(Locally verified via Vite `:5173` → `:8787`; external HTTPS tunnel/phone deployment is configurable but not yet tested on a separate physical device.)*

---

## Why PulseG2 Belongs on Even G2 (Not a Phone or Watch)

Even OS runs one foreground app at a time—PulseG2 is designed as a **deliberate focus session you enter** when your hands are busy or you are walking between meetings, so you never have to pull out your phone for every ping:

1. **AI Action Chips with Explicit Send Confirmation (3-Tap Safety Flow):** Instead of passive summaries, Gemini extracts concrete meeting times, deadlines, or room changes (`"Move 4pm call to 5:30?"`) into an executable Action Chip (`[1-TAP: ACCEPT + PIN 17:30 CUE]`). The full hardware path is **3 deliberate taps** (`open drawer → arm Default-NO gate → tap SEND NOW`, measured `~0.77s` in simulator after triage), and executing it **both** sends the Telegram reply **and** creates a persistent Cue Card on the glasses.
2. **Default-NO Safety Gate (`0 bytes sent on cancel`):** Default-NO Safe Mode is **ON by default** for every outbound Action Chip, Smart Reply, and Voice Draft. The lens displays the recipient, outgoing text, and extracted action details (protecting against prompt-injected or misread chips):
   - **Tap** = `SEND NOW`
   - **Scroll or Timeout** = `CANCELLED SAFELY (0 sendMessage calls)`
   - Users who prefer hands-free timeout sending can explicitly opt in via *"Enable hands-free auto-send when Undo countdown expires"* in Setup.
3. **16 kHz Voice Replies in the Sender's Language (With English Meaning Check):** Hold the temple mic, speak in English to a French, Spanish, or Arabic message, and PulseG2 stages a `VOICE DRAFT [EN->FR]` showing **both** the translated outbound reply **and** its English `MEANING:` beneath it before Default-NO confirmation. *(The same 16 kHz audio pipeline also supports Live Lens Interpreter and Voice-to-Cue modes.)*

---

## Live Simulator Captures (`576×288` G2 Lens + Companion UI)

| 1. Priority Alert + AI Action Chip | 2. Default-NO Safety Gate (`4s=CANCEL`) |
| :---: | :---: |
| ![PulseG2 Priority Inbox on 576x288 G2 Lens](docs/hud-inbox.png) | ![PulseG2 Default-NO Safety Gate on G2 Lens](docs/hud-safety-gate.png) |

| 3. Confirmed Action (Replied + Auto-Pinned Cue) | 4. Companion WebView & Live Telemetry |
| :---: | :---: |
| ![PulseG2 Executed Action Confirmation](docs/hud-executed.png) | ![PulseG2 Companion WebView](docs/companion-ui.png) |

---

## Best Telegram Integration — "Telegram as Your Glasses' Command Line"

PulseG2 intentionally uses the official **Telegram Bot API + Sovereign Node Relay** as an opt-in priority lane (direct bot chats, forwarded urgent messages, or team ops groups where the bot is added) rather than full-account MTProto scraping. That architectural choice is deliberate for smart glasses: **zero personal Telegram session credentials are ever exposed to third-party servers, zero 500-group spam can blind your field of view while walking**, and you gain true two-way `/cue`, `/brief`, `/shield`, and `/vip` remote lens control plus cross-lingual voice replies with English `MEANING:` back-translation.

Communication is genuinely **bidirectional**:
- **Glasses → Telegram:** Confirmed AI Action Chips, Smart Replies, and translated 16 kHz Voice Replies dispatched server-side via `POST /api/telegram/send`.
- **Telegram → Glasses (Owner-Restricted Remote Commands):** Locked strictly to the configured owner chat ID (`TELEGRAM_DEFAULT_CHAT_ID` or first `/start`); unauthorized chats cannot alter HUD state:
  - `/brief` — Pushes a 3-line priority digest to the G2 lens and replies in Telegram.
  - `/cue <text>` — Remotely pins a persistent Cue Card directly onto the glasses.
  - `/shield on` / `/shield off` — Toggles **Quiet Commute Shield** on the glasses (holds low-priority chatter silently; only `[!URGENT]` and `[!VIP]` alerts break through).
  - `/vip @handle` — Promotes a sender so their alerts break through Quiet Commute Shield.

---

## Architecture

```mermaid
flowchart LR
  TG["Telegram Bot API\n(Opt-In Priority Lane\n+ Owner-Locked /brief /cue /shield /vip)"] <--> API["Self-Hosted Node Relay (:8787)\nserver/ · .env + Optional X-PulseG2-Secret\n/api/telegram/* · /api/ai/* · /api/stt"]
  AI["Gemini 3 Flash (AI + Audio STT)\nFallback: Flash-Lite -> Local Heuristics"] <--> API
  API <-->|"Vite /api Proxy (or Configurable HTTPS URL)"| UI["Companion WebView (:5173)\nLive Timing/Send Metrics · Paste/Test"]
  UI <--> CTRL["PulseG2 Controller\nDefault-NO Gate · 16kHz PCM->WAV"]
  CTRL -->|"120ms Serialized BLE Queue\n3 Zones + 6 OS Menu Items"| SDK["@evenrealities/even_hub_sdk v0.0.16"]
  SDK <-->|"EventSourceType (L / R / Ring)\n+ 16kHz audioEvent PCM"| G2["Even Realities G2 /\nevenhub-simulator (-g)"]
```

---

## Technical Evidence & Verification Matrix

*Hardware note: All display, gesture, and audio checks below were verified in **`evenhub-simulator` (v0.9.5)** and automated tests. **Physical Even G2 hardware (real BLE link, capacitive temple touch, and physical temple microphone) has not yet been tested.***

| Layer | Implemented Details | Verification & Measured Numbers |
| :--- | :--- | :--- |
| **Security & Self-Hosted Relay (`server/`)** | Local single-user Node HTTP relay (`:8787`), `.env` auto-loading, masked `/api/config`, owner-locked Telegram commands, optional `PULSEG2_RELAY_SECRET` (`X-PulseG2-Secret` → `401` when missing), zero external API URLs or secrets in `dist/`. | **Verified:** Backend unit tests (`401` rejection + owner-only command lock) + static scan of `dist/assets/*.js`. *(Note: a local single-user relay is not a production multi-user service; hosted deployment requires HTTPS, per-user auth, secret storage, and rate limiting.)* |
| **G2 Display & SDK `0.0.16` (`src/hud/`)** | 3-zone `576×288` layout (`zOrderIndex` 1..3, `textColor` 2 chrome vs 4 body), 6-item `MenuContainerProperty` (`<= 32` UTF-8 bytes), 120ms serialized BLE queue, protobuf zero-value `CLICK_EVENT` guard, `EventSourceType` (`GLASSES_R`, `GLASSES_L`, `RING`), LVGL Arabic/emoji sanitizer. | **Verified in `evenhub-simulator` (v0.9.5, 0 console errors) + official SDK container validator.** |
| **Live APIs & Measured Simulator Latencies** | Real Telegram Bot API (`getMe`, `getUpdates`, `sendMessage`) + live Gemini (`gemini-3-flash-preview` → fallback `gemini-3.1-flash-lite-preview` → local heuristics) + 16 kHz PCM16LE → 44-byte RIFF/WAV `/api/stt` (PC mic in simulator; `audioEvent` on G2). | **Measured in simulator (`n = 5` live Gemini trials):** median triage **`4.09s`** (`3.79s–6.48s`); 3-tap drawer → safety gate → confirm/cancel **`0.77s`**; Telegram `getMe` **`159ms`**. *(Simulator/network figures; not physical hardware benchmarks.)* |
| **Automated Test Suite (`npm test`)** | **20 passing Vitest tests** (`tests/pulseg2.test.ts`: 15, `tests/backend.test.mjs`: 5): backend routes, `401` relay auth, secret masking, owner-only bot commands, WAV headers, action extraction, Default-NO expiry = `0` sends, Scroll cancel = `0` sends, EN `MEANING:` check, timing metrics, LVGL sanitizer, input-focus guards. | **20 / 20 passing** + packed `pulse-g2.ehpk` (`69,056` bytes / `67.4 KB`, `min_app_version 2.2.10`). |

---

## Hardware Gesture Reference (SDK `0.0.16`)

| Source / Gesture | Action on Even G2 |
| :--- | :--- |
| **Right Temple / R1 Ring — Single Tap** | Open Action/Reply Drawer → Arm Default-NO Safety Gate → Tap again to **SEND NOW** |
| **Right Temple / R1 Ring — Scroll ▲ / ▼** | Browse messages / pick option / **CANCEL pending send (`0 bytes sent`)** |
| **Right Temple / R1 Ring — Hold → Release** | Record 16 kHz mono PCM WAV → `/api/stt` (Voice Reply / Lens Translate / Voice-to-Cue) |
| **Left Temple (`GLASSES_L`) — Single Tap** | Quick-toggle **Quiet Commute Shield** (`INBOX ↔ QUIET`) |
| **Left Temple (`GLASSES_L`) — Scroll / Hold** | Cycle lens target language (`EN/FR/ES/AR`) / Launch Live Lens Interpreter voice capture |
| **OS Contextual Menu (6 items)** | `Inbox HUD`, `Lens Translate`, `Cue Cards`, `Quiet Shield`, `Switch Language`, `Pin Msg to Cue` |
| **Double Tap** | Root-level `shutDownPageContainer(1)` Even OS exit dialog |

---

## Known Limitations & Judge FAQ

- **Does PulseG2 access my entire personal Telegram inbox?**
  No. In v1 it uses the official Telegram Bot API (messages sent to your bot, forwarded urgent chats, or team groups where the bot is added) as an opt-in priority lane. V2 roadmap adds an optional self-hosted MTProto bridge for full personal DMs.
- **How are remote commands and the relay protected?**
  Remote bot commands (`/brief`, `/cue`, `/shield`, `/vip`) are restricted to the owner chat ID; non-owner chats are ignored. When exposing `server/` remotely, setting `PULSEG2_RELAY_SECRET` enforces `X-PulseG2-Secret` (`401` on unauthorized POST requests).
- **Can a prompt-injected Telegram message trick the AI into sending something automatically?**
  No. Extracted Action Chips show the exact outgoing reply text and Cue Card title on the Default-NO Safety Gate screen, and nothing is transmitted unless the user explicitly taps `SEND NOW`.
- **Is Arabic natively rendered RTL on the G2 lens?**
  No. Even G2's LVGL bitmap font renders placeholder boxes (`□`) for RTL Arabic and astral emojis, so PulseG2 transliterates Arabic into Latinized ASCII on the lens while keeping original native Arabic in the Companion UI and Telegram.
- **What happens if Gemini is down, rate-limited, or connectivity drops?**
  The relay cascades `gemini-3-flash-preview` → `gemini-3.1-flash-lite-preview` → `gemini-flash-latest` → deterministic local heuristics (and supports OpenRouter). If offline, the UI stays responsive in local demo/queue mode.
- **What happens if I miss the Safety Gate countdown?**
  Under Default-NO Safe Mode (default), expiring with no tap cancels with `0 sendMessage calls`. Only users who opt in to *"Enable hands-free auto-send when Undo countdown expires"* get automatic send after timeout.
- **Can I use this while driving?**
  No. Driving interactions are neither supported nor recommended; perform consequential actions while stationary.

---

## Target Users & Viability Beyond Hackathon

- **Initial Customer Segment:** Telegram-heavy on-call engineers, event/field-operations crews, couriers, and multilingual operators who need fast priority triage when their hands are occupied.
- **Estimated Unit Economics (Assumptions Explicit):** At ~50 triaged messages/day (~400 input + ~150 output tokens each = ~0.82M tokens/month) on Flash-Lite tier pricing (~$0.10–$0.40 per 1M tokens), estimated LLM inference cost is roughly **$0.15–$0.35/user/month** *(unvalidated estimate; actual voice audio minutes add marginal cost)*.
- **Monetization Hypothesis (Unvalidated):** Free self-hosted Bring-Your-Own-Bot relay (`server/`), plus a proposed **$5–$9/month** managed HTTPS relay tier with QR pairing, calendar sync for extracted meeting intents, and optional MTProto personal-inbox bridging.

---

## License
MIT License — see [LICENSE](./LICENSE).
