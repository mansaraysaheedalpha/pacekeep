import type { GuideTopic } from "./topics";

// Pure helpers for the Guide curriculum (no DB, no React).

// Topics a learner can be taught (placeholders are hidden).
export function activeTopics(topics: GuideTopic[]): GuideTopic[] {
  return topics.filter((t) => !t.placeholder);
}

// Teaching order: manifest order, but a topic always comes after its
// prerequisites. Unknown or placeholder prerequisites are ignored;
// cycles fall back to manifest order.
export function curriculum(topics: GuideTopic[]): GuideTopic[] {
  const list = activeTopics(topics);
  const ids = new Set(list.map((t) => t.id));
  const placed = new Set<string>();
  const out: GuideTopic[] = [];
  const visiting = new Set<string>();
  const byId = new Map(list.map((t) => [t.id, t]));
  function visit(t: GuideTopic) {
    if (placed.has(t.id) || visiting.has(t.id)) return;
    visiting.add(t.id);
    for (const p of t.prerequisites) {
      const pt = ids.has(p) ? byId.get(p) : undefined;
      if (pt) visit(pt);
    }
    visiting.delete(t.id);
    placed.add(t.id);
    out.push(t);
  }
  list.forEach(visit);
  return out;
}

// The first topic not yet done whose prerequisites are all done; if none
// is ready (odd progress), the first not done. Null when everything's done.
export function nextTopic(topics: GuideTopic[], done: Iterable<string>): GuideTopic | null {
  const d = new Set(done);
  const order = curriculum(topics);
  const ids = new Set(order.map((t) => t.id));
  const todo = order.filter((t) => !d.has(t.id));
  return todo.find((t) => t.prerequisites.every((p) => !ids.has(p) || d.has(p))) ?? todo[0] ?? null;
}

// Done count, total and whole-number percent over active topics only.
export function progress(topics: GuideTopic[], done: Iterable<string>): { done: number; total: number; percent: number } {
  const d = new Set(done);
  const list = activeTopics(topics);
  const n = list.filter((t) => d.has(t.id)).length;
  return { done: n, total: list.length, percent: list.length ? Math.round((n / list.length) * 100) : 0 };
}

export function isKnownTopic(topics: GuideTopic[], id: string): boolean {
  return activeTopics(topics).some((t) => t.id === id);
}
