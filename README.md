# PulseG2 v2 — Multilingual Action-Intent, 16 kHz Voice & Remote Telegram HUD for Even Realities G2

> **Built for the Heads Up: Even Realities Hackathon**  
> **Tracks Targeted:** `Track 04: AI Assistants & Work` (Primary) + `Track 01: Messaging & News` (Secondary) + `Special Prize: Best Telegram Integration`  
> **Hardware Target:** Even Realities G2 (`576×288` 4-bit green micro-LED) · `@evenrealities/even_hub_sdk@0.0.16`

**PulseG2 v2** turns **Even Realities G2** smart glasses into an ultra-fast, eyes-up **Multilingual Action-Intent Telegram HUD, 16 kHz Voice-to-Sender-Language Pipeline, 3-Second Hardware Undo Guard, and Remote-Controlled Cue Deck**—backed by a local Node proxy server (`server/`) so API keys never enter the WebView client bundle.

---

## Live Hardware Simulator Captures (`576×288` G2 Lens + Companion UI)

| 1. Priority Inbox + 1-Tap Action Extraction | 2. 1-Tap Action & Smart Reply Drawer |
| :---: | :---: |
| ![PulseG2 Priority Inbox on 576x288 G2 Lens](docs/hud-inbox.png) | ![PulseG2 Action & Reply Drawer on G2 Lens](docs/hud-action-drawer.png) |

| 3. Executed Action (Replied + Auto-Pinned Cue) | 4. Companion WebView & Live Status Pills |
| :---: | :---: |
| ![PulseG2 Executed Action Confirmation](docs/hud-executed.png) | ![PulseG2 Companion WebView](docs/companion-ui.png) |

---

## Why PulseG2 Beats Basic "Summary + 3 Replies" Clones

| Judging Criterion | How PulseG2 v2 Excels |
| :--- | :--- |
| **Usefulness (30%)** | **Action-Intent Extraction:** Incoming Telegram messages with meeting times, deadlines, or locations (`"Move 4pm call to 5:30?"`, `"Send pitch deck before 6"`) automatically generate a **`[1-TAP: ACCEPT + PIN 17:30 CUE]`** chip—1 tap **both** replies on Telegram **and** pins a Cue Card onto your G2 glasses. |
| **Read / Write (25%)** | **Deep Bidirectional Telegram + Remote Bot Commands:** Send `/brief`, `/shield on|off`, `/cue <text>`, or `/vip @handle` from your phone to control your glasses remotely—plus 1-tap actions, smart replies, and confirmed voice replies back to Telegram. |
| **Tech Execution (20%)** | **Zero-Key-Leak Backend Proxy + SDK `0.0.16` Mastery:** All Telegram Bot API, Gemini 3 Flash / OpenRouter AI, and `/api/stt` calls route through `server/` (auto-loading `.env` / `.env.local`). Zero external API URLs or secrets exist in `dist/`. Uses `EventSourceType` (`GLASSES_R`, `GLASSES_L`, `RING`), 6-item `MenuContainerProperty`, 120ms serialized BLE queue, and protobuf zero-value `CLICK_EVENT` safety. |
| **Display / Voice UX (15%)** | **Real 16 kHz PCM → RIFF/WAV → Auto-Matched Reply Language:** Captures raw 16 kHz mono PCM from G2 `audioEvent` (with live PC/WebView2 mic capture in simulator), encodes a 44-byte RIFF/WAVE payload, and lets you speak in English while **automatically translating your `VOICE DRAFT` into the sender's language (`FR` / `ES` / `AR` / `EN`)** with LVGL-safe ASCII/Latinized Arabic in strict 3-zone brightness hierarchy (`textColor` 2 vs 4). |
| **Safety (10%)** | **3-Second Hardware Undo Guard + Zero Blind-Sends + Quiet Commute Shield:** Every outbound action, smart reply, or confirmed voice draft enters a **3-second live hardware countdown** (`Scroll: UNDO CANCEL \| Tap: SEND NOW`) before touching Telegram. Voice replies never blind-send, and Quiet Commute Shield holds low-priority chatter silently while letting `[!URGENT]` / `[!VIP]` alerts break through. |

---

## Architecture

```mermaid
flowchart LR
  TG["Telegram Bot API\n(getMe / getUpdates / sendMessage\n+ /brief /shield /cue /vip)"] <--> API["PulseG2 Node Backend (:8787)\nserver/ · Auto-loads .env / .env.local\n/api/telegram/* · /api/ai/* · /api/stt"]
  AI["Gemini 3 Flash (Audio STT + AI)\nor OpenRouter + Zero-Key Heuristic"] <--> API
  API <-->|"Vite /api proxy (Zero CORS)"| UI["Companion WebView (:5173)\nPaste/Test Setup + 5 Live Pills\n+ 20s Judge Demo Sequence"]
  UI <--> CTRL["PulseG2 Controller\n(16kHz PCM->WAV + Action-Intent)"]
  CTRL -->|"120ms Serialized BLE Queue\n3 Zones + 6 OS Menu Items"| SDK["@evenrealities/even_hub_sdk v0.0.16"]
  SDK <-->|"EventSourceType (L / R / Ring)\n+ 16kHz audioEvent PCM"| G2["Even Realities G2 /\nevenhub-simulator (-g)"]
```

---

## Quick Start (Under 60 Seconds — Works With Zero API Keys or Live Bot)

### Prerequisites
- **Node.js 20.17+, 22.13+, or 24+**

### 1. Optional: Configure Live Keys in `.env` (Auto-Loaded by Backend)
Copy `.env.example` to `.env` in the project root (`.env` is gitignored):
```dotenv
TELEGRAM_BOT_TOKEN=123456789:YOUR_BOTFATHER_TOKEN
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
# Or use OPENROUTER_API_KEY=sk-or-v1-...
```
*(No keys? Leave `.env` blank—**Zero-Key Instant Demo Mode** and the **1-Click 20s Judge Demo Sequence** work out of the box. You can also paste and live-test keys directly in the **Setup & Live Keys** tab.)*

### 2. Install & Launch Backend + Companion + Simulator
```powershell
npm install
npm run dev
```
In a second terminal:
```powershell
npx evenhub-simulator -g http://localhost:5173
```
*(On Windows, double-click `START-SIMULATOR.bat` to launch Backend `:8787`, Vite `:5173`, and `evenhub-simulator -g` together.)*

### 3. Run Automated Tests & Re-Pack `.ehpk`
```powershell
npm test          # 16 Vitest tests: backend routes, PCM->WAV, Action-Intent, LVGL, input guards
npm run pack      # Runs tsc --noEmit, vite build, and stamps pulse-g2.ehpk
```

---

## Hardware Gesture Reference (SDK `0.0.16`)

| Source / Gesture | Action on Even G2 |
| :--- | :--- |
| **Right Temple / R1 Ring — Single Tap** | Open Action & Smart Reply Drawer → Tap again to **Execute 1-Tap Action (Reply + Pin Cue)** or **Confirm Voice Draft** |
| **Right Temple / R1 Ring — Scroll ▲ / ▼** | Browse messages / pick reply / cycle language (`TRANSLATE`) / cancel Voice Draft |
| **Right Temple / R1 Ring — Hold → Release** | Capture 16 kHz mono PCM WAV → `/api/stt` (Voice Reply / Live Translate / Voice-to-Cue) |
| **Left Temple (`GLASSES_L`) — Single Tap** | Quick-toggle **Quiet Commute Shield** (`INBOX ↔ QUIET`) |
| **Left Temple (`GLASSES_L`) — Scroll** | Quick-cycle **Lens Translation Language** (`EN → FR → ES → AR`) |
| **Left Temple (`GLASSES_L`) — Hold** | Instant **Live Lens Interpreter** voice capture |
| **OS Contextual Menu (6 items)** | `Inbox HUD`, `Lens Translate`, `Cue Cards`, `Quiet Shield`, `Switch Language`, `Pin Msg to Cue` |
| **Double Tap** | Root-level `shutDownPageContainer(1)` Even OS exit dialog |

---

## Open-Source & License
- Built from scratch during the hackathon using `@evenrealities/even_hub_sdk` (`MIT`), `vite` (`MIT`), `typescript` (`Apache-2.0`), and native Node.js HTTP (`server/`).
- Released under the **[MIT License](./LICENSE)**.
