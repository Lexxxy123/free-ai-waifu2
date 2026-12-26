import { NextResponse } from "next/server";
import { cleanForSpeech } from "@/lib/persona";

export const runtime = "nodejs";

const MAX_CHARS = 2000; // Deepgram Aura-2 limit per request

export async function POST(req: Request) {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "DEEPGRAM_API_KEY is not set. Add it to .env.local (see .env.example)." },
      { status: 500 },
    );
  }

  const body = await req.json().catch(() => null);
  const text = cleanForSpeech(typeof body?.text === "string" ? body.text : "").slice(0, MAX_CHARS);
  if (!text) {
    return NextResponse.json({ error: "No text to speak." }, { status: 400 });
  }

  const model = process.env.DEEPGRAM_TTS_MODEL || "aura-2-thalia-en";
  let res: Response;
  try {
    res = await fetch(`https://api.deepgram.com/v1/speak?model=${encodeURIComponent(model)}`, {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text }),
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not reach Deepgram (${err instanceof Error ? err.message : String(err)}).` },
      { status: 502 },
    );
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    return NextResponse.json({ error: `Deepgram TTS failed (${res.status}): ${detail}` }, { status: 502 });
  }

  return new Response(res.body, {
    headers: {
      "Content-Type": res.headers.get("content-type") ?? "audio/mpeg",
      "Cache-Control": "no-store",
    },
  });
}
