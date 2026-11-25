import { spawn } from 'node:child_process'
import path from 'node:path'

const cwd = process.cwd()
const isWin = process.platform === 'win32'
const viteBin = path.join(cwd, 'node_modules', '.bin', isWin ? 'vite.cmd' : 'vite')

function prefixStream(stream, label, target) {
  let buf = ''
  stream.on('data', chunk => {
    buf += chunk.toString()
    const lines = buf.split(/\r?\n/)
    buf = lines.pop() ?? ''
    for (const line of lines) {
      if (line.trim()) target.write(`${label} ${line}\n`)
    }
  })
  stream.on('end', () => {
    if (buf.trim()) target.write(`${label} ${buf}\n`)
  })
}

console.log('[PulseG2 Dev] Starting Backend API (:8787) + Vite Frontend (:5173)...')

const apiProc = spawn(process.execPath, ['server/index.mjs'], {
  cwd,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env },
})
prefixStream(apiProc.stdout, '[API ]', process.stdout)
prefixStream(apiProc.stderr, '[API!]', process.stderr)

const viteProc = spawn(isWin ? 'cmd.exe' : viteBin, isWin ? ['/c', viteBin, '--port', '5173', '--strictPort'] : ['--port', '5173', '--strictPort'], {
  cwd,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env },
})
prefixStream(viteProc.stdout, '[VITE]', process.stdout)
prefixStream(viteProc.stderr, '[VITE!]', process.stderr)

let closing = false
function cleanup(code = 0) {
  if (closing) return
  closing = true
  for (const child of [apiProc, viteProc]) {
    if (child && !child.killed) {
      try {
        child.kill('SIGTERM')
      } catch {
        // ignore
      }
    }
  }
  setTimeout(() => process.exit(code), 300).unref()
}

apiProc.on('exit', code => {
  if (!closing) {
    console.error(`[PulseG2 Dev] Backend API exited with code ${code}`)
    cleanup(code || 1)
  }
})

viteProc.on('exit', code => {
  if (!closing) {
    console.error(`[PulseG2 Dev] Vite server exited with code ${code}`)
    cleanup(code || 1)
  }
})

process.on('SIGINT', () => cleanup(0))
process.on('SIGTERM', () => cleanup(0))
