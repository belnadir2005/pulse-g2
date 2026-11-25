import http from 'node:http'
import { loadProjectEnv } from './env.mjs'
import { createPulseG2Handler } from './app.mjs'

loadProjectEnv(process.cwd())

const PORT = Number(process.env.PULSEG2_API_PORT || process.env.PORT || 8787)
const HOST = process.env.PULSEG2_API_HOST || '127.0.0.1'

const { handler, getPublicConfig } = createPulseG2Handler(process.env)
const server = http.createServer((req, res) => {
  void handler(req, res)
})

server.listen(PORT, HOST, () => {
  const cfg = getPublicConfig()
  console.log(`[PulseG2 API] Listening on http://${HOST}:${PORT}`)
  console.log(
    `[PulseG2 API] Telegram: ${cfg.hasTelegramToken ? `loaded (${cfg.telegramSource}: ${cfg.telegramTokenMask})` : 'demo mode (no token)'}` +
    ` | AI: ${cfg.aiProvider}${cfg.hasAiKey ? ` (${cfg.aiSource}: ${cfg.aiModel})` : ' (zero-key)'}` +
    ` | STT: ${cfg.sttEngine}`,
  )
})

function shutdown() {
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
