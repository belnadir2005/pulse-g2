import { clampWords, detectLanguageCode, heuristicTranslatePhrase } from './ai.mjs'

function parseJsonSafe(raw) {
  const text = String(raw || '').trim()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

function buildFallbackVoiceResult({
  transcript,
  targetLang = 'EN',
  replyTargetLang = '',
  workflow = 'reply',
  activeSender = '',
}) {
  const spoken = String(transcript || '').trim() || 'On my way, confirmed for 17:30!'
  const detectedLang = detectLanguageCode(spoken)
  const effectiveReplyLang = ['EN', 'FR', 'ES', 'AR'].includes(String(replyTargetLang || '').toUpperCase())
    ? String(replyTargetLang).toUpperCase()
    : detectedLang
  const translatedText = heuristicTranslatePhrase(spoken, targetLang)
  const stripped = spoken.replace(/^(uh+|um+|hey|tell\s+\w+\s+)/i, '').trim() || spoken
  const replyBase = effectiveReplyLang !== detectedLang
    ? heuristicTranslatePhrase(stripped, effectiveReplyLang)
    : stripped
  const cleanReply = clampWords(replyBase, 12)
  const cueTitle = workflow === 'cue'
    ? `Voice Cue (${new Date().toTimeString().slice(0, 5)})`
    : activeSender
      ? `Voice -> ${activeSender}`
      : 'Voice Note'

  return {
    transcript: spoken,
    detectedLang,
    replyLang: effectiveReplyLang,
    cleanReply: cleanReply.slice(0, 64),
    translatedText: translatedText.slice(0, 72),
    cueTitle: cueTitle.slice(0, 32),
    cueLine1: clampWords(spoken, 10),
    cueLine2: translatedText !== spoken ? `[${targetLang}] ${clampWords(translatedText, 10)}` : 'Captured via G2 16kHz mic',
  }
}

/**
 * Transcribes 16 kHz mono WAV audio (from G2 temple mic) AND formats it for one of 3 voice workflows:
 * - 'reply': clean, concise reply (auto-matched to sender's language!) ready for 1-tap Confirm + 3s Undo Guard
 * - 'translate': LVGL-safe translation into targetLang (EN/FR/ES/AR-Latin)
 * - 'cue': crisp Cue Card title + 2 bullets
 */
export async function runServerStt({
  audioBase64 = '',
  mimeType = 'audio/wav',
  browserTranscript = '',
  targetLang = 'EN',
  replyTargetLang = '',
  workflow = 'reply',
  contextMessage = '',
  activeSender = '',
  aiProvider = 'heuristic',
  aiApiKey = '',
  aiModel = 'gemini-3-flash-preview',
  openaiApiKey = '',
}) {
  const hasAudio = typeof audioBase64 === 'string' && audioBase64.length > 60
  const key = String(aiApiKey || '').trim()
  const langHint = targetLang === 'AR'
    ? 'Latinized Arabic (ASCII Arabizi safe for LVGL display)'
    : targetLang
  const normReplyLang = ['EN', 'FR', 'ES', 'AR'].includes(String(replyTargetLang || '').toUpperCase())
    ? String(replyTargetLang).toUpperCase()
    : ''
  const replyLangInstruction = normReplyLang
    ? `Write "cleanReply" naturally in ${normReplyLang} to match the sender's language (no emojis, <= 55 chars).`
    : 'Write "cleanReply" as a crisp, polished reply in the spoken language (no emojis, <= 55 chars).'

  const prompt = [
    'You are the PulseG2 16 kHz Temple Mic Voice Action processor for Even Realities G2 smart glasses.',
    `Workflow: "${workflow}" ("reply" | "translate" | "cue").`,
    `Target translation language: ${langHint}.`,
    contextMessage ? `Context incoming Telegram message from ${activeSender || 'sender'}: "${contextMessage}"` : '',
    'Transcribe the audio accurately (supports EN, FR, ES, AR) and return ONLY valid JSON with:',
    '- "transcript": exact clean transcription of speech.',
    '- "detectedLang": 2-letter code (EN, FR, ES, AR, etc).',
    `- "replyLang": 2-letter language code of cleanReply (${normReplyLang || 'matching spoken language'}).`,
    `- "cleanReply": ${replyLangInstruction}`,
    `- "translatedText": natural translation into ${langHint} (<= 65 chars, no emojis).`,
    '- "cueTitle": short cue card title (<= 26 chars).',
    '- "cueLine1": bullet 1 (<= 44 chars).',
    '- "cueLine2": bullet 2 (<= 44 chars).',
  ].filter(Boolean).join('\n')

  // 1. Gemini native multimodal WAV audio STT (best latency + zero extra Whisper hop!)
  if (hasAudio && aiProvider === 'gemini' && key) {
    try {
      const candidates = [...new Set([(aiModel || 'gemini-3-flash-preview').trim(), 'gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview'])]
      let data = null
      let usedModel = candidates[0]
      let lastErr = null
      for (const model of candidates) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                { inlineData: { mimeType, data: audioBase64 } },
              ],
            }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
        })
        if (res.ok) {
          data = await res.json()
          usedModel = model
          break
        }
        lastErr = new Error(`Gemini STT HTTP ${res.status}`)
      }
      if (!data) throw lastErr || new Error('Gemini STT failed')
      const parsed = parseJsonSafe(data?.candidates?.[0]?.content?.parts?.[0]?.text)
      if (parsed && typeof parsed === 'object') {
        const rawTr = String(parsed.transcript || '').trim()
        const finalTr = rawTr || browserTranscript || '(No speech detected - hold mic 2s while speaking clearly)'
        console.log(`[PulseG2 STT] Gemini (${usedModel}) transcribed ${Math.round(audioBase64.length * 0.75)}B WAV -> ${JSON.stringify(finalTr)}`)
        return {
          ok: true,
          engine: `gemini-audio-stt:${usedModel}`,
          ...buildFallbackVoiceResult({ transcript: finalTr, targetLang, replyTargetLang: normReplyLang, workflow, activeSender }),
          transcript: finalTr,
          detectedLang: String(parsed.detectedLang || detectLanguageCode(finalTr)).toUpperCase().slice(0, 4),
          replyLang: String(parsed.replyLang || normReplyLang || parsed.detectedLang || detectLanguageCode(finalTr)).toUpperCase().slice(0, 4),
          cleanReply: String(parsed.cleanReply || finalTr).trim().slice(0, 64),
          translatedText: String(parsed.translatedText || finalTr).trim().slice(0, 72),
          cueTitle: String(parsed.cueTitle || 'Voice Cue').trim().slice(0, 32),
          cueLine1: String(parsed.cueLine1 || clampWords(finalTr, 10)).trim().slice(0, 64),
          cueLine2: String(parsed.cueLine2 || '').trim().slice(0, 64),
        }
      }
    } catch (err) {
      // Fall through to OpenRouter / Whisper / browser fallback with warning
      if (browserTranscript) {
        return {
          ok: true,
          engine: 'browser-speech-fallback',
          warning: err instanceof Error ? err.message : String(err),
          ...buildFallbackVoiceResult({ transcript: browserTranscript, targetLang, workflow, activeSender }),
        }
      }
    }
  }

  // 2. OpenRouter audio-capable multimodal input (input_audio WAV)
  if (hasAudio && aiProvider === 'openrouter' && key) {
    try {
      const model = (aiModel && /gemini|gpt-4o-audio/i.test(aiModel)) ? aiModel : 'google/gemini-2.5-flash'
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          'HTTP-Referer': 'https://pulseg2.local',
          'X-Title': 'PulseG2 16kHz Voice STT',
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'input_audio', input_audio: { data: audioBase64, format: 'wav' } },
              ],
            },
          ],
        }),
      })
      if (!res.ok) throw new Error(`OpenRouter STT HTTP ${res.status}`)
      const data = await res.json()
      const parsed = parseJsonSafe(data?.choices?.[0]?.message?.content)
      if (parsed?.transcript) {
        return {
          ok: true,
          engine: 'openrouter-audio-stt',
          ...buildFallbackVoiceResult({ transcript: parsed.transcript, targetLang, workflow, activeSender }),
          transcript: String(parsed.transcript).trim(),
          detectedLang: String(parsed.detectedLang || detectLanguageCode(parsed.transcript)).toUpperCase().slice(0, 4),
          cleanReply: String(parsed.cleanReply || parsed.transcript).trim().slice(0, 64),
          translatedText: String(parsed.translatedText || parsed.transcript).trim().slice(0, 72),
          cueTitle: String(parsed.cueTitle || 'Voice Cue').trim().slice(0, 32),
          cueLine1: String(parsed.cueLine1 || clampWords(parsed.transcript, 10)).trim().slice(0, 64),
          cueLine2: String(parsed.cueLine2 || '').trim().slice(0, 64),
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  // 3. Optional OpenAI Whisper-compatible STT if OPENAI_API_KEY / STT_API_KEY is set
  if (hasAudio && openaiApiKey) {
    try {
      const wavBuffer = Buffer.from(audioBase64, 'base64')
      const form = new FormData()
      form.append('file', new Blob([wavBuffer], { type: 'audio/wav' }), 'g2-temple.wav')
      form.append('model', 'whisper-1')
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${openaiApiKey}` },
        body: form,
      })
      if (res.ok) {
        const json = await res.json()
        if (json?.text) {
          return {
            ok: true,
            engine: 'whisper-stt',
            ...buildFallbackVoiceResult({ transcript: json.text, targetLang, workflow, activeSender }),
          }
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  // 4. Text-only AI polish if we have a browser Web Speech transcript + Gemini/OpenRouter key
  if (browserTranscript && (aiProvider === 'gemini' || aiProvider === 'openrouter') && key) {
    try {
      let rawJson = ''
      if (aiProvider === 'gemini') {
        const model = (aiModel || 'gemini-3-flash-preview').trim()
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${prompt}\n\nSpoken transcript:\n${browserTranscript}` }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
        })
        if (res.ok) {
          const data = await res.json()
          rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
        }
      } else {
        const model = (aiModel || 'openai/gpt-4o-mini').trim()
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.1,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: prompt },
              { role: 'user', content: `Spoken transcript: ${browserTranscript}` },
            ],
          }),
        })
        if (res.ok) {
          const data = await res.json()
          rawJson = data?.choices?.[0]?.message?.content ?? ''
        }
      }
      const parsed = parseJsonSafe(rawJson)
      if (parsed?.cleanReply || parsed?.translatedText) {
        return {
          ok: true,
          engine: `${aiProvider}-voice-polish`,
          ...buildFallbackVoiceResult({ transcript: browserTranscript, targetLang, replyTargetLang: normReplyLang, workflow, activeSender }),
          transcript: String(parsed.transcript || browserTranscript).trim(),
          detectedLang: String(parsed.detectedLang || detectLanguageCode(browserTranscript)).toUpperCase().slice(0, 4),
          replyLang: String(parsed.replyLang || normReplyLang || parsed.detectedLang || detectLanguageCode(browserTranscript)).toUpperCase().slice(0, 4),
          cleanReply: String(parsed.cleanReply || browserTranscript).trim().slice(0, 64),
          translatedText: String(parsed.translatedText || browserTranscript).trim().slice(0, 72),
          cueTitle: String(parsed.cueTitle || 'Voice Cue').trim().slice(0, 32),
          cueLine1: String(parsed.cueLine1 || clampWords(browserTranscript, 10)).trim().slice(0, 64),
          cueLine2: String(parsed.cueLine2 || '').trim().slice(0, 64),
        }
      }
    } catch {
      // Fall through to instant heuristic
    }
  }

  return {
    ok: true,
    engine: browserTranscript ? 'web-speech-heuristic' : 'zero-key-voice-demo',
    ...buildFallbackVoiceResult({
      transcript: browserTranscript,
      targetLang,
      replyTargetLang: normReplyLang,
      workflow,
      activeSender,
    }),
  }
}
