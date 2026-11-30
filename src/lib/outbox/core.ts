// The outbox core. Pure TypeScript (storage is injected), so it is unit-tested under Node.
//
// Writes queue in order and replay in order. A network failure keeps the write and retries with
// backoff; a rejection by the server drops it (the caller rolls its optimistic state back). Replay
// is safe because every write is idempotent: RPCs dedupe on ledger idempotency keys, inserts carry
// client-minted ids. WP5 swaps the storage for expo-sqlite and widens this to the whole day.
import type { OutboxItem } from '@shared/types';

export interface OutboxStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export type Failure = 'transient' | 'permanent';

/** Network trouble (or an expired token mid-refresh) is worth retrying; anything else is a "no". */
export function classify(e: unknown): Failure {
  const msg =
    e instanceof Error
      ? e.message
      : e && typeof e === 'object' && 'message' in e && typeof e.message === 'string'
        ? e.message
        : String(e);
  return /fetch|network|timed? ?out|offline|socket|ECONN|EAI_AGAIN|jwt|load failed|aborted/i.test(msg) ? 'transient' : 'permanent';
}

export interface OutboxOptions<P> {
  storage: OutboxStorage;
  execute: (payload: P) => Promise<void>;
  onSynced?: (payload: P) => void;
  onRejected?: (payload: P, error: unknown) => void;
  /** The queue just emptied after at least one write landed. */
  onDrained?: () => void;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

export interface Outbox<P> {
  items(): readonly OutboxItem[];
  payloads(): readonly P[];
  enqueue(kind: OutboxItem['kind'], payload: P, meta?: { fn?: string; table?: string }): void;
  flush(): Promise<void>;
  subscribe(listener: () => void): () => void;
  /** Point the queue at another user's storage key (sign-in, sign-out). */
  use(key: string | null): void;
}

const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];
export const backoff = (attempts: number) => BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)] ?? 60_000;

let seq = 0;
const localId = (now: number) => `${now.toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function createOutbox<P>(opts: OutboxOptions<P>): Outbox<P> {
  const now = opts.now ?? Date.now;
  const schedule = opts.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const cancel = opts.cancel ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let key: string | null = null;
  let queue: OutboxItem[] = [];
  let running: Promise<void> | null = null;
  let retry: unknown = null;
  const listeners = new Set<() => void>();

  const load = () => {
    if (!key) return [];
    try {
      const parsed: unknown = JSON.parse(opts.storage.get(key) ?? '[]');
      return Array.isArray(parsed) ? (parsed as OutboxItem[]) : [];
    } catch {
      return [];
    }
  };
  const save = () => {
    if (key) opts.storage.set(key, JSON.stringify(queue));
  };
  const publish = () => {
    save();
    listeners.forEach((l) => l());
  };

  async function drain(): Promise<void> {
    let landed = false;
    while (queue.length) {
      const item = queue[0]!;
      const payload = item.payload as P;
      try {
        await opts.execute(payload);
      } catch (e) {
        if (classify(e) === 'transient') {
          const attempts = item.attempts + 1;
          queue = queue.map((x) => (x.id === item.id ? { ...x, attempts } : x));
          publish();
          if (retry) cancel(retry);
          retry = schedule(() => {
            retry = null;
            void api.flush();
          }, backoff(attempts - 1));
          return;
        }
        queue = queue.slice(1);
        publish();
        opts.onRejected?.(payload, e);
        continue;
      }
      // Landed: tell the caller first (it folds the write into its server copy), then dequeue, so
      // the screen never sees a moment where the write is in neither.
      opts.onSynced?.(payload);
      queue = queue.filter((x) => x.id !== item.id);
      landed = true;
      publish();
    }
    if (landed) opts.onDrained?.();
  }

  const api: Outbox<P> = {
    items: () => queue,
    payloads: () => queue.map((i) => i.payload as P),
    enqueue(kind, payload, meta = {}) {
      queue = [...queue, { id: localId(now()), kind, ...meta, payload, created_at: now(), attempts: 0 }];
      publish();
      void api.flush();
    },
    flush() {
      if (!key) return Promise.resolve();
      if (!running) {
        running = drain().finally(() => {
          running = null;
        });
      }
      return running;
    },
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    use(next) {
      if (next === key) return;
      if (retry) cancel(retry);
      retry = null;
      key = next;
      queue = load();
      listeners.forEach((l) => l());
    },
  };
  return api;
}
