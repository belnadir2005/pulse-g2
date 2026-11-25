import { computePcmRms } from '../hud/formatter'
import { G2_SAMPLE_RATE } from './pcmWav'

/**
 * Downsamples Float32 audio from device sampleRate (typically 48kHz or 44.1kHz)
 * to 16 kHz mono signed 16-bit little-endian PCM (matching Even G2 hardware `audioEvent`).
 */
export function downsampleFloat32ToPcm16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = G2_SAMPLE_RATE,
): Uint8Array {
  if (input.length === 0) return new Uint8Array(0)
  const ratio = inputSampleRate / targetSampleRate
  const outLength = Math.max(1, Math.floor(input.length / ratio))
  const out = new Uint8Array(outLength * 2)
  const view = new DataView(out.buffer)

  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)))
    let sum = 0
    for (let j = start; j < end; j++) sum += input[j]
    const sample = Math.max(-1, Math.min(1, sum / (end - start)))
    const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff)
    view.setInt16(i * 2, int16, true)
  }
  return out
}

export interface BrowserMicHandle {
  stop: () => void
}

/**
 * Captures live microphone audio in desktop Chrome / Edge / Tauri WebView2 as 16 kHz mono PCM16LE
 * chunks so recording works natively even when physical G2 glasses aren't paired.
 */
export async function startBrowserPcmMic(
  onPcmChunk: (pcm16: Uint8Array, rms: number) => void,
): Promise<BrowserMicHandle | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return null
  }
  const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext
  if (!AudioCtx) return null

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  })

  const ctx: AudioContext = new AudioCtx()
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {})
  }
  const source = ctx.createMediaStreamSource(stream)
  // ScriptProcessorNode is universally supported in Chromium/WebView2 without extra worker bundle files
  const processor = ctx.createScriptProcessor(4096, 1, 1)
  const muteGain = ctx.createGain()
  muteGain.gain.value = 0

  let stopped = false
  processor.onaudioprocess = ev => {
    if (stopped) return
    const mono = ev.inputBuffer.getChannelData(0)
    const pcm16 = downsampleFloat32ToPcm16(mono, ctx.sampleRate, G2_SAMPLE_RATE)
    if (pcm16.byteLength > 0) {
      onPcmChunk(pcm16, computePcmRms(pcm16))
    }
  }

  source.connect(processor)
  processor.connect(muteGain)
  muteGain.connect(ctx.destination)

  return {
    stop() {
      if (stopped) return
      stopped = true
      try {
        processor.disconnect()
        source.disconnect()
        muteGain.disconnect()
      } catch {
        // Ignore
      }
      for (const track of stream.getTracks()) {
        try {
          track.stop()
        } catch {
          // Ignore
        }
      }
      void ctx.close().catch(() => {})
    },
  }
}
