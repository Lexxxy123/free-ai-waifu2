"use client";

import { useEffect, useRef, useState } from "react";
import { createAvatar, type AvatarHandle } from "@/lib/avatar";
import { ASSISTANT_NAME } from "@/lib/persona";

type Message = { id: number; role: "user" | "assistant" | "error"; content: string };

const MODEL_URL = "/models/miraikomachi.vrm";

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return data?.error ?? `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

export default function WaifuApp() {
  const stageRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<AvatarHandle | null>(null);
  const nextId = useRef(1);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const historyRef = useRef<Message[]>([]);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      role: "assistant",
      content: `Hi! I'm ${ASSISTANT_NAME}. Type something to me, or hold the mic and talk. I'll answer out loud!`,
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [status, setStatus] = useState("Loading model…");
  const [modelReady, setModelReady] = useState(false);

  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;

  // Load the 3D model once.
  useEffect(() => {
    const container = stageRef.current;
    if (!container) return;
    let cancelled = false;
    let handle: AvatarHandle | null = null;

    createAvatar(container, MODEL_URL)
      .then((h) => {
        if (cancelled) {
          h.dispose();
          return;
        }
        handle = h;
        avatarRef.current = h;
        setModelReady(true);
        setStatus("Ready");
      })
      .catch((err: unknown) => {
        if (!cancelled) setStatus(`Model failed: ${err instanceof Error ? err.message : String(err)}`);
      });

    return () => {
      cancelled = true;
      handle?.dispose();
      avatarRef.current = null;
    };
  }, []);

  const addMessage = (role: Message["role"], content: string) => {
    const msg = { id: nextId.current++, role, content };
    historyRef.current = [...historyRef.current, msg];
    setMessages((prev) => [...prev, msg]);
  };

  // Speak a reply through Deepgram TTS and lip-sync the avatar to it.
  const speakReply = async (text: string) => {
    if (!voiceOnRef.current) return;
    setStatus("Speaking…");
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error(await readError(res));
      const audio = await res.arrayBuffer();
      await avatarRef.current?.speak(audio);
    } catch (err) {
      addMessage("error", `Voice error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setStatus("Ready");
    }
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;

    avatarRef.current?.stop();
    addMessage("user", text);
    setInput("");
    setBusy(true);
    setStatus("Thinking…");

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: historyRef.current
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!res.ok) throw new Error(await readError(res));
      const data = (await res.json()) as { reply: string };
      addMessage("assistant", data.reply);
      setBusy(false);
      await speakReply(data.reply);
    } catch (err) {
      addMessage("error", err instanceof Error ? err.message : String(err));
      setStatus("Ready");
      setBusy(false);
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) return;
        setStatus("Listening to transcript…");
        try {
          const res = await fetch("/api/stt", {
            method: "POST",
            headers: { "Content-Type": blob.type },
            body: blob,
          });
          if (!res.ok) throw new Error(await readError(res));
          const data = (await res.json()) as { transcript: string };
          if (data.transcript) {
            await send(data.transcript);
          } else {
            addMessage("error", "I didn't catch that. Try again?");
            setStatus("Ready");
          }
        } catch (err) {
          addMessage("error", `Speech-to-text error: ${err instanceof Error ? err.message : String(err)}`);
          setStatus("Ready");
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setStatus("Recording… click again to send");
    } catch {
      addMessage("error", "Microphone access was blocked or is unavailable.");
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void send(input);
  };

  return (
    <main className="app">
      <section className="stage">
        <div className="stage-canvas" ref={stageRef} />
        <div className="name-tag">{ASSISTANT_NAME} ♡</div>
        <div className="status-pill">{status}</div>
        {!modelReady && <div className="loading">Loading {ASSISTANT_NAME}…</div>}
      </section>

      <section className="panel">
        <div className="messages">
          {messages.map((m) => (
            <div key={m.id} className={`bubble ${m.role}`}>
              {m.role === "assistant" && <span className="who">{ASSISTANT_NAME}</span>}
              {m.content}
            </div>
          ))}
          {busy && <div className="bubble assistant">…</div>}
        </div>

        <div className="toolbar">
          <button className="btn" type="button" onClick={() => setVoiceOn((v) => !v)}>
            Voice: {voiceOn ? "on" : "off"}
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              avatarRef.current?.stop();
            }}
          >
            Stop talking
          </button>
        </div>

        <form className="composer" onSubmit={onSubmit}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Say something to ${ASSISTANT_NAME}…`}
            maxLength={1000}
            disabled={busy}
            autoFocus
          />
          <button
            className={`btn ${recording ? "recording" : ""}`}
            type="button"
            onClick={toggleRecording}
            disabled={busy}
            title="Talk instead of typing"
          >
            {recording ? "Stop" : "Mic"}
          </button>
          <button className="btn primary" type="submit" disabled={busy || !input.trim()}>
            Send
          </button>
        </form>
        <div className="hint">Drag the model to spin it · Enter to send · Mic to talk · Voice by Deepgram · Model: Mirai Komachi (VRM)</div>
      </section>
    </main>
  );
}
