"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, RotateCcw, Send, Sparkles, X } from "lucide-react";

import { showToast } from "@/components/ui/toast";

// Floating "Ask" button + full-height chat sheet for the CRM assistant.
// The conversation (including the API's tool turns) lives in
// sessionStorage, so it survives navigating between CRM pages.

type ApiMessage = { role: "user" | "assistant"; content: unknown };
type Action = { label: string; href: string; undoId?: string; undone?: boolean };
type Bubble = { role: "user" | "assistant"; text: string; actions?: Action[]; error?: boolean };
type Saved = { api: ApiMessage[]; bubbles: Bubble[] };

const KEY = "pacekeep.assistant.v1";

const SUGGESTIONS = [
  "What should I focus on today?",
  "Add these prospects: ",
  "Draft a WhatsApp intro for a hotel in Freetown",
  "How do I handle “it's too expensive”?",
];
const LEAD_SUGGESTIONS = [
  "Summarise this lead and suggest the next step",
  "Draft a follow-up WhatsApp for this lead",
  "Prepare me for a discovery meeting with them",
];

// Light formatting for replies: **bold** and "# heading" lines become
// bold text; everything else stays plain (whitespace is preserved by
// the bubble). Built from React elements, so nothing is injected as HTML.
function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, i) => {
        const heading = /^#{1,6}\s+/.test(line);
        const body = heading ? line.replace(/^#{1,6}\s+/, "") : line;
        const parts = body.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
          p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <strong key={j}>{p.slice(2, -2)}</strong> : p,
        );
        return (
          <span key={i}>
            {heading ? <strong>{parts}</strong> : parts}
            {i < lines.length - 1 ? "\n" : null}
          </span>
        );
      })}
    </>
  );
}

// Plain text for Copy (WhatsApp uses *single* asterisks for bold).
function plain(text: string): string {
  return text.replace(/^#{1,6}\s+/gm, "").replace(/\*\*([^*]+)\*\*/g, "$1");
}

function load(): Saved {
  try {
    const s = sessionStorage.getItem(KEY);
    if (s) return JSON.parse(s) as Saved;
  } catch {
    /* ignore */
  }
  return { api: [], bubbles: [] };
}

export function AssistantButton({ leadId }: { leadId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Saved>({ api: [], bubbles: [] });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setState(load());
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full: keep in memory */
    }
  }, [state]);
  // Block body on purpose: newer Chrome returns a Promise from
  // scrollIntoView, and React would treat a returned value as a cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [state.bubbles.length, busy, open]);

  async function send(msg: string) {
    const t = msg.trim();
    if (!t || busy) return;
    const api: ApiMessage[] = [...state.api, { role: "user", content: t }];
    setState((s) => ({ ...s, bubbles: [...s.bubbles, { role: "user", text: t }] }));
    setText("");
    setBusy(true);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: api, context: leadId ? { leadId } : undefined }),
      });
      const data = (await res.json()) as { messages?: ApiMessage[]; reply?: string; actions?: Action[]; error?: string };
      if (!res.ok || !data.messages) {
        setState((s) => ({
          api: s.api,
          bubbles: [...s.bubbles, { role: "assistant", text: data.error ?? "Something went wrong.", actions: data.actions, error: true }],
        }));
      } else {
        setState((s) => ({
          api: data.messages!,
          bubbles: [...s.bubbles, { role: "assistant", text: data.reply ?? "", actions: data.actions }],
        }));
      }
      if (data.actions?.length) router.refresh();
    } catch {
      setState((s) => ({ ...s, bubbles: [...s.bubbles, { role: "assistant", text: "You seem to be offline. Try again.", error: true }] }));
    } finally {
      setBusy(false);
    }
  }

  async function undo(bubbleIdx: number, actionIdx: number) {
    const a = state.bubbles[bubbleIdx]?.actions?.[actionIdx];
    if (!a?.undoId || a.undone) return;
    try {
      const res = await fetch("/api/assistant/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: a.undoId }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) return showToast({ kind: "error", message: data.error ?? "Couldn't undo that." });
      showToast({ kind: "success", message: data.message ?? "Undone." });
      setState((s) => ({
        api: [
          ...s.api,
          { role: "user", content: `[I pressed Undo on: ${a.label}. That change has been reversed.]` },
          { role: "assistant", content: "Noted, that change is reversed." },
        ],
        bubbles: s.bubbles.map((b, i) =>
          i !== bubbleIdx ? b : { ...b, actions: b.actions?.map((x, j) => (j === actionIdx ? { ...x, undone: true } : x)) },
        ),
      }));
      router.refresh();
    } catch {
      showToast({ kind: "error", message: "You seem to be offline. Try again." });
    }
  }

  function reset() {
    setState({ api: [], bubbles: [] });
    inputRef.current?.focus();
  }

  const suggestions = leadId ? LEAD_SUGGESTIONS : SUGGESTIONS;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-20 right-4 z-30 flex items-center gap-1.5 rounded-full bg-[#2E7D45] px-4 py-2.5 text-sm font-medium text-white shadow-lg"
        aria-label="Ask the sales assistant"
      >
        <Sparkles className="h-4 w-4" /> Ask
      </button>

      {open ? (
        <div role="dialog" aria-label="Sales assistant" className="fixed inset-0 z-50 flex flex-col bg-gray-50">
          <header className="mx-auto flex w-full max-w-screen-sm items-center gap-2 border-b border-gray-200 bg-white px-4 py-3">
            <Sparkles className="h-5 w-5 text-[#2E7D45]" />
            <h2 className="flex-1 font-semibold text-gray-900">Sales assistant</h2>
            {state.bubbles.length > 0 ? (
              <button type="button" onClick={reset} className="flex items-center gap-1 text-sm text-gray-600" aria-label="New chat">
                <RotateCcw className="h-4 w-4" /> New
              </button>
            ) : null}
            <button type="button" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </header>

          <div className="mx-auto w-full max-w-screen-sm flex-1 overflow-y-auto px-4 py-4">
            {state.bubbles.length === 0 ? (
              <div className="text-sm text-gray-600">
                <p>
                  I can find and add prospects, research businesses on the web, update leads, move stages, schedule follow-ups,
                  draft messages, keep Company facts up to date and help with sales strategy. I never send anything for you; you
                  review and send. Anything I change can be undone.
                </p>
                <div className="mt-4 flex flex-col gap-2">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => (s.endsWith(": ") ? (setText(s), inputRef.current?.focus()) : send(s))}
                      className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-left text-gray-800 hover:border-[#2E7D45]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ul className="space-y-3">
                {state.bubbles.map((b, i) => (
                  <li key={i} className={b.role === "user" ? "flex justify-end" : ""}>
                    <div
                      className={
                        b.role === "user"
                          ? "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-[#2E7D45] px-3 py-2 text-sm text-white"
                          : `whitespace-pre-wrap rounded-2xl border bg-white px-3 py-2 text-sm text-gray-900 ${b.error ? "border-red-200 text-red-700" : "border-gray-200"}`
                      }
                    >
                      {b.role === "assistant" ? <RichText text={b.text} /> : b.text}
                      {b.actions?.length ? (
                        <ul className="mt-2 space-y-1 border-t border-gray-100 pt-2">
                          {b.actions.map((a, j) => (
                            <li key={j} className="flex items-center gap-2">
                              {a.undone ? (
                                <span className="min-w-0 flex-1 text-xs text-gray-400 line-through">{a.label}</span>
                              ) : (
                                <Link href={a.href} onClick={() => setOpen(false)} className="min-w-0 flex-1 text-xs font-medium text-[#2E7D45]">
                                  ✓ {a.label} ›
                                </Link>
                              )}
                              {a.undoId ? (
                                a.undone ? (
                                  <span className="text-xs text-gray-400">Undone</span>
                                ) : (
                                  <button type="button" onClick={() => void undo(i, j)} className="shrink-0 rounded border border-gray-200 px-2 py-0.5 text-xs text-gray-600 hover:border-red-300 hover:text-red-600">
                                    Undo
                                  </button>
                                )
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {b.role === "assistant" && !b.error ? (
                        <button
                          type="button"
                          onClick={() => navigator.clipboard.writeText(plain(b.text)).then(() => showToast({ kind: "success", message: "Copied." }))}
                          className="mt-1 flex items-center gap-1 text-xs text-gray-400 hover:text-gray-700"
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
                {busy ? <li className="text-sm text-gray-500">Working on it…</li> : null}
              </ul>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
            className="mx-auto flex w-full max-w-screen-sm items-end gap-2 border-t border-gray-200 bg-white px-3 py-3"
          >
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(text);
                }
              }}
              rows={Math.min(5, Math.max(1, text.split("\n").length))}
              maxLength={8000}
              placeholder="Ask or tell me what to do…"
              className="min-h-[44px] flex-1 resize-none rounded-xl border border-gray-300 px-3 py-2.5 text-base"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              aria-label="Send"
              className="grid h-11 w-11 place-items-center rounded-full bg-[#2E7D45] text-white disabled:opacity-40"
            >
              <Send className="h-5 w-5" />
            </button>
          </form>
        </div>
      ) : null}
    </>
  );
}
