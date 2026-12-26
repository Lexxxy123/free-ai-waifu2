import { NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(req: Request) {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "DEEPGRAM_API_KEY is not set. Add it to .env.local (see .env.example)." },
      { status: 500 },
    );
  }

  const contentType = req.headers.get("content-type") || "audio/webm";
  const audio = await req.arrayBuffer();
  if (audio.byteLength === 0) {
    return NextResponse.json({ error: "No audio received." }, { status: 400 });
  }
  if (audio.byteLength > MAX_BYTES) {
    return NextResponse.json({ error: "Recording is too long." }, { status: 413 });
  }

  const params = new URLSearchParams({
    model: process.env.DEEPGRAM_STT_MODEL || "nova-3",
    language: process.env.DEEPGRAM_STT_LANGUAGE || "en",
    smart_format: "true",
  });

  let res: Response;
  try {
    res = await fetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": contentType,
      },
      body: audio,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not reach Deepgram (${err instanceof Error ? err.message : String(err)}).` },
      { status: 502 },
    );
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    return NextResponse.json({ error: `Deepgram STT failed (${res.status}): ${detail}` }, { status: 502 });
  }

  const data = await res.json();
  const transcript: string = data?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "";
  return NextResponse.json({ transcript: transcript.trim() });
}
