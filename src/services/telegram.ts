import type { TelegramCommandEvent } from '../types'

export interface DemoPresetMessage {
  sender: string
  handle: string
  text: string
}

export const JUDGE_DEMO_MESSAGES: DemoPresetMessage[] = [
  {
    sender: 'Elena (CTO)',
    handle: '@elena_cto',
    text: 'Move 4pm call to 5:30? Need v2.4 rollback before client demo!',
  },
  {
    sender: 'Marc Laurent',
    handle: '@marc_design',
    text: 'Salut Nadir, le client a valide la maquette! Tu peux envoyer le lien de staging avant midi?',
  },
  {
    sender: 'Karim Belkacem',
    handle: '@karim_ops',
    text: 'السلام عليكم نادر، هل يمكنك تأكيد موعد اجتماع الغد الساعة التاسعة صباحا؟',
  },
  {
    sender: 'IES Campus Sec.',
    handle: '@clara_del_rey',
    text: 'Hola Nadir, cambiaron el aula de sistemas al laboratorio 204 hoy a las 15:10.',
  },
  {
    sender: 'Hackathon Mentor',
    handle: '@mentor_even',
    text: 'Send the pitch deck before 6pm so judges can preview our slides.',
  },
  {
    sender: 'Campus Group',
    handle: '@coffee_chat',
    text: 'Anyone grabbing espresso after lunch today?',
  },
]

export function parseLocalTelegramCommand(
  rawText: string,
  meta: { chatId?: number | string; sender?: string; handle?: string } = {},
): TelegramCommandEvent | null {
  const clean = rawText.trim()
  if (!clean.startsWith('/')) return null
  const match = clean.match(/^\/([a-zA-Z0-9_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/)
  if (!match) return null

  const name = match[1].toLowerCase()
  const arg = (match[2] || '').trim()
  const base = {
    chatId: meta.chatId ?? 'demo-chat',
    sender: meta.sender ?? 'Telegram Phone',
    handle: meta.handle ?? '@owner',
    rawText: clean,
    timestamp: Date.now(),
  }

  if (name === 'brief' || name === 'digest') return { ...base, command: 'brief', arg }
  if (name === 'shield' || name === 'quiet') {
    const lower = arg.toLowerCase()
    const state = lower === 'off' || lower === '0'
      ? 'off'
      : lower === 'on' || lower === '1'
        ? 'on'
        : 'toggle'
    return { ...base, command: 'shield', state, arg }
  }
  if (name === 'cue' || name === 'pin') return { ...base, command: 'cue', text: arg }
  if (name === 'vip') return { ...base, command: 'vip', arg }
  if (name === 'help' || name === 'start') return { ...base, command: 'help', arg }
  return null
}
