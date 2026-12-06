"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Circle, GraduationCap, ListChecks, RotateCcw, Send, Square } from "lucide-react";

import { showToast } from "@/components/ui/toast";
import { curriculum, nextTopic, progress } from "@/lib/guide/logic";
import { TOOL_LABEL, TOPICS, type GuideTool } from "@/lib/guide/topics";

// The Guide screen: a chat with the onboarding tutor, and a Topics view
// (checklist with ticks) where tapping a topic asks the tutor to teach it.
// Same chat style as the sales assistant: growing input, Stop / Retry,
// draft kept across refreshes, 16px replies. The chat is saved to the
// server after every reply so the learner can pick up later.

type ApiMessage = { role: "user" | "assistant"; content: unknown };
export type GuideBubble = { role: "user" | "assistant"; text: string; error?: boolean; retry?: boolean };
type State = { api: ApiMessage[]; bubbles: GuideBubble[] };

const MAX_INPUT = 4000;
const DRAFT_KEY = "pacekeep.guide.draft";
const START_TEXT = "Hi, I'm new here. Can you show me around?";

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
            {heading ? <strong className="text-[17px]">{parts}</strong> : parts}
            {i < lines.length - 1 ? "\n" : null}
          </span>
        );
      })}
    </>
  );
}

export function GuideScreen({
  initialDone,
  initialApi,
  initialBubbles,
}: {
  initialDone: string[];
  initialApi: unknown[];
  initialBubbles: GuideBubble[];
}) {
  const [state, setState] = useState<State>({ api: initialApi as ApiMessage[], bubbles: initialBubbles });
  const [done, setDone] = useState<string[]>(initialDone);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"chat" | "topics">(initialBubbles.length === 0 && initialDone.length > 0 ? "topics" : "chat");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const stats = progress(TOPICS, done);
  const next = nextTopic(TOPICS, done);

  useEffect(() => {
    try {
      const d = localStorage.getItem(DRAFT_KEY);
      if (d) setText(d);
    } catch {
      /* storage blocked */
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (text) localStorage.setItem(DRAFT_KEY, text);
        else localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [state.bubbles.length, busy, view]);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const max = Math.round(window.innerHeight * 0.4);
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [text, view]);

  const persist = useCallback((s: State) => {
    if (s.bubbles.length === 0) return;
    void fetch("/api/guide/chat", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api: s.api, bubbles: s.bubbles }),
    }).catch(() => {});
  }, []);

  const send = useCallback(
    async (msg: string, from?: State) => {
      const t = msg.trim();
      if (!t) return;
      setView("chat");
      const base = from ?? stateRef.current;
      const api: ApiMessage[] = [...base.api, { role: "user", content: t }];
      const withUser: State = { ...base, bubbles: [...base.bubbles, { role: "user", text: t }] };
      setState(withUser);
      setText("");
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
      const fail = (m: string): State => ({ ...withUser, bubbles: [...withUser.bubbles, { role: "assistant", text: m, error: true, retry: true }] });
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setState(fail("You're offline. Check your connection, then press Retry."));
        return;
      }
      setBusy(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const timer = setTimeout(() => ctrl.abort("timeout"), 75_000);
      let nextState: State = withUser;
      try {
        const res = await fetch("/api/guide", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: api }),
          signal: ctrl.signal,
        });
        let data: { messages?: ApiMessage[]; reply?: string; completed?: string[]; error?: string } = {};
        try {
          data = await res.json();
        } catch {
          /* non-JSON */
        }
        if (data.completed?.length) setDone((d) => [...new Set([...d, ...data.completed!])]);
        if (res.status === 401) nextState = fail("You've been signed out. Refresh the page and sign in again.");
        else if (!res.ok || !data.messages) nextState = fail(data.error ?? "Something went wrong. Press Retry.");
        else nextState = { api: data.messages, bubbles: [...withUser.bubbles, { role: "assistant", text: data.reply ?? "" }] };
      } catch {
        const reason = ctrl.signal.aborted ? ctrl.signal.reason : null;
        nextState =
          reason === "stopped"
            ? { ...withUser, bubbles: [...withUser.bubbles, { role: "assistant", text: "Stopped.", retry: true }] }
            : reason === "timeout"
              ? fail("No reply after more than a minute. Press Retry.")
              : fail("Couldn't reach the Guide. Check your connection, then press Retry.");
      } finally {
        clearTimeout(timer);
        abortRef.current = null;
        setState(nextState);
        persist(nextState);
        setBusy(false);
      }
    },
    [persist],
  );

  function retry() {
    const s = stateRef.current;
    let u = -1;
    for (let k = s.bubbles.length - 1; k >= 0; k--) {
      if (s.bubbles[k].role === "user") {
        u = k;
        break;
      }
    }
    if (u < 0 || busy) return;
    void send(s.bubbles[u].text, { ...s, bubbles: s.bubbles.slice(0, u) });
  }

  async function startOver() {
    if (!window.confirm("Start the conversation again? Your ticked topics are kept.")) return;
    abortRef.current?.abort("stopped");
    await fetch("/api/guide/chat", { method: "DELETE" }).catch(() => {});
    setState({ api: [], bubbles: [] });
    setView("chat");
  }

  function teach(title: string, isDone: boolean) {
    if (busy) return showToast({ kind: "error", message: "Wait for the Guide to finish first." });
    void send(isDone ? `Can we go over "${title}" again?` : `Teach me about "${title}".`);
  }

  // Topics grouped by area, in teaching order.
  const groups = new Map<GuideTool, typeof TOPICS>();
  for (const t of curriculum(TOPICS)) groups.set(t.tool, [...(groups.get(t.tool) ?? []), t]);

  return (
    <main id="main" className="fixed inset-0 z-10 flex flex-col bg-gray-50">
      <header className="mx-auto flex w-full max-w-screen-sm items-center gap-1 border-b border-gray-200 bg-white px-3 py-3">
        <Link href="/" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100" aria-label="Back to Today">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-[17px] font-semibold text-gray-900">Guide</h1>
          <p className="text-xs text-gray-500">
            {stats.done} of {stats.total} topics · {stats.percent}%
          </p>
        </div>
        <button
          type="button"
          onClick={() => setView(view === "chat" ? "topics" : "chat")}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-gray-600 hover:bg-gray-100"
        >
          {view === "chat" ? <ListChecks className="h-4 w-4" /> : <GraduationCap className="h-4 w-4" />}
          {view === "chat" ? "Topics" : "Chat"}
        </button>
        {state.bubbles.length > 0 ? (
          <button type="button" onClick={() => void startOver()} className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-gray-600 hover:bg-gray-100">
            <RotateCcw className="h-4 w-4" /> Start over
          </button>
        ) : null}
      </header>
      <div className="mx-auto h-1 w-full max-w-screen-sm bg-gray-200">
        <div className="h-1 bg-[#2E7D45] transition-all" style={{ width: `${stats.percent}%` }} />
      </div>

      {view === "topics" ? (
        <div className="mx-auto w-full max-w-screen-sm flex-1 overflow-y-auto px-4 py-4">
          <p className="mb-3 text-[15px] text-gray-600">Tap a topic and the Guide will teach it. Ticks show what you&apos;ve covered.</p>
          {[...groups.entries()].map(([tool, list]) => (
            <section key={tool} className="mb-4">
              <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{TOOL_LABEL[tool]}</h2>
              <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
                {list.map((t) => {
                  const isDone = done.includes(t.id);
                  return (
                    <li key={t.id}>
                      <button type="button" onClick={() => teach(t.title, isDone)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-gray-50">
                        {isDone ? (
                          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#2E7D45]" aria-label="Done" />
                        ) : (
                          <Circle className="mt-0.5 h-5 w-5 shrink-0 text-gray-300" aria-label="Not done" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-medium text-gray-900">
                            {t.title}
                            {next?.id === t.id ? <span className="ml-2 rounded-full bg-[#2E7D45]/10 px-2 py-0.5 text-xs text-[#2E7D45]">Next</span> : null}
                          </span>
                          <span className="block text-sm text-gray-500">{t.summary}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="mx-auto w-full max-w-screen-sm flex-1 overflow-y-auto px-4 py-4">
            {state.bubbles.length === 0 ? (
              <div className="text-[16px] leading-7 text-gray-700">
                <p>
                  Hi! I&apos;m the Guide. I&apos;ll show you how Pacekeep works, a little at a time: what each part is for, the best way to use
                  it, and how the AI helpers can save you time. Ask me anything along the way.
                </p>
                <div className="mt-4 flex flex-col gap-2">
                  <button type="button" onClick={() => void send(START_TEXT)} className="rounded-2xl bg-[#2E7D45] px-4 py-3 text-left text-[15px] font-medium text-white">
                    {done.length ? "Carry on where I left off" : "Start the tour"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setView("topics")}
                    className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-left text-[15px] text-gray-800 hover:border-[#2E7D45]"
                  >
                    Pick a topic
                  </button>
                </div>
              </div>
            ) : (
              <ul className="space-y-6">
                {state.bubbles.map((b, i) => (
                  <li key={i} className={b.role === "user" ? "flex justify-end" : ""}>
                    <div
                      className={
                        b.role === "user"
                          ? "max-w-[85%] whitespace-pre-wrap rounded-3xl bg-[#2E7D45] px-4 py-2.5 text-[16px] leading-7 text-white"
                          : `whitespace-pre-wrap text-[16px] leading-7 text-gray-900 ${b.error ? "rounded-2xl border border-red-200 bg-white px-4 py-3 text-red-700" : "px-1"}`
                      }
                    >
                      {b.role === "assistant" ? <RichText text={b.text} /> : b.text}
                      {b.retry && i === state.bubbles.length - 1 && !busy ? (
                        <button
                          type="button"
                          onClick={retry}
                          className="mt-2 flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1 text-sm font-medium text-gray-700 hover:border-[#2E7D45]"
                        >
                          <RotateCcw className="h-3 w-3" /> Retry
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
                {busy ? <li className="animate-pulse px-1 text-[15px] text-gray-500">Thinking…</li> : null}
              </ul>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void send(text);
            }}
            className="mx-auto flex w-full max-w-screen-sm items-end gap-2 border-t border-gray-200 bg-white px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, MAX_INPUT))}
              onKeyDown={(e) => {
                const touch = window.matchMedia("(pointer: coarse)").matches;
                if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!busy) void send(text);
                }
              }}
              rows={1}
              maxLength={MAX_INPUT}
              placeholder="Answer, or ask anything about the app…"
              aria-label="Message the Guide"
              className="block max-h-[40vh] min-h-[48px] flex-1 resize-none overflow-hidden rounded-3xl border border-gray-300 px-4 py-3 text-[16px] leading-6 shadow-sm focus:border-gray-400 focus:outline-none"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort("stopped")}
                aria-label="Stop"
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gray-800 text-white"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button type="submit" disabled={!text.trim()} aria-label="Send" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#2E7D45] text-white disabled:opacity-40">
                <Send className="h-5 w-5" />
              </button>
            )}
          </form>
        </>
      )}
    </main>
  );
}
