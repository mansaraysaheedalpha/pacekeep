"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, History, MessageCircle, Plus, RotateCcw, Send, Sparkles, Square, Trash2, X } from "lucide-react";

import { showToast } from "@/components/ui/toast";
import { fetchJob, JobProgress, POLL_MS } from "@/components/ai/job-progress";
import { splitAssistantCitations } from "@/lib/assistant/citations";

// Floating "Ask" button + full-height chat for the CRM assistant.
// The open chat lives in sessionStorage (survives moving between CRM
// pages) and is saved to the server after every reply, so it appears in
// History and can be picked up later. Chats are private to their user.
// Other components open it with askAssistant(text).

type ApiMessage = { role: "user" | "assistant"; content: unknown };
type Action = {
  label: string;
  href: string;
  undoId?: string;
  undone?: boolean;
  kind?: "whatsapp";
  leadId?: string;
  text?: string;
  opened?: boolean;
};
type Bubble = { role: "user" | "assistant"; text: string; actions?: Action[]; error?: boolean; retry?: boolean };

const MAX_INPUT = 8000;
// pendingJob: a deep turn running as a background job (lib/ai/jobs).
type Saved = { id: string; title: string; api: ApiMessage[]; bubbles: Bubble[]; pendingJob?: string };
type ChatSummary = { id: string; title: string; updatedAt: string };

const KEY = "pacekeep.assistant.v2";
const ASK_EVENT = "pacekeep:assistant-ask";
const DRAFT_KEY = "pacekeep.assistant.draft";
const OPEN_KEY = "pacekeep.assistant.open";

// purpose: a button with a known job (lib/ai/models.ts PURPOSES) picks the
// model tier directly instead of going through the router.
export type AskPurpose = "research_brief" | "draft_message" | "analyst" | "strategy";
export function askAssistant(text: string, purpose?: AskPurpose) {
  window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: { text, purpose } }));
}

const SUGGESTIONS = [
  "What should I focus on today?",
  "Find 5 hotels in Freetown that might need our services",
  "Add these prospects: ",
  "How do I handle “it's too expensive”?",
];
const LEAD_SUGGESTIONS = [
  "Summarise this lead and suggest the next step",
  "Prepare me for a discovery meeting with them",
  "What could we upsell them later?",
];

const newId = () => crypto.randomUUID().replace(/-/g, "");
const fresh = (): Saved => ({ id: newId(), title: "", api: [], bubbles: [] });

function citationLinks(text: string) {
  return splitAssistantCitations(text).map((part, index) => part.href
    ? <Link className="text-[#2E7D45] underline wrap-anywhere" key={index} href={part.href}>{part.text}</Link>
    : part.text);
}

// Render the assistant's headings, emphasis and internal knowledge citations.
function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, i) => {
        const heading = /^#{1,6}\s+/.test(line);
        const body = heading ? line.replace(/^#{1,6}\s+/, "") : line;
        const parts = body.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
          p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <strong key={j}>{citationLinks(p.slice(2, -2))}</strong> : citationLinks(p),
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

// Plain text for Copy (WhatsApp uses *single* asterisks for bold).
function plain(text: string): string {
  return text.replace(/^#{1,6}\s+/gm, "").replace(/\*\*([^*]+)\*\*/g, "$1");
}

function load(): Saved {
  try {
    const s = sessionStorage.getItem(KEY);
    if (s) {
      const v = JSON.parse(s) as Saved;
      if (v && v.id && Array.isArray(v.api)) return v;
    }
  } catch {
    /* ignore */
  }
  return fresh();
}

function when(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1) return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function AssistantButton({ leadId }: { leadId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Saved>(() => ({ id: "", title: "", api: [], bubbles: [] }));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    setState(load());
    // Bring back an unsent draft and the open chat after a refresh.
    try {
      const d = localStorage.getItem(DRAFT_KEY);
      if (d) setText(d);
      if (sessionStorage.getItem(OPEN_KEY) === "1") setOpen(true);
    } catch {
      /* storage blocked */
    }
  }, []);
  // Save the draft as it's typed (a moment after typing stops).
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (text) localStorage.setItem(DRAFT_KEY, text);
        else localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* storage full or blocked */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    try {
      if (open) sessionStorage.setItem(OPEN_KEY, "1");
      else sessionStorage.removeItem(OPEN_KEY);
    } catch {
      /* ignore */
    }
  }, [open]);
  // Last-moment save if the page is being refreshed or closed.
  useEffect(() => {
    function onHide() {
      try {
        const v = inputRef.current?.value ?? "";
        if (v) localStorage.setItem(DRAFT_KEY, v);
      } catch {
        /* ignore */
      }
    }
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);
  useEffect(() => {
    if (!state.id) return;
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
  }, [state.bubbles.length, busy, open, view]);

  const persist = useCallback((s: Saved) => {
    if (s.bubbles.length === 0) return;
    void fetch(`/api/assistant/chats/${s.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: s.title, api: s.api, bubbles: s.bubbles }),
    }).catch(() => {});
  }, []);

  const send = useCallback(
    async (msg: string, from?: Saved, purpose?: AskPurpose) => {
      const t = msg.trim();
      if (!t) return;
      if (!from && stateRef.current.pendingJob) {
        showToast({ kind: "error", message: "Wait for the research to finish, or cancel it." });
        return;
      }
      const base = from ?? stateRef.current;
      const api: ApiMessage[] = [...base.api, { role: "user", content: t }];
      const title = base.title || t.slice(0, 80);
      const withUser: Saved = { ...base, title, bubbles: [...base.bubbles, { role: "user", text: t }] };
      setState(withUser);
      setText("");
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
      const fail = (text: string, actions?: Action[]): Saved => ({
        ...withUser,
        bubbles: [...withUser.bubbles, { role: "assistant", text, actions, error: true, retry: true }],
      });
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        const next = fail("You're offline. Check your connection, then press Retry.");
        setState(next);
        persist(next);
        return;
      }
      setBusy(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      // The server gives up at ~55s; don't wait forever if the network hangs.
      const timer = setTimeout(() => ctrl.abort("timeout"), 75_000);
      let next: Saved = withUser;
      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: api, context: leadId ? { leadId } : undefined, purpose }),
          signal: ctrl.signal,
        });
        let data: { messages?: ApiMessage[]; reply?: string; actions?: Action[]; error?: string; job?: { id: string } } = {};
        try {
          data = await res.json();
        } catch {
          /* non-JSON (e.g. a gateway timeout page) */
        }
        if (res.ok && data.job?.id) {
          // Deep work: runs in the background; the effect below polls it.
          next = { ...withUser, pendingJob: data.job.id };
        } else if (res.status === 401) {
          next = fail("You've been signed out. Refresh the page and sign in again; this chat is saved.");
        } else if (!res.ok || !data.messages) {
          next = fail(
            data.error ??
              (res.status === 504 ? "That took too long. Press Retry, or ask for something smaller." : "Something went wrong. Press Retry."),
            data.actions,
          );
        } else {
          next = {
            ...withUser,
            api: data.messages,
            bubbles: [...withUser.bubbles, { role: "assistant", text: data.reply ?? "", actions: data.actions }],
          };
        }
        if (data.actions?.some((a) => a.kind !== "whatsapp")) router.refresh();
      } catch {
        const reason = ctrl.signal.aborted ? ctrl.signal.reason : null;
        next =
          reason === "stopped"
            ? { ...withUser, bubbles: [...withUser.bubbles, { role: "assistant", text: "Stopped. If I'd already started changing something, it may have gone through; check before trying again.", retry: true }] }
            : reason === "timeout"
              ? fail("No reply after more than a minute. Press Retry, or ask for something smaller.")
              : fail("Couldn't reach the assistant. Check your connection, then press Retry.");
      } finally {
        clearTimeout(timer);
        abortRef.current = null;
        setState(next);
        persist(next);
        setBusy(false);
      }
    },
    [leadId, persist, router],
  );

  // A deep turn running as a background job: poll until it's done.
  const pendingJob = state.pendingJob;
  useEffect(() => {
    if (!pendingJob) return;
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const j = await fetchJob(pendingJob);
      if (!alive) return;
      if (j && (j.status === "done" || j.status === "failed" || j.status === "cancelled")) {
        const cur = stateRef.current;
        if (cur.pendingJob !== pendingJob) return;
        const r = (j.result ?? {}) as { messages?: ApiMessage[]; reply?: string; actions?: Action[] };
        const next: Saved =
          j.status === "done" && r.messages
            ? { ...cur, pendingJob: undefined, api: r.messages, bubbles: [...cur.bubbles, { role: "assistant", text: r.reply ?? "", actions: r.actions }] }
            : {
                ...cur,
                pendingJob: undefined,
                bubbles: [
                  ...cur.bubbles,
                  { role: "assistant", text: j.status === "cancelled" ? "Cancelled." : (j.error ?? "The research failed."), error: j.status === "failed", retry: true },
                ],
              };
        setState(next);
        persist(next);
        if (r.actions?.some((a) => a.kind !== "whatsapp")) router.refresh();
        return;
      }
      t = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      if (t) clearTimeout(t);
    };
  }, [pendingJob, persist, router]);

  // askAssistant(text) from elsewhere: open a new chat and send it.
  useEffect(() => {
    function onAsk(e: Event) {
      const d = (e as CustomEvent<{ text: string; purpose?: AskPurpose }>).detail;
      const t = d?.text;
      if (!t) return;
      abortRef.current?.abort("stopped");
      setOpen(true);
      setView("chat");
      void send(t, fresh(), d.purpose);
    }
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, [send]);

  function patchAction(bi: number, ai: number, patch: Partial<Action>) {
    setState((s) => {
      const next = {
        ...s,
        bubbles: s.bubbles.map((b, i) => (i !== bi ? b : { ...b, actions: b.actions?.map((x, j) => (j === ai ? { ...x, ...patch } : x)) })),
      };
      persist(next);
      return next;
    });
  }

  async function undo(bi: number, ai: number) {
    const a = state.bubbles[bi]?.actions?.[ai];
    if (!a?.undoId || a.undone) return;
    try {
      const res = await fetch("/api/assistant/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: a.undoId }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) return showToast({ kind: "error", message: data.error ?? "Couldn't undo that." });
      showToast({ kind: "success", message: data.message ?? "Undone." });
      setState((s) => {
        const next: Saved = {
          ...s,
          api: [
            ...s.api,
            { role: "user", content: `[I pressed Undo on: ${a.label}. That change has been reversed.]` },
            { role: "assistant", content: "Noted, that change is reversed." },
          ],
          bubbles: s.bubbles.map((b, i) =>
            i !== bi ? b : { ...b, actions: b.actions?.map((x, j) => (j === ai ? { ...x, undone: true } : x)) },
          ),
        };
        persist(next);
        return next;
      });
      router.refresh();
    } catch {
      showToast({ kind: "error", message: "You seem to be offline. Try again." });
    }
  }

  // Same pattern as the lead's WhatsApp sheet: queue the log before
  // opening WhatsApp, because phones background the page immediately.
  function openWhatsApp(bi: number, ai: number) {
    const a = state.bubbles[bi]?.actions?.[ai];
    if (!a) return;
    if (a.leadId) {
      const payload = JSON.stringify({
        id: a.leadId,
        kind: "whatsapp",
        body: `[Drafted with the assistant] ${(a.text ?? "").slice(0, 1000)}`,
      });
      const queued =
        typeof navigator.sendBeacon === "function" &&
        navigator.sendBeacon("/api/crm/activity", new Blob([payload], { type: "text/plain" }));
      if (!queued) void fetch("/api/crm/activity", { method: "POST", body: payload, keepalive: true }).catch(() => {});
    }
    window.open(a.href, "_blank", "noopener,noreferrer");
    patchAction(bi, ai, { opened: true });
    setTimeout(() => router.refresh(), 800);
  }

  async function showHistory() {
    setView("history");
    setChats(null);
    try {
      const res = await fetch("/api/assistant/chats");
      const data = (await res.json()) as { chats?: ChatSummary[] };
      setChats(data.chats ?? []);
    } catch {
      setChats([]);
      showToast({ kind: "error", message: "Couldn't load your chats." });
    }
  }

  async function openChat(id: string) {
    try {
      const res = await fetch(`/api/assistant/chats/${id}`);
      if (!res.ok) throw new Error();
      const c = (await res.json()) as Saved;
      setState({ id: c.id, title: c.title, api: c.api ?? [], bubbles: c.bubbles ?? [] });
      setView("chat");
    } catch {
      showToast({ kind: "error", message: "Couldn't open that chat." });
    }
  }

  async function deleteChat(id: string) {
    if (!window.confirm("Delete this chat?")) return;
    await fetch(`/api/assistant/chats/${id}`, { method: "DELETE" }).catch(() => {});
    setChats((cs) => cs?.filter((c) => c.id !== id) ?? null);
    if (state.id === id) setState(fresh());
  }

  // Grow the input with its content, up to ~40% of the screen, then scroll.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const max = Math.round(window.innerHeight * 0.4);
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    // Only show a scrollbar once the box has reached its maximum height.
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [text, open, view]);

  // Escape closes the chat (unless a reply is on its way).
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy]);

  function stop() {
    abortRef.current?.abort("stopped");
  }

  // Resend the last message after an error (the failed turn never reached
  // the saved conversation, so it's safe to send again).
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

  function newChat() {
    setState(fresh());
    setView("chat");
    setTimeout(() => inputRef.current?.focus(), 0);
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
          <header className="mx-auto flex w-full max-w-screen-sm items-center gap-1 border-b border-gray-200 bg-white px-3 py-3">
            {view === "history" ? (
              <button type="button" onClick={() => setView("chat")} className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100" aria-label="Back to chat">
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : (
              <Sparkles className="ml-1 mr-1 h-5 w-5 text-[#2E7D45]" />
            )}
            <h2 className="min-w-0 flex-1 truncate text-[17px] font-semibold text-gray-900">
              {view === "history" ? "Your chats" : state.title || "Sales assistant"}
            </h2>
            {view === "chat" ? (
              <button type="button" onClick={() => void showHistory()} className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-gray-600 hover:bg-gray-100" aria-label="Chat history">
                <History className="h-4 w-4" /> History
              </button>
            ) : null}
            <button type="button" onClick={newChat} className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-gray-600 hover:bg-gray-100" aria-label="New chat">
              <Plus className="h-4 w-4" /> New
            </button>
            <button type="button" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
          </header>

          {view === "history" ? (
            <div className="mx-auto w-full max-w-screen-sm flex-1 overflow-y-auto px-4 py-4">
              {chats === null ? (
                <p className="text-[15px] text-gray-500">Loading…</p>
              ) : chats.length === 0 ? (
                <p className="text-[15px] text-gray-500">No saved chats yet. Chats are kept for 90 days.</p>
              ) : (
                <>
                  <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
                    {chats.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 px-3 py-2.5">
                        <button type="button" onClick={() => void openChat(c.id)} className="min-w-0 flex-1 text-left">
                          <p className={`truncate text-[15px] ${c.id === state.id ? "font-semibold text-[#2E7D45]" : "text-gray-900"}`}>{c.title}</p>
                          <p className="text-sm text-gray-400">{when(c.updatedAt)}</p>
                        </button>
                        <button type="button" onClick={() => void deleteChat(c.id)} aria-label={`Delete ${c.title}`} className="text-gray-400 hover:text-red-600">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-sm text-gray-400">Only you can see your chats. They&apos;re removed after 90 days without use.</p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="mx-auto w-full max-w-screen-sm flex-1 overflow-y-auto px-4 py-4">
                {state.bubbles.length === 0 ? (
                  <div className="text-[16px] leading-7 text-gray-700">
                    <p>
                      I can find and research businesses, add prospects, update leads, move stages, schedule follow-ups, draft
                      WhatsApp messages, keep Company facts up to date and help with sales strategy. I never send anything for you;
                      you review and send. Anything I change can be undone.
                    </p>
                    <div className="mt-4 flex flex-col gap-2">
                      {suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => (s.endsWith(": ") ? (setText(s), inputRef.current?.focus()) : void send(s))}
                          className="rounded-2xl border border-gray-200 bg-white px-4 py-3 text-left text-[15px] text-gray-800 hover:border-[#2E7D45]"
                        >
                          {s}
                        </button>
                      ))}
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
                          {b.actions?.length ? (
                            <ul className="mt-3 space-y-2 border-t border-gray-100 pt-3">
                              {b.actions.map((a, j) =>
                                a.kind === "whatsapp" ? (
                                  <li key={j}>
                                    <button
                                      type="button"
                                      onClick={() => openWhatsApp(i, j)}
                                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2.5 text-[15px] font-medium text-white"
                                    >
                                      <MessageCircle className="h-4 w-4" /> {a.opened ? "Open in WhatsApp again" : "Open in WhatsApp"}
                                    </button>
                                    <p className="mt-1 text-center text-sm text-gray-400">
                                      {a.opened ? "Logged on the lead's timeline." : "You press Send in WhatsApp. Opening it logs the message on the lead."}
                                    </p>
                                  </li>
                                ) : (
                                  <li key={j} className="flex items-center gap-2">
                                    {a.undone ? (
                                      <span className="min-w-0 flex-1 text-sm text-gray-400 line-through">{a.label}</span>
                                    ) : (
                                      <Link href={a.href} onClick={() => setOpen(false)} className="min-w-0 flex-1 text-sm font-medium text-[#2E7D45]">
                                        ✓ {a.label} ›
                                      </Link>
                                    )}
                                    {a.undoId ? (
                                      a.undone ? (
                                        <span className="text-sm text-gray-400">Undone</span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => void undo(i, j)}
                                          className="shrink-0 rounded-md border border-gray-200 px-2.5 py-1 text-sm text-gray-600 hover:border-red-300 hover:text-red-600"
                                        >
                                          Undo
                                        </button>
                                      )
                                    ) : null}
                                  </li>
                                ),
                              )}
                            </ul>
                          ) : null}
                          {b.role === "assistant" && !b.error ? (
                            <button
                              type="button"
                              onClick={() => navigator.clipboard.writeText(plain(b.text)).then(() => showToast({ kind: "success", message: "Copied." }))}
                              className="mt-2 flex items-center gap-1 text-sm text-gray-400 hover:text-gray-700"
                            >
                              <Copy className="h-3.5 w-3.5" /> Copy
                            </button>
                          ) : null}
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
                    {busy ? <li className="animate-pulse px-1 text-[15px] text-gray-500">Working on it…</li> : null}
                    {state.pendingJob ? (
                      <li>
                        <JobProgress
                          jobId={state.pendingJob}
                          onCancelled={() => {
                            const cur = stateRef.current;
                            const next: Saved = { ...cur, pendingJob: undefined, bubbles: [...cur.bubbles, { role: "assistant", text: "Cancelled.", retry: true }] };
                            setState(next);
                            persist(next);
                          }}
                        />
                      </li>
                    ) : null}
                  </ul>
                )}
                <div ref={endRef} />
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) void send(text);
                }}
                className="mx-auto flex w-full max-w-screen-sm items-end gap-2 border-t border-gray-200 bg-white px-3 py-3"
              >
                <div className="relative flex-1">
                  <textarea
                    ref={inputRef}
                    value={text}
                    onChange={(e) => setText(e.target.value.slice(0, MAX_INPUT))}
                    onKeyDown={(e) => {
                      // Enter sends on a keyboard; on phones Enter adds a new line and the button sends.
                      const touch = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
                      if (e.key === "Enter" && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        if (!busy) void send(text);
                      }
                    }}
                    rows={1}
                    maxLength={MAX_INPUT}
                    placeholder="Ask or tell me what to do…"
                    aria-label="Message the assistant"
                    className="block max-h-[40vh] min-h-[48px] w-full resize-none overflow-hidden rounded-3xl border border-gray-300 px-4 py-3 text-[16px] leading-6 shadow-sm focus:border-gray-400 focus:outline-none"
                  />
                  {text.length > MAX_INPUT - 1000 ? (
                    <span className={`absolute bottom-1 right-2 text-[10px] ${text.length >= MAX_INPUT ? "text-red-600" : "text-gray-400"}`}>
                      {text.length}/{MAX_INPUT}
                    </span>
                  ) : null}
                </div>
                {busy ? (
                  <button
                    type="button"
                    onClick={stop}
                    aria-label="Stop"
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gray-800 text-white"
                  >
                    <Square className="h-4 w-4 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!text.trim()}
                    aria-label="Send"
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#2E7D45] text-white disabled:opacity-40"
                  >
                    <Send className="h-5 w-5" />
                  </button>
                )}
              </form>
            </>
          )}
        </div>
      ) : null}
    </>
  );
}
