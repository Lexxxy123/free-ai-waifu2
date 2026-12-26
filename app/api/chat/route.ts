import { NextResponse } from "next/server";
import { SYSTEM_PROMPT } from "@/lib/persona";

export const runtime = "nodejs";

type ChatMessage = { role: "user" | "assistant"; content: string };

const MAX_HISTORY = 20;
const MAX_CHARS = 1000;

function sanitize(input: unknown): ChatMessage[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter(
      (m): m is ChatMessage =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0,
    )
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
}

export async function POST(req: Request) {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "LLM_API_KEY is not set. Add it to .env.local (see .env.example)." },
      { status: 500 },
    );
  }

  const body = await req.json().catch(() => null);
  const history = sanitize(body?.messages);
  if (history.length === 0 || history[history.length - 1].role !== "user") {
    return NextResponse.json({ error: "Send a user message first." }, { status: 400 });
  }

  const baseUrl = (process.env.LLM_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, "");
  const model = process.env.LLM_MODEL || "llama-3.3-70b-versatile";

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...history],
        temperature: 0.9,
        max_tokens: 300,
      }),
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not reach the AI provider (${err instanceof Error ? err.message : String(err)}).` },
      { status: 502 },
    );
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    return NextResponse.json({ error: `LLM request failed (${res.status}): ${detail}` }, { status: 502 });
  }

  const data = await res.json();
  const reply: string | undefined = data?.choices?.[0]?.message?.content;
  if (!reply) {
    return NextResponse.json({ error: "The AI returned an empty reply." }, { status: 502 });
  }
  return NextResponse.json({ reply: reply.trim() });
}
