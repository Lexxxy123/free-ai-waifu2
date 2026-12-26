# free-ai-waifu

A 3D AI waifu you can talk to. Type (or speak) to her, and she replies with her own voice while her
mouth opens and closes in sync with the audio.

- **3D avatar:** VRM model rendered with three.js + `@pixiv/three-vrm`. Default model is **Mirai Komachi**
  (`public/models/miraikomachi.vrm`), a full-height anime-girl VRM by Bandai Namco (non-commercial
  license, see Credits). `public/models/seed-san.vrm` (CC0) is still included as an alternative.
  Swap in any VRM by replacing the file and the `MODEL_URL` in `components/WaifuApp.tsx`.
- **Voice:** [Deepgram](https://deepgram.com) Aura-2 text-to-speech (`/api/tts`).
- **Mic input:** Deepgram Nova-3 speech-to-text (`/api/stt`). Click *Mic*, talk, click again.
- **AI brain:** any OpenAI-compatible chat API. Default is Groq's free tier (`/api/chat`).
- **Persona:** edit `lib/persona.ts` to change her name and personality.

## Setup

```bash
npm install
cp .env.example .env.local   # then fill in your keys
npm run dev                  # http://localhost:3000
```

Keys (in `.env.local`, never committed):

| Variable | Purpose |
| --- | --- |
| `DEEPGRAM_API_KEY` | Required for her voice and mic input |
| `LLM_API_KEY` | Required for her replies (free key from console.groq.com) |
| `LLM_BASE_URL` / `LLM_MODEL` | Optional: switch to any OpenAI-compatible provider |
| `DEEPGRAM_TTS_MODEL` | Optional: another Aura-2 voice, e.g. `aura-2-luna-en` |

All keys are read on the server only. The browser never sees them.

## Deploy to Vercel

Import this repo in Vercel (framework preset: Next.js) and add the variables above under
*Settings → Environment Variables*. No other configuration is needed.

## Credits

- Mirai Komachi VRM model: Copyright (c) BANDAI NAMCO Studios Inc. — 3D model data may be used as an
  asset for non-commercial creative/research work. See the license notice included with the model.
- Seed-san model: VRM Consortium / pixiv Inc. (CC0 1.0)
