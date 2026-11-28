# PulseG2 — Telegram Action Layer & Safety-Gated Voice HUD for Even Realities G2

> **PulseG2 turns live Telegram messages into explicitly confirmed, cross-lingual replies (with an on-lens English `MEANING:` check) while automatically pinning persistent reminders to the Even Realities G2 lens.**
>
> **What PulseG2 does that Even AI cannot do alone:** *Even AI answers general voice prompts, whereas PulseG2 connects an approved Telegram messaging channel to AI-assisted intent extraction, cross-lingual confirmed replies with an on-lens English meaning check, persistent G2 Cue Cards, and owner-locked remote Telegram control.*
>
> **Heads Up: Even Realities Hackathon** · Primary Track: **`Track 01: Messaging & News`** · Special Prize: **`Best Telegram Integration ($1,000)`**  
> **[▶ Watch 2:32 Live Demo (With Live Cancel Proof @ 1:24)](https://youtu.be/eCfJjNiswp0)** · **[🌐 Try 1-Click Live Web Demo (Simulated Data, Zero Keys)](https://belnadir2005.github.io/pulse-g2/)** · **[📦 Download pulse-g2.ehpk (v2.0.0 · 67.4 KB)](https://github.com/belnadir2005/pulse-g2/releases/tag/v2.0.0)**

---

## 3-Step Account Connection & Quickstart (60 Seconds)

- **1-Click Interactive Tryout (Simulated Data, Zero Keys):** Open **[https://belnadir2005.github.io/pulse-g2/](https://belnadir2005.github.io/pulse-g2/)** *(uses simulated demo data with zero keys; live Telegram + Gemini runs are shown in the 2-minute video)* and test **Default-NO Cancel (`Tap → Tap → Scroll/UNDO → sendMessage calls: 0` in simulator)** or **`▶ Run 20s Judge Demo Sequence`**.
- **Step-by-Step Live Account Connection (Real Telegram Bot + Gemini or OpenRouter):**
  1. **Create Bot & Set Owner Chat ID (30s):** Message `@BotFather` on Telegram for `TELEGRAM_BOT_TOKEN`, copy `.env.example` to `.env`, and set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID` *(required so remote commands fail closed to your chat only)*, and `GEMINI_API_KEY` or `OPENROUTER_API_KEY` *(leave blank for deterministic local heuristic fallback)*. Leave `PULSEG2_RELAY_SECRET` unset for local loopback dev (required only for remote/HTTPS relay deployments, where Companion **Setup → Optional Relay Pairing Secret** sends `X-PulseG2-Secret` on all `GET` and `POST` requests).
  2. **Start Self-Hosted Node Relay (`:8787`) + Companion (`:5173`):**
     ```powershell
     npm install
     npm run dev
     ```
  3. **Launch EvenHub G2 Simulator (second terminal) & Send Priority Messages:**
     ```powershell
     npx evenhub-simulator -g http://localhost:5173
     ```
     *(On Windows, double-click `START-SIMULATOR.bat` to launch both together. Send direct bot messages, forward urgent threads, or add your bot to a team ops group.)*

---

## Signature End-to-End Workflow (Write Quality & Safety Moat)

**English voice input → translated French/Spanish/Arabic reply → on-lens English `MEANING:` check → explicit Default-NO confirmation → live Telegram delivery → automatic persistent Cue Card:**

1. **16 kHz Cross-Lingual Voice Replies With On-Lens English `MEANING:` Check:** Hold the temple mic and speak in English to an incoming French, Spanish, or Arabic Telegram message. PulseG2 encodes 16 kHz mono PCM16LE into a 44-byte RIFF/WAV payload, transcribes and translates via `/api/stt` (Gemini native audio / OpenRouter / Whisper / local fallback), and stages **`VOICE DRAFT [EN->FR]`** showing **both** the translated outbound reply **and** its English `MEANING:` back-translation beneath it on the `576×288` lens before confirmation.
2. **Default-NO Safety Gate (Explicit Confirmation — No Telegram `sendMessage` Call on Cancel/Timeout):** Default-NO Safe Mode is **ON by default** across every outbound path with distinct countdown windows (**Action Chips: `4s`**, **Voice Drafts: `4s`**, **Smart Replies: `3s`**). The lens shows recipient, exact reply text, and extracted details:
   - **Tap** = `SEND NOW`
   - **Scroll or Timeout** = `CANCELLED` (**no Telegram `sendMessage` call is made**)
   - Hands-free auto-send on timeout is **opt-in only** via Setup.
3. **AI Action Chips (3-Tap Safety Flow → Reply + Persistent Cue Card):** Gemini 3 Flash or OpenRouter (with deterministic local heuristics when offline/zero-key) distills incoming messages to ≤12 words and extracts concrete times, deadlines, or room changes (`"Move 4pm call to 5:30?"`) into an Action Chip (`[1-TAP: ACCEPT + PIN 17:30 CUE]`). Executing the chip uses a deliberate **3-tap safety flow** (`open drawer → arm Default-NO gate → tap SEND NOW`) that dispatches the Telegram reply and auto-pins a persistent Cue Card onto the lens.

---

## Live Simulator Captures (`576×288` G2 Lens + Companion UI)

| 1. Priority Alert + AI Action Chip | 2. Default-NO Safety Gate (`4s=CANCEL`) |
| :---: | :---: |
| ![PulseG2 Priority Inbox on 576x288 G2 Lens](docs/hud-inbox.png) | ![PulseG2 Default-NO Safety Gate on G2 Lens](docs/hud-safety-gate.png) |

| 3. Confirmed Action (Replied + Auto-Pinned Cue) | 4. Companion WebView & Live Telemetry |
| :---: | :---: |
| ![PulseG2 Executed Action Confirmation](docs/hud-executed.png) | ![PulseG2 Companion WebView](docs/companion-ui.png) |

---

## Best Telegram Integration — Opt-In Bot API & Fail-Closed Remote Control

- **What PulseG2 can read:** Uses the official **Telegram Bot API + self-hosted Node relay (`server/`)** as an opt-in priority lane (direct bot chats, forwarded urgent messages, or team ops groups where the bot is added)—never storing personal MTProto session or 2FA credentials and never flooding your field of view with noisy personal groups.
- **Bidirectional Remote Control (Fail-Closed Owner Lock):** Requires explicitly configured `TELEGRAM_OWNER_CHAT_ID` (never auto-promotes the first arbitrary sender; fails closed if unset). Unauthorized chats are blocked server-side with zero state leak:
  - `/brief` — Pushes a 3-line priority digest to the G2 lens and replies in Telegram.
  - `/cue <text>` — Remotely pins a persistent Cue Card onto the glasses.
  - `/shield on` / `/shield off` — Toggles **Quiet Commute Shield** (holds low-priority chatter silently; only `[!URGENT]` and `[!VIP]` alerts break through).
  - `/vip @handle` — Promotes a sender so their alerts break through Quiet Commute Shield.

---

## Architecture & Technical Proof

```mermaid
flowchart LR
  TG["Telegram Bot API\n(Opt-In Priority Lane\n+ Fail-Closed Owner /brief /cue /shield /vip)"] <--> API["Self-Hosted Node Relay (:8787)\nserver/ · .env · GET+POST 401 Auth\nDefault-Deny Loopback/Origin 403"]
  AI["Gemini 3 Flash / OpenRouter\nFallback: Flash-Lite -> Local Heuristics"] <--> API
  API <-->|"Vite /api Proxy (or HTTPS Override)"| UI["Companion WebView (:5173)\nLive Telemetry · Simulated Pages Demo"]
  UI <--> CTRL["PulseG2 Controller\nDefault-NO Gate (4s/3s) · 16kHz PCM->WAV"]
  CTRL -->|"120ms Serialized BLE Queue\n3 Zones + 6 OS Menu Items"| SDK["@evenrealities/even_hub_sdk v0.0.16"]
  SDK <-->|"EventSourceType (L / R / Ring)\n+ 16kHz audioEvent PCM"| G2["Even Realities G2 /\nevenhub-simulator (-g)"]
```

- **Prompt-Injection Defense (Verified What Code Enforces):** Untrusted Telegram text is used solely for structured JSON extraction (`summary12w`, `priority`, `actionIntent`) and cannot invoke `/api/telegram/send` directly. Every extracted reply/action is displayed verbatim behind the Default-NO confirmation gate requiring an explicit tap, and non-owner remote commands are blocked server-side. Verified by automated Vitest regression tests (`tests/pulseg2.test.ts` & `tests/backend.test.mjs`).

| Layer | Implemented Details | Verified Evidence & Exact Numbers |
| :--- | :--- | :--- |
| **Hardened Self-Hosted Relay (`server/`)** | Local single-user Node HTTP relay (`:8787`), `.env` auto-loading, masked `/api/config`, fail-closed `TELEGRAM_OWNER_CHAT_ID`, `PULSEG2_RELAY_SECRET` enforced on **both `GET` and `POST`** sensitive routes (`401`), **default-deny non-loopback `Host` & foreign `Origin` (`403`, no wildcard CORS)** when secret is unset. | **`8/8`** backend security & route tests (`tests/backend.test.mjs`) + live loopback & secret smoke tests + `0` API keys or external URLs in `dist/assets/*.js`. |
| **G2 Display & SDK `0.0.16` (`src/hud/`)** | 3-zone `576×288` layout (`zOrderIndex` 1..3, `textColor` 2 chrome vs 4 body), 6-item `MenuContainerProperty` (`<= 32` UTF-8 bytes), 120ms serialized BLE queue, protobuf zero-value `CLICK_EVENT` guard, `EventSourceType` (`GLASSES_R`, `GLASSES_L`, `RING`), LVGL Arabic-to-Latin/emoji sanitizer. | **Verified in `evenhub-simulator` (v0.9.5, `0` console errors) + official SDK container validator.** |
| **Measured Latencies (Simulator, Live APIs)** | Real Telegram Bot API + live Gemini (`gemini-3-flash-preview`, with faster `gemini-3.1-flash-lite-preview` & OpenRouter options) + 16 kHz PCM16LE → 44-byte RIFF/WAV `/api/stt`. | **AI Triage (simulator, `n=5` live Gemini 3 Flash trials):** median **`4.09s`** (`3.79s–6.48s`; dominated by Gemini structured JSON round-trip). **Narrated demo `Alert→Sent`:** `18s–32s` (includes human narration/reading pause). **3-tap gate mechanics (simulator):** `0.77s`. **Telegram `getMe`:** `159ms`. |
| **Automated Tests & `.ehpk` Bundle** | **`25 / 25` passing Vitest tests** (`tests/backend.test.mjs`: `8`, `tests/pulseg2.test.ts`: `17`) verifying `GET`+`POST` `401` auth, `403` foreign Origin/non-loopback Host, fail-closed owner lock, all 4 non-owner commands blocked, prompt-injection zero-send guard, Default-NO expiry/scroll cancel (`sendMessage calls: 0` in simulator/tests), EN `MEANING:` check, WAV headers, LVGL sanitizer, and input-focus guards. | **`25 / 25` passing** · Valid **`pulse-g2.ehpk` (`69,056` bytes / `67.4 KB`, `min_app_version 2.2.10`)** attached to Release **`v2.0.0`**. *The `.ehpk` frontend bundle is unchanged; the post-release relay hardening (`43f7cd9`) is live on `main`.* |
| **Live 1-Click Web Demo (GitHub Pages)** | Static Zero-Key build (`https://belnadir2005.github.io/pulse-g2/`) with simulated demo data for instant judge evaluation. | **Verified Live:** HTTP `200`, `0` console errors, `0` failed requests, Default-NO Cancel (`sendMessage calls: 0` in simulator), 1-Tap Confirm, and 20s Demo Sequence passing. |

---

## Hardware Gesture Reference (SDK `0.0.16`)

| Source / Gesture | Action on Even G2 |
| :--- | :--- |
| **Right Temple / R1 Ring — Single Tap** | Open Action/Reply Drawer → Arm Default-NO Safety Gate (`4s` chip/voice, `3s` smart reply) → Tap again to **SEND NOW** |
| **Right Temple / R1 Ring — Scroll ▲ / ▼** | Browse messages / pick option / **CANCEL pending send (no Telegram `sendMessage` call)** |
| **Right Temple / R1 Ring — Hold → Release** | Record 16 kHz mono PCM WAV → `/api/stt` (Voice Reply / Lens Translate / Voice-to-Cue) |
| **Left Temple (`GLASSES_L`) — Single Tap** | Quick-toggle **Quiet Commute Shield** (`INBOX ↔ QUIET`) |
| **Left Temple (`GLASSES_L`) — Scroll / Hold** | Cycle lens target language (`EN/FR/ES/AR`) / Launch Live Lens Interpreter voice capture |
| **OS Contextual Menu (6 items)** | `Inbox HUD`, `Lens Translate`, `Cue Cards`, `Quiet Shield`, `Switch Language`, `Pin Msg to Cue` |
| **Double Tap** | Root-level `shutDownPageContainer(1)` Even OS exit dialog |

---

## Honest Limitations, Originality & Roadmap

- **Honest Limitations:** Verified in **`evenhub-simulator` (v0.9.5)** with real Telegram and Gemini APIs; **not yet tested on physical Even G2 hardware**. Scope is an opt-in Telegram Bot API priority lane (not unrestricted full-account personal-inbox MTProto), designed as a foreground-only focus mode for stationary glances or brief hands-busy checks (**never for driving**). The self-hosted relay (`server/`) is a single-user local relay, not a multi-tenant production cloud service.
- **Originality & Pre-Existing Libraries (Built Nov 25–28, 2026 during the Nov 23–29 Hackathon):** 100% of PulseG2's code (`src/`, `server/`, `tests/`, `scripts/`) was written during the hackathon window using standard open-source dependencies (`@evenrealities/even_hub_sdk`, `@evenrealities/evenhub-cli`, `@evenrealities/evenhub-simulator`, `vite`, `typescript`, `vitest`, `jsdom`).
- **Estimated Unit Economics & Roadmap:** At ~50 triaged messages/day × (~400 input + ~150 output = ~550 tokens/msg) ≈ **0.825M tokens/user/month** × ~\$0.10–\$0.40/1M (Flash-Lite tier) ≈ **\$0.08–\$0.33/user/month estimated** *(unvalidated estimate; voice audio minutes add marginal STT cost)*. Roadmap Milestone 1: **QR-code pairing for mobile `.ehpk` → self-hosted HTTPS relay** + physical Even G2 hardware testing; Milestone 2: optional self-hosted MTProto personal-DM bridge.

---

## License
MIT License — see [LICENSE](./LICENSE).
