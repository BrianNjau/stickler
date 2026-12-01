// The session's state on this device. Zustand keeps it outside React's render cycle: the clock
// re-renders only the components that read it.
//
// `server` is the last copy of focus_sessions the server sent (or null). What the screen shows is
// that copy with the queued writes applied and projected to the server's now (see useSessionView).
// `local` is what the server never sees: the study trip in progress, the sprint, the urge hold, when
// the next attention check is due, tunnel vision, and when the app last left the foreground. Both
// persist per user, so a killed app reopens exactly where it was.
import { create } from 'zustand';

import { kv } from '../kv';
import type { SessionSnapshot } from '../timer/clock';

export interface SessionBlock {
  id: string;
  title: string;
  intent: string | null;
  kind: string;
  skill: string | null;
  /** "HH:MM" */
  start: string;
  end: string;
}

export interface Trip {
  source: string;
  url: string | null;
  sessionId: string;
  startedAt: number;
}

export interface Source {
  name: string;
  url: string;
}

export type Prompt =
  | { kind: 'preflight'; block: SessionBlock }
  /** Back from somewhere unsanctioned: the drift guard asks. */
  | { kind: 'checkin'; awayMs: number }
  /** Back from a long study trip (or "I was studying elsewhere"): one thing you learned. */
  | { kind: 'receipt'; awayMs: number; source: string }
  | { kind: 'attention'; shownAt: number }
  /** The snap-out protocol. `drifted`: opened straight after a confessed drift. */
  | { kind: 'snap'; drifted: boolean };

export interface BlockResult {
  blockId: string;
  xp: number;
  clean: boolean;
  combo: number;
  multiplier: number;
  dayComplete: boolean;
  /** True until the server has answered (offline: an estimate). */
  estimate: boolean;
  /** A sprint ended (the block stays open): the task it was for. */
  sprint?: { task: string } | null;
}

export interface LocalState {
  trip: Trip | null;
  sprint: { endsAt: number; step: string } | null;
  urge: { endsAt: number; key: string } | null;
  lastRecallAt: number;
  nextCheckAt: number | null;
  tunnel: boolean;
  /** When the app left the foreground during a running round (server ms), and whether on a trip. */
  away: { at: number; onTrip: boolean } | null;
  sources: Source[];
  /** Sessions whose block has been completed (or queued to be), newest first. */
  finished: string[];
  /** Where the last tick in this session happened (observed ms): the next task's time starts here. */
  tickMark: { sessionId: string; observedMs: number } | null;
}

interface SessionState {
  uid: string | null;
  server: SessionSnapshot | null;
  block: SessionBlock | null;
  local: LocalState;
  prompt: Prompt | null;
  result: BlockResult | null;
  /** Bumps when a round ends in front of the user: the ring pulses, the glow brightens. */
  pulse: number;
  /** Bumps when a drift is confessed: the INFRACTION LOGGED stamp. */
  stamp: number;
  /** The moment the mascot should speak to (a drift, a receipt, an answer), for a minute after it. */
  cue: { event: Cue; at: number } | null;
}

export type Cue = 'block_start' | 'preflight_skip' | 'drift' | 'receipt' | 'attention_yes' | 'attention_no' | 'poke';

const freshLocal = (): LocalState => ({
  trip: null,
  sprint: null,
  urge: null,
  lastRecallAt: 0,
  nextCheckAt: null,
  tunnel: false,
  away: null,
  sources: [],
  finished: [],
  tickMark: null,
});

const key = (uid: string) => `stickler.session.${uid}`;
type Persisted = Pick<SessionState, 'server' | 'block' | 'local' | 'result'>;

export const useSessionStore = create<SessionState>(() => ({
  uid: null,
  server: null,
  block: null,
  local: freshLocal(),
  prompt: null,
  result: null,
  pulse: 0,
  stamp: 0,
  cue: null,
}));

export const session = {
  get: () => useSessionStore.getState(),
  /** Switch to a user's saved state (null: signed out). */
  use(uid: string | null) {
    if (useSessionStore.getState().uid === uid) return;
    const saved = uid ? kv.getJSON<Persisted>(key(uid)) : null;
    useSessionStore.setState({
      uid,
      server: saved?.server ?? null,
      block: saved?.block ?? null,
      local: { ...freshLocal(), ...saved?.local },
      result: saved?.result ?? null,
      prompt: null,
    });
  },
  setServer(server: SessionSnapshot | null, block?: SessionBlock | null) {
    const cur = useSessionStore.getState();
    // Only ever move forward to the same or a newer session (Realtime and RPC replies can cross).
    if (server && cur.server && server.id !== cur.server.id && Date.parse(server.startedAt) < Date.parse(cur.server.startedAt)) return;
    useSessionStore.setState({ server, ...(block !== undefined ? { block } : {}) });
  },
  setBlock: (block: SessionBlock | null) => useSessionStore.setState({ block }),
  patchLocal: (p: Partial<LocalState>) => useSessionStore.setState((s) => ({ local: { ...s.local, ...p } })),
  prompt: (prompt: Prompt | null) => useSessionStore.setState({ prompt }),
  setResult: (result: BlockResult | null) => useSessionStore.setState({ result }),
  pulse: () => useSessionStore.setState((s) => ({ pulse: s.pulse + 1 })),
  stamp: () => useSessionStore.setState((s) => ({ stamp: s.stamp + 1 })),
  cue: (event: Cue) => useSessionStore.setState({ cue: { event, at: Date.now() } }),
};

// Persist what must survive a kill.
useSessionStore.subscribe((s, prev) => {
  if (!s.uid) return;
  if (s.server === prev.server && s.block === prev.block && s.local === prev.local && s.result === prev.result) return;
  kv.setJSON(key(s.uid), { server: s.server, block: s.block, local: s.local, result: s.result } satisfies Persisted);
});
