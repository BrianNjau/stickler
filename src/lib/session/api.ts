// Session RPCs (10_session_engine.sql) and the outbox executor for session writes. Every RPC that
// returns a focus_sessions row folds it straight into the store, so the server's copy is never stale
// for longer than one round trip.
import type { Database, Json } from '@shared/database.types';
import { RPC } from '@shared/types';

import { requireSupabase } from '../supabase';
import type { SessionOp, SessionPhase, SessionSnapshot } from '../timer/clock';
import { session, type SessionBlock } from './store';

type SessionRow = Database['public']['Tables']['focus_sessions']['Row'];

export const toSnapshot = (r: SessionRow): SessionSnapshot => ({
  id: r.id,
  blockId: r.block_id,
  state: r.state as SessionPhase,
  roundIndex: r.round_index,
  roundsPlanned: r.rounds_planned,
  roundMinutes: r.round_minutes,
  roundEndsAt: r.round_ends_at,
  pausedAt: r.paused_at,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  pausedMs: Number(r.paused_ms),
  focusMs: Number(r.focus_ms),
  awayMs: Number(r.away_ms),
  tripMs: Number(r.trip_ms),
  driftCount: r.drift_count,
  suspicion: r.suspicion,
  preflightPassed: r.preflight_passed,
  sprintTaskId: r.sprint_task,
});

const toBlock = (b: { id: string; title: string; intent: string | null; kind: string; skill: string | null; start_local: string; end_local: string }): SessionBlock => ({
  id: b.id,
  title: b.title,
  intent: b.intent,
  kind: b.kind,
  skill: b.skill,
  start: b.start_local.slice(0, 5),
  end: b.end_local.slice(0, 5),
});

const SESSION_WITH_BLOCK = '*, blocks(id, title, intent, kind, skill, start_local, end_local)';

/** The newest session that is still live, with its block. Null: nothing is running. */
export async function fetchLiveSession(uid: string): Promise<{ session: SessionSnapshot; block: SessionBlock | null } | null> {
  const { data, error } = await requireSupabase()
    .from('focus_sessions')
    .select(SESSION_WITH_BLOCK)
    .eq('user_id', uid)
    .in('state', ['running', 'paused', 'break'])
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { session: toSnapshot(data), block: data.blocks ? toBlock(data.blocks) : null };
}

export async function fetchSessionById(id: string): Promise<SessionSnapshot | null> {
  const { data, error } = await requireSupabase().from('focus_sessions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? toSnapshot(data) : null;
}

const obj = (j: Json | null | undefined): Record<string, Json | undefined> => (j && typeof j === 'object' && !Array.isArray(j) ? j : {});
const iso = (t: number) => new Date(t).toISOString();

function row(res: { data: SessionRow | null; error: unknown }): void {
  if (res.error) throw res.error;
  if (res.data) session.setServer(toSnapshot(res.data));
}

/** One queued session write → one RPC. Throws on failure; the outbox decides retry or rollback. */
export async function executeSessionOp(o: SessionOp): Promise<void> {
  const supabase = requireSupabase();
  const check = (r: { error: unknown }) => {
    if (r.error) throw r.error;
  };
  switch (o.op) {
    case 'sessionStart':
      return row(
        await supabase.rpc(RPC.startSession, {
          p_block: o.blockId,
          p_preflight: o.preflight,
          p_skipped: o.skipped,
          p_id: o.id,
          p_at: iso(o.at),
          ...(o.intent ? { p_intent: o.intent } : {}),
          ...(o.sprintTask ? { p_minutes: o.minutes, p_task: o.sprintTask } : {}),
        }),
      );
    case 'sessionEndRound':
      return row(await supabase.rpc(RPC.endRound, { p_session: o.sessionId, p_round: o.round }));
    case 'sessionResume':
      return row(await supabase.rpc(RPC.resumeRound, { p_session: o.sessionId, p_at: iso(o.at) }));
    case 'sessionPause':
      return row(await supabase.rpc(RPC.pauseSession, { p_session: o.sessionId, p_at: iso(o.at) }));
    case 'sessionStop':
      return row(await supabase.rpc(RPC.stopSession, { p_session: o.sessionId, p_at: iso(o.at) }));
    case 'blockComplete': {
      const r = await supabase.rpc(RPC.completeBlock, { p_block: o.blockId });
      check(r);
      const j = obj(r.data);
      if (j.already === true) {
        // Completed already (another device, or a replay): drop our estimate rather than show it.
        const cur = session.get().result;
        if (cur?.blockId === o.blockId && cur.estimate) session.setResult(null);
      } else {
        session.setResult({
          blockId: o.blockId,
          xp: typeof j.xp === 'number' ? j.xp : 0,
          clean: j.clean === true,
          combo: typeof j.combo === 'number' ? j.combo : 0,
          multiplier: typeof j.multiplier === 'number' ? j.multiplier : 1,
          dayComplete: j.day_complete === true,
          estimate: false,
        });
      }
      if (o.sessionId) {
        const s = await fetchSessionById(o.sessionId).catch(() => null);
        if (s) session.setServer(s);
      }
      return;
    }
    case 'interruption':
      return check(
        await supabase.rpc(RPC.logInterruption, {
          p_session: o.sessionId,
          p_kind: o.kind,
          p_away_ms: Math.round(o.awayMs),
          p_id: o.id,
          ...(o.source ? { p_source: o.source } : {}),
          ...(o.note ? { p_note: o.note } : {}),
        }),
      );
    case 'receipt':
      return check(await supabase.rpc(RPC.logReceipt, { p_session: o.sessionId, p_body: o.body, p_id: o.id, ...(o.source ? { p_source: o.source } : {}) }));
    case 'urgeSurfed':
      return check(await supabase.rpc(RPC.urgeSurfed, { p_key: o.key }));
  }
}

/**
 * The server refused a session write (not a network failure: that retries). Take the server's word
 * for the session, so a step that keeps being refused isn't re-queued every second.
 */
export async function sessionWriteRejected(o: SessionOp): Promise<void> {
  const id = 'sessionId' in o ? o.sessionId : o.op === 'sessionStart' ? o.id : null;
  const cur = session.get().server;
  if (!id) return;
  try {
    const s = await fetchSessionById(id);
    if (s) session.setServer(s);
    else if (cur?.id === id || o.op === 'sessionStart') session.setServer(null);
  } catch {
    // Offline after all: the outbox will try again.
  }
}
