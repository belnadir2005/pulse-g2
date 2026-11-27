# PulseG2 — Telegram Action Layer & Safety-Gated Voice HUD for Even Realities G2

> **Answer the one urgent Telegram message that matters while your hands are busy—without touching your phone, with a Default-NO safety gate (0 bytes sent on cancel) and two-way Telegram remote control.**
>
> **Heads Up: Even Realities Hackathon** · Primary Track: **`Track 01: Messaging & News`** *(or `Track 04: AI Assistants & Work`)* · Special Prize Target: **`Best Telegram Integration`**

---

## 3-Step Quickstart (60 Seconds)

1. **Install & launch Backend (`:8787`) + Companion (`:5173`):**
   ```powershell
   npm install
   npm run dev
   ```
   *(Optional: copy `.env.example` to `.env` and add `TELEGRAM_BOT_TOKEN` + `GEMINI_API_KEY`. Leave blank to run in **Zero-Key Demo Mode** for instant evaluation without credentials.)*
2. **Open the Even Realities G2 Simulator (in a second terminal):**
   ```powershell
   npx evenhub-simulator -g http://localhost:5173
   ```
   *(On Windows, double-click `START-SIMULATOR.bat` to launch both automatically.)*
3. **See the full workflow:** Send a message to your bot (or click **`▶ Run 20s Judge Demo Sequence`**), arm a 1-tap Action Chip, test **Scroll = Cancel (`sendMessage calls: 0`)**, then **Tap = Send Now** to dispatch the reply and auto-pin a Cue Card.

> **Using the packaged `.ehpk` on a phone:** `pulse-g2.ehpk` contains zero API keys and connects to `server/` via the configurable **Backend URL Override** field in **Setup & Live Keys** (local LAN IP, tunnel, or any standard HTTPS Node deployment).

---

## Why PulseG2 Belongs on Even G2 (Not a Phone or Watch)

When you are commuting, walking between meetings, or working with busy hands, pulling out a phone breaks eyes-up flow—yet dumping long chat threads onto a `576×288` monochrome lens is unreadable and unsafe.

PulseG2 turns an **opt-in Telegram priority lane** into a fast, reversible **decision → action → reminder** loop:
1. **1-Tap Action Chips + Auto-Pinned Cue Cards:** Instead of passive summaries, AI extracts concrete meeting times, deadlines, or room changes (`"Move 4pm call to 5:30?"`) into a single executable chip (`[1-TAP: ACCEPT + PIN 17:30 CUE]`). Confirming it **both** replies on Telegram **and** saves a persistent Cue Card on your glasses.
2. **Default-NO Hardware Safety Gate (`0 bytes sent on cancel`):** Nothing is sent to Telegram without explicit confirmation. Every outbound Action Chip, Smart Reply, or Voice Draft enters a visible countdown on the lens showing recipient, text, and extracted action:
   - **Default-NO Safe Mode (ON by default):** **Tap = SEND NOW**; **Scroll or Timeout = CANCEL (`0 sendMessage calls`)**.
   - **Optional Hands-Free Undo Window:** Users who prefer hands-free timeout delivery can explicitly toggle *"Enable hands-free auto-send when Undo countdown expires"* in Setup (**Scroll = UNDO (`0 bytes sent`), Tap = SEND NOW, timeout = send**).
3. **16 kHz Voice Reply in the Sender's Language (With English Meaning Check):** Hold the temple mic, speak in English to a French, Spanish, or Arabic message, and PulseG2 stages a `VOICE DRAFT [EN->FR]` showing **both** the outbound reply **and** its English meaning beneath it (`MEANING: "..."`) before you tap to confirm. *(The same 16 kHz audio pipeline also powers Live Lens Interpreter and Voice-to-Cue modes.)*

---

## Live Simulator Captures (`576×288` G2 Lens + Companion UI)

| 1. Priority Alert + 1-Tap Action Chip | 2. Action & Smart Reply Drawer |
| :---: | :---: |
| ![PulseG2 Priority Inbox on 576x288 G2 Lens](docs/hud-inbox.png) | ![PulseG2 Action & Reply Drawer on G2 Lens](docs/hud-action-drawer.png) |

| 3. Executed Action (Replied + Auto-Pinned Cue) | 4. Companion UI & Live Telemetry Pills |
| :---: | :---: |
| ![PulseG2 Executed Action Confirmation](docs/hud-executed.png) | ![PulseG2 Companion WebView](docs/companion-ui.png) |

---

## Best Telegram Integration — "Telegram as Your Glasses' Command Line"

PulseG2 uses the **Telegram Bot API intentionally as an Opt-In Priority Bridge** (direct bot chats, forwarded urgent messages, or team ops groups where the bot is added) so hundreds of noisy personal group chats never flood your field of view while moving.

Communication is genuinely **two-way**:
- **Glasses → Telegram:** 1-tap Action Chips, Smart Replies, and confirmed 16 kHz Voice Replies (auto-translated into the sender's language) dispatched server-side via `POST /api/telegram/send`.
- **Telegram → Glasses (Remote Bot Commands):**
  - `/brief` — Pushes a 3-line priority digest onto the G2 lens and replies with the summary in Telegram.
  - `/cue <text>` — Remotely pins a persistent Cue Card directly onto the glasses.
  - `/shield on` / `/shield off` — Toggles **Quiet Commute Shield** on the glasses (holds low-priority chatter silently; only `[!URGENT]` and `[!VIP]` alerts break through).
  - `/vip @handle` — Promotes a sender so their alerts break through Quiet Commute Shield.
- **Server-Side Keys Only:** Telegram Bot Token and Gemini/OpenRouter keys live strictly in `.env` (or runtime backend memory on `:8787`). `GET /api/config` returns masked values only, and `dist/` contains zero external API URLs or secrets.

---

## Architecture

```mermaid
flowchart LR
  TG["Telegram Bot API\n(Opt-In Priority Bridge\n+ /brief /cue /shield /vip)"] <--> API["Sovereign Node Relay (:8787)\nserver/ · Auto-loads .env\n/api/telegram/* · /api/ai/* · /api/stt"]
  AI["Gemini 3 Flash (AI + Audio STT)\nFallback: Flash-Lite -> Local Heuristics"] <--> API
  API <-->|"Vite /api Proxy (or HTTPS URL in .ehpk)"| UI["Companion WebView (:5173)\nLive Metrics · Paste/Test · Setup"]
  UI <--> CTRL["PulseG2 Controller\nDefault-NO Safety Gate · 16kHz PCM->WAV"]
  CTRL -->|"120ms Serialized BLE Queue\n3 Zones + 6 OS Menu Items"| SDK["@evenrealities/even_hub_sdk v0.0.16"]
  SDK <-->|"EventSourceType (L / R / Ring)\n+ 16kHz audioEvent PCM"| G2["Even Realities G2 /\nevenhub-simulator (-g)"]
```

---

## Technical Evidence & Honest Verification Matrix

| Layer | What Is Implemented | Verification Status |
| :--- | :--- | :--- |
| **Security & Backend Proxy (`server/`)** | Zero-dependency Node HTTP relay (`:8787`), `.env` / `.env.local` loader, masked `/api/config`, zero external URLs/keys in `dist/`. | **Verified:** Automated backend tests + static scan of `dist/assets/*.js`. *(Note: designed as a local/sovereign relay; production multi-user hosting requires HTTPS + user auth.)* |
| **G2 Display & SDK `0.0.16` (`src/hud/`)** | 3-zone `576×288` layout (`zOrderIndex` 1..3, `textColor` 2 chrome vs 4 body), 6-item `MenuContainerProperty` (`<= 32` UTF-8 bytes), 120ms serialized BLE queue, protobuf zero-value `CLICK_EVENT` guard, `EventSourceType` (`GLASSES_R`, `GLASSES_L`, `RING`), LVGL Arabic/emoji sanitizer. | **Verified in `evenhub-simulator` (v0.9.5) + SDK container validator.** **Not yet tested on a physical G2 hardware unit.** |
| **16 kHz Audio & Voice (`src/audio/`, `server/stt.mjs`)** | Raw 16 kHz mono PCM16LE buffering from `audioEvent` + desktop/WebView2 PC mic downsampling, 44-byte RIFF/WAVE encoding, Gemini native audio STT, EN meaning check on translated drafts. | **Verified:** WAV header unit tests + live PC mic → Gemini 3 Flash transcription in simulator. **Physical G2 temple mic not yet tested.** |
| **Live External APIs** | Real Telegram Bot API (`getMe`, `getUpdates`, `sendMessage`) + real Gemini (`gemini-3-flash-preview` with fallback to `gemini-3.1-flash-lite-preview` and local heuristics) + live `Alert→Sent` & triage latency instrumentation. | **Verified live** end-to-end against real Telegram mobile/desktop chat and Gemini API; Zero-Key Demo Mode verified offline. |
| **Automated Test Suite (`npm test`)** | **18 passing Vitest tests** (`tests/pulseg2.test.ts`, `tests/backend.test.mjs`): backend routes, secret masking, WAV headers, action extraction, Default-NO expiry = 0 sends, cancel = 0 sends, back-translation, timing metrics, LVGL sanitizer, input-focus guards. | **18 / 18 passing** + valid `pulse-g2.ehpk` (`npm run pack`). *(Unit/simulator tests do not replace physical BLE & capacitive-touch testing.)* |

---

## Hardware Gesture Reference (SDK `0.0.16`)

| Source / Gesture | Action on Even G2 |
| :--- | :--- |
| **Right Temple / R1 Ring — Single Tap** | Open Action/Reply Drawer → Arm Default-NO Safety Gate → Tap again to **SEND NOW** |
| **Right Temple / R1 Ring — Scroll ▲ / ▼** | Browse messages / pick option / **CANCEL pending send (0 bytes sent)** |
| **Right Temple / R1 Ring — Hold → Release** | Record 16 kHz mono PCM WAV → `/api/stt` (Voice Reply / Lens Translate / Voice-to-Cue) |
| **Left Temple (`GLASSES_L`) — Single Tap** | Quick-toggle **Quiet Commute Shield** (`INBOX ↔ QUIET`) |
| **Left Temple (`GLASSES_L`) — Scroll / Hold** | Cycle lens target language (`EN/FR/ES/AR`) / Launch Live Lens Interpreter voice capture |
| **OS Contextual Menu (6 items)** | `Inbox HUD`, `Lens Translate`, `Cue Cards`, `Quiet Shield`, `Switch Language`, `Pin Msg to Cue` |
| **Double Tap** | Root-level `shutDownPageContainer(1)` Even OS exit dialog |

---

## Known Limitations & Judge FAQ

- **Does PulseG2 read my entire personal Telegram account?**
  No—and intentionally so in v1. It uses the official Telegram Bot API as an **opt-in priority channel** (messages sent to your bot, forwarded urgent chats, or team groups where the bot is added). V2 roadmap adds an optional self-hosted MTProto bridge for full personal DMs.
- **How does `pulse-g2.ehpk` reach the backend when away from a laptop?**
  The Companion Setup tab includes a **Backend URL Override** field. Locally it uses `:8787`; for mobile standalone use, `server/index.mjs` deploys as a single zero-dependency Node process behind any HTTPS domain or tunnel.
- **Is Arabic natively rendered RTL on the G2 lens?**
  No. Because Even G2's LVGL bitmap font renders missing-glyph boxes (`□`) for RTL Arabic and astral emojis, PulseG2 transliterates Arabic into clean Latinized ASCII on the `576×288` lens while preserving the original native Arabic text in the Companion UI and outbound Telegram messages.
- **What if Gemini is unavailable, rate-limited, or preview model names change?**
  The backend automatically cascades `gemini-3-flash-preview` → `gemini-3.1-flash-lite-preview` → `gemini-flash-latest` → deterministic local heuristics, and also supports OpenRouter (`OPENROUTER_API_KEY`).
- **What happens if I don't react to a Safety Gate countdown?**
  In **Default-NO Safe Mode** (enabled by default), expiring with no tap **cancels safely (`0 sendMessage calls`)**. Only users who opt in to *"Enable hands-free auto-send when Undo countdown expires"* get automatic send after timeout.
- **Is it safe for commuting or driving?**
  PulseG2 is designed for stationary glances and walking with Quiet Commute Shield active—**never for driving**. Because Even OS runs one foreground app at a time, PulseG2 delivers alerts only while active.

---

## Target Users & Viability Beyond Hackathon

- **Initial Target Users:** On-call engineers, event/field operations crews, couriers, and multilingual founders who already coordinate urgent work in Telegram groups and cannot safely pull out a phone every 5 minutes.
- **Unit Economics & Path to Product:** Using Gemini Flash-Lite (`gemini-3.1-flash-lite-preview`) on short ≤12-word triage payloads costs well under \$0.50/user/month at typical daily alert volume. **Free tier:** Bring-Your-Own-Bot + self-hosted local/sovereign relay (`server/`). **Paid tier (\$5–\$9/month):** Managed HTTPS relay with QR pairing, calendar sync for extracted meeting intents, and optional MTProto bridge.

---

## License
MIT License — see [LICENSE](./LICENSE).
