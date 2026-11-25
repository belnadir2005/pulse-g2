/**
 * 16 kHz Mono 16-bit Little-Endian PCM -> RIFF/WAVE encoder for Even G2 Temple Mic (`audioEvent`).
 */
export const G2_SAMPLE_RATE = 16000
export const G2_CHANNELS = 1
export const G2_BITS_PER_SAMPLE = 16

export function concatPcmChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0
  for (const c of chunks) total += c.byteLength
  const merged = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    merged.set(c, offset)
    offset += c.byteLength
  }
  return merged
}

/**
 * Wraps raw signed 16-bit little-endian PCM bytes in a standard 44-byte RIFF/WAVE container.
 */
export function encodePcm16ToWav(
  pcmBytes: Uint8Array,
  sampleRate = G2_SAMPLE_RATE,
  channels = G2_CHANNELS,
): Uint8Array {
  const bitsPerSample = G2_BITS_PER_SAMPLE
  const blockAlign = channels * (bitsPerSample / 8)
  const byteRate = sampleRate * blockAlign
  const dataSize = pcmBytes.byteLength
  const wav = new Uint8Array(44 + dataSize)
  const view = new DataView(wav.buffer)

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')

  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true) // PCM fmt chunk size
  view.setUint16(20, 1, true)  // AudioFormat = 1 (PCM)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitsPerSample, true)

  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)
  wav.set(pcmBytes, 44)

  return wav
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i))
  }
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

/**
 * Generates a synthetic 16 kHz mono PCM16LE tone (used for demo simulation & Vitest checks).
 */
export function synthesizeDemoPcm16(
  durationMs = 400,
  sampleRate = G2_SAMPLE_RATE,
  freqHz = 440,
): Uint8Array {
  const numSamples = Math.max(160, Math.round((sampleRate * durationMs) / 1000))
  const out = new Uint8Array(numSamples * 2)
  const view = new DataView(out.buffer)
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate
    const sample = Math.round(Math.sin(2 * Math.PI * freqHz * t) * 11000)
    view.setInt16(i * 2, sample, true)
  }
  return out
}
