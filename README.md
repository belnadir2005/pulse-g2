# PulseG2 — Telegram Action Layer & Safety-Gated Voice HUD for Even Realities G2

> **What PulseG2 does that Even AI cannot do alone:** *PulseG2 turns live Telegram messages into explicitly confirmed, cross-lingual replies (with an on-lens English `MEANING:` check) that also pin persistent reminders to your lens—which Even AI cannot do on its own.*
>
> **Heads Up: Even Realities Hackathon** · Primary Track: **`Track 01 (Messaging & News)`** · Secondary Track: **`Track 04 (AI Assistants & Work — OpenRouter / Gemini)`** · Special Prize: **`Best Telegram Integration`**  
> **[▶ Watch 2-Min Live Demo](https://youtu.be/__FwQKx9qJ8)** · **[🌐 Try 1-Click Live Web Demo (Simulated Data, Zero Keys)](https://belnadir2005.github.io/pulse-g2/)** · **[📦 Download pulse-g2.ehpk (v2.0.0 · 67.4 KB)](https://github.com/belnadir2005/pulse-g2/releases/tag/v2.0.0)**

*(Safety notice: designed as a deliberate focus session for stationary glances or brief hands-busy checks while walking—**never for driving**. All live API and display checks were verified in **`evenhub-simulator` (v0.9.5)**; physical Even G2 hardware has not yet been tested.)*

---

## 3-Step Account Connection & Quickstart (60 Seconds)

- **Instant Simulated Tryout (No Keys Needed):** Open the **[1-Click Live Web Demo](https://belnadir2005.github.io/pulse-g2/)** *(uses simulated demo data with zero keys; live Telegram + Gemini runs are shown in the 2-minute video)* and click **`▶ Run 20s Judge Demo Sequence`**, or test **Default-NO Cancel (`sendMessage calls: 0`)** directly in your browser.
- **Live Account Connection (Real Telegram Bot + Gemini or OpenRouter):**
  1. **Create a Bot & Set Owner Chat ID (30s):** Message `@BotFather` on Telegram for `TELEGRAM_BOT_TOKEN`, copy `.env.example` to `.env`, and set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_CHAT_ID` *(required so remote commands fail closed to your chat only)*, and either `GEMINI_API_KEY` or `OPENROUTER_API_KEY` *(Track 04 qualifying provider; leave blank for local heuristic mode)*.
  2. **Start Self-Hosted Relay (`:8787`) + Companion (`:5173`):**
     ```powershell
     npm install
     npm run dev
     ```
  3. **Launch EvenHub G2 Simulator (in a second terminal) & Forward Priority Chats:**
     ```powershell
     npx evenhub-simulator -g http://localhost:5173
     ```
     *(On Windows, double-click `START-SIMULATOR.bat` to launch both together. Send direct messages, forward urgent threads, or add your bot to a team ops group.)*

> **Standalone `.ehpk` backend reachability:** `pulse-g2.ehpk` (`69,056` bytes / `67.4 KB`) contains zero API keys and connects to `server/` via **Setup → Backend URL Override** + **`PULSEG2_RELAY_SECRET` (`X-PulseG2-Secret`)**. *(Verified locally on Vite `:5173` → `:8787`; external HTTPS mobile `.ehpk` pairing is configurable via QR-pairing roadmap Milestone 1 and not yet tested on a separate physical device.)*

---

## Core Differentiators (Leading With Cross-Lingual Write Safety)

Because Even OS runs one foreground app at a time, PulseG2 is built as a **deliberate focus mode** when your hands are busy:

1. **16 kHz Cross-Lingual Voice Replies With On-Lens English `MEANING:` Verification (Unique Moat):** Hold the temple mic and speak in English to an incoming French, Spanish, or Arabic Telegram message. PulseG2 encodes 16 kHz mono PCM16LE into a 44-byte RIFF/WAV payload, transcribes & translates via `/api/stt` (Gemini native audio / OpenRouter / Whisper / local fallback), and stages **`VOICE DRAFT [EN->FR]`** showing **both** the translated outbound reply **and** its English `MEANING:` back-translation directly beneath it on the `576×288` lens before Default-NO confirmation.
2. **Default-NO Safety Gate (Explicit Confirmation — No Telegram `sendMessage` Call on Cancel/Timeout):** Default-NO Safe Mode is **ON by default** for every outbound workflow with verified countdown windows (**Action Chips: `4s`**, **Voice Drafts: `4s`**, **Smart Replies: `3s`**). The lens shows the exact recipient, outgoing reply text, and extracted action details:
   - **Tap** = `SEND NOW`
   - **Scroll or Timeout** = `CANCELLED` (**no Telegram `sendMessage` API call is made**)
   - Hands-free auto-send on timeout is **opt-in only** via Setup.
3. **AI Action Chips (Reply + Persistent Cue Card in a 3-Tap Safety Flow):** Gemini 3 Flash or OpenRouter distills urgent messages to ≤12 words and extracts concrete meeting times, deadlines, or room changes (`"Move 4pm call to 5:30?"`) into an Action Chip (`[1-TAP: ACCEPT + PIN 17:30 CUE]`). The deliberate hardware safety flow is **3 taps** (`open drawer → arm Default-NO gate → tap SEND NOW`), which both dispatches the Telegram reply and pins a persistent Cue Card to the glasses.

---

## Live Simulator Captures (`576×288` G2 Lens + Companion UI)

| 1. Priority Alert + AI Action Chip | 2. Default-NO Safety Gate (`4s=CANCEL`) |
| :---: | :---: |
| ![PulseG2 Priority Inbox on 576x288 G2 Lens](docs/hud-inbox.png) | ![PulseG2 Default-NO Safety Gate on G2 Lens](docs/hud-safety-gate.png) |

| 3. Confirmed Action (Replied + Auto-Pinned Cue) | 4. Companion WebView & Live Telemetry |
| :---: | :---: |
| ![PulseG2 Executed Action Confirmation](docs/hud-executed.png) | ![PulseG2 Companion WebView](docs/companion-ui.png) |

---

## Best Telegram Integration — Opt-In Bot API vs Full-Account MTProto

- **What PulseG2 can read (deliberate least-privilege scope):** PulseG2 uses the official **Telegram Bot API + self-hosted Node relay (`server/`)** as an opt-in priority lane—reading only direct messages to your bot, urgent messages you forward to it, or ops groups where you add the bot. Unlike full-account MTProto clients, **zero personal Telegram session tokens or 2FA credentials are ever stored**, and noisy personal group chats never blind your field of view while walking. *(An optional self-hosted MTProto bridge is a single-line post-hackathon roadmap item.)*
- **Bidirectional Control (Fail-Closed Owner Lock):** Remote bot commands require an explicitly configured `TELEGRAM_OWNER_CHAT_ID` (never auto-promoting the first arbitrary sender; fails closed if unset). Unauthorized chat IDs are blocked server-side with zero state leak:
  - `/brief` — Pushes a 3-line priority digest to the G2 lens and replies in Telegram.
  - `/cue <text>` — Remotely pins a persistent Cue Card onto the glasses.
  - `/shield on` / `/shield off` — Toggles **Quiet Commute Shield** (holds low-priority chatter silently; only `[!URGENT]` and `[!VIP]` alerts break through).
  - `/vip @handle` — Promotes a sender so their alerts break through Quiet Commute Shield.

---

## Architecture & Prompt-Injection Safety

```mermaid
flowchart LR
  TG["Telegram Bot API\n(Opt-In Priority Lane\n+ Fail-Closed Owner /brief /cue /shield /vip)"] <--> API["Self-Hosted Node Relay (:8787)\nserver/ · .env · GET+POST 401 Auth\nDefault-Deny Loopback/Origin 403"]
  AI["Gemini 3 Flash / OpenRouter\nFallback: Flash-Lite -> Local Heuristics"] <--> API
  API <-->|"Vite /api Proxy (or HTTPS Override)"| UI["Companion WebView (:5173)\nLive Telemetry · Simulated Pages Demo"]
  UI <--> CTRL["PulseG2 Controller\nDefault-NO Gate (4s/3s) · 16kHz PCM->WAV"]
  CTRL -->|"120ms Serialized BLE Queue\n3 Zones + 6 OS Menu Items"| SDK["@evenrealities/even_hub_sdk v0.0.16"]
  SDK <-->|"EventSourceType (L / R / Ring)\n+ 16kHz audioEvent PCM"| G2["Even Realities G2 /\nevenhub-simulator (-g)"]
```

- **Prompt-Injection Defense (Verified What Code Enforces):** Untrusted Telegram message text is sent to Gemini/OpenRouter strictly for structured JSON distillation (`summary12w`, `priority`, `actionIntent`), and **can never trigger an outbound Telegram `sendMessage` call directly**. Every extracted chip or reply is rendered verbatim (recipient + exact reply text + cue title) behind the **Default-NO Safety Gate** requiring an explicit human tap, and non-owner remote commands are blocked server-side (`TELEGRAM_OWNER_CHAT_ID`). Verified by automated Vitest regression tests (`tests/pulseg2.test.ts` & `tests/backend.test.mjs`).

---

## Technical Evidence & Verification Matrix

*Hardware note: All display, gesture, latency, and audio checks below were verified in **`evenhub-simulator` (v0.9.5)** and automated Vitest tests. **Physical Even G2 hardware has not yet been tested.***

| Layer | Implemented Details | Verified Evidence & Exact Numbers |
| :--- | :--- | :--- |
| **Hardened Self-Hosted Relay (`server/`)** | Local Node HTTP relay (`:8787`), `.env` auto-loading, masked `/api/config`, fail-closed `TELEGRAM_OWNER_CHAT_ID` (never auto-enrolls first stranger), `PULSEG2_RELAY_SECRET` enforced on **both `GET` and `POST`** sensitive routes (`401`), **default-deny non-loopback `Host` & foreign `Origin` (`403`, no wildcard CORS)** when secret is unset, zero external API URLs or secrets in `dist/`. | **Verified:** `8/8` backend security & route tests (`tests/backend.test.mjs`) + static scan of `dist/assets/*.js` (`0` leaks). |
| **G2 Display & SDK `0.0.16` (`src/hud/`)** | 3-zone `576×288` layout (`zOrderIndex` 1..3, `textColor` 2 chrome vs 4 body), 6-item `MenuContainerProperty` (`<= 32` UTF-8 bytes), 120ms serialized BLE queue, protobuf zero-value `CLICK_EVENT` guard, `EventSourceType` (`GLASSES_R`, `GLASSES_L`, `RING`), LVGL Arabic-to-Latin/emoji sanitizer. | **Verified in `evenhub-simulator` (v0.9.5, `0` console errors) + official SDK container validator.** |
| **Measured Latencies (Simulator, Live APIs)** | Real Telegram Bot API + live Gemini (`gemini-3-flash-preview`, with faster `gemini-3.1-flash-lite-preview` & OpenRouter options) + 16 kHz PCM16LE → 44-byte RIFF/WAV `/api/stt`. | **AI Triage (simulator, `n=5` live Gemini 3 Flash trials):** median **`4.09s`** (`3.79s–6.48s`; dominated by Gemini structured JSON round-trip; `gemini-3.1-flash-lite-preview` offers a faster path). **Narrated demo `Alert→Sent`:** `18s–32s` (includes human speech/reading pause between alert and tap). **3-tap gate mechanics (simulator):** `0.77s`. **Telegram `getMe`:** `159ms`. |
| **Automated Tests & `.ehpk` Bundle** | **25 passing Vitest tests** (`tests/backend.test.mjs`: `8`, `tests/pulseg2.test.ts`: `17`): `GET`+`POST` `401` relay auth, `403` foreign origin / non-loopback host, fail-closed owner enrollment, all 4 non-owner commands blocked, prompt-injection zero-send guard, Default-NO expiry/scroll cancel = `0` Telegram `sendMessage` calls, EN `MEANING:` check, WAV headers, timing telemetry, LVGL sanitizer, input-focus guards. | **`25 / 25` passing** · Valid **`pulse-g2.ehpk` (`69,056` bytes / `67.4 KB`, `min_app_version 2.2.10`)** attached to Release **`v2.0.0`** *(video Proof Card shows `67.1 KB` / `20` tests prior to adding the 5-line GitHub Pages static guard and 5 extra security tests)*. |
| **Live 1-Click Web Demo (GitHub Pages)** | Static Zero-Key build (`https://belnadir2005.github.io/pulse-g2/`) with simulated demo data for instant judge evaluation without installing Node or credentials. | **Verified Live:** HTTP `200`, `0` console errors, `0` failed requests, Default-NO Cancel (`sendMessage calls: 0`, `Cancelled safely: 1`), 1-Tap Confirm, and 20s Demo Sequence passing. |

---

## Demo Verification Checklist (Nov 28 Organizer Criteria)

- **Real data live end-to-end:** Shown in the [2-minute YouTube demo](https://youtu.be/__FwQKx9qJ8) running live `@PulseG2_HUB_Bot` + live Gemini 3 Flash in `evenhub-simulator` (no slide decks).
- **1-sentence differentiator:** Placed at the top of this README and DoraHacks BUIDL.
- **Step-by-step account connection:** Documented in the 3-step section above (`@BotFather` + `TELEGRAM_OWNER_CHAT_ID` → `npm run dev` → `evenhub-simulator`).
- **Interactive Default-NO Cancel verification:** Proven by automated Vitest tests and testable in 1 click on the [Live Web Demo](https://belnadir2005.github.io/pulse-g2/) (`Tap → Tap → Scroll/UNDO → sendMessage calls: 0`).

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

## Originality & Pre-Existing Open-Source Libraries (Built Nov 23–29, 2026)

100% of PulseG2's application, HUD, audio WAV encoder, self-hosted Node relay, and Vitest suite (`src/`, `server/`, `tests/`, `scripts/`) was authored from scratch during the **Heads Up: Even Realities Hackathon (Nov 23–29, 2026)**. Pre-existing open-source packages used: `@evenrealities/even_hub_sdk`, `@evenrealities/evenhub-cli`, `@evenrealities/evenhub-simulator`, `vite`, `typescript`, `vitest`, and `jsdom`.

---

## Target Users, Estimated Unit Economics & Roadmap

- **Initial Customer Segment:** Telegram-heavy on-call engineers, event/field-operations crews, couriers, and multilingual workers needing concise hands-busy triage.
- **Estimated Unit Economics (Arithmetic & Assumptions Explicit):** At ~50 triaged messages/day × (~400 input + ~150 output = ~550 tokens/msg) ≈ **0.825M tokens/user/month**. At Flash-Lite tier pricing (~\$0.10–\$0.40 per 1M tokens), estimated text-triage inference cost is roughly **\$0.08–\$0.33/user/month** *(unvalidated estimate; voice audio minutes add marginal STT cost)*.
- **Monetization Hypothesis (Unvalidated):** Free self-hosted Bring-Your-Own-Bot relay (`server/`), plus a proposed **\$5–\$9/month** managed HTTPS relay tier.
- **Post-Hackathon Roadmap:**
  1. **Milestone 1 — Mobile QR Pairing & Physical G2 Testing:** One-scan QR pairing code from Companion → self-hosted HTTPS relay (zero manual URL/secret typing inside mobile WebView) + physical Even G2 BLE, temple touch, and temple mic testing.
  2. **Milestone 2 — Optional Self-Hosted MTProto Bridge:** Opt-in local personal-inbox bridge for users who want selected personal DMs without exposing credentials to third-party servers.

---

## License
MIT License — see [LICENSE](./LICENSE).
