import type { Json } from '@shared/database.types';
import { RPC } from '@shared/types';

import { track } from '../events';
import { requireSupabase } from '../supabase';
import { forgetDraft } from './goals';
import { clampEstimate, isNewQuest, type PlanDraft, type PlanSkill } from './types';

const skillsFrom = (v: Json): PlanSkill[] =>
  (Array.isArray(v) ? v : []).flatMap((s) =>
    s && typeof s === 'object' && !Array.isArray(s) && typeof s.key === 'string'
      ? [{ key: s.key, label: typeof s.label === 'string' ? s.label : s.key }]
      : [],
  );

/** Reads a plan into the editable shape the review screen works on. Same for every creation path. */
export async function loadDraft(planId: string): Promise<PlanDraft> {
  const supabase = requireSupabase();
  const [plan, tracks, milestones, quests] = await Promise.all([
    supabase.from('plans').select('*').eq('id', planId).single(),
    supabase.from('tracks').select('*, stages(*)').eq('plan_id', planId).order('position'),
    supabase.from('milestones').select('*').eq('plan_id', planId).order('position'),
    supabase.from('quest_items').select('*').eq('plan_id', planId).order('created_at'),
  ]);
  if (plan.error) throw plan.error;
  if (tracks.error) throw tracks.error;
  if (milestones.error) throw milestones.error;
  if (quests.error) throw quests.error;
  const p = plan.data;

  return {
    planId,
    goalId: p.goal_id,
    version: p.version,
    northStar: p.north_star ?? '',
    summary: p.summary ?? '',
    clarifyingQuestion: p.clarifying_question?.trim() || null,
    skills: skillsFrom(p.skills),
    tracks: tracks.data.map((t) => ({
      id: t.id,
      title: t.title,
      goalLine: t.goal_line,
      stages: [...t.stages]
        .sort((a, b) => a.position - b.position)
        .map((s) => ({
          id: s.id,
          title: s.title,
          description: s.description,
          requiresMilestones: s.requires_milestones ?? [],
          deleted: false,
        })),
    })),
    milestones: milestones.data.map((m) => ({
      id: m.id,
      title: m.title,
      detail: m.detail,
      coachNote: m.coach_note,
      skill: m.skill,
      targetLabel: m.target_label ?? '',
      isKeystone: m.is_keystone,
      deleted: false,
    })),
    quests: quests.data.map((q) => ({
      id: q.id,
      title: q.title,
      skill: q.skill,
      kind: q.kind,
      estimateMinutes: q.estimate_minutes,
      deleted: false,
    })),
  };
}

export type CommitResult = { ok: true; today: string } | { ok: false; message: string };

const fail = (message: string): CommitResult => ({ ok: false, message });
const TRY_AGAIN = 'That didn’t save. Nothing is lost — try “Start this plan” again.';

/** A quest in fn_start_plan's p_edits: an edit or removal of an existing one, or a new one (no id). */
export type QuestEdit =
  | { id: string; title: string; estimate_minutes: number; deleted: boolean }
  | { title: string; skill: string | null; kind: string; estimate_minutes: number; deleted: false };

export interface PlanEdits {
  milestones: { id: string; title: string; target_label: string; deleted: boolean }[];
  stages: { id: string; title: string; requires_milestones: string[]; deleted: boolean }[];
  quests: QuestEdit[];
}

/** The review edits as fn_start_plan's p_edits. */
export function draftEdits(draft: PlanDraft, original: PlanDraft): PlanEdits {
  const before = new Map(original.quests.map((q) => [q.id, q]));
  const quests: QuestEdit[] = [];
  for (const q of draft.quests) {
    if (!isNewQuest(q)) {
      quests.push({ id: q.id, title: q.title.trim() || before.get(q.id)?.title || '', estimate_minutes: clampEstimate(q.estimateMinutes), deleted: q.deleted });
    } else if (!q.deleted && q.title.trim()) {
      quests.push({ title: q.title.trim(), skill: q.skill, kind: q.kind, estimate_minutes: clampEstimate(q.estimateMinutes), deleted: false });
    }
  }
  return {
    milestones: draft.milestones.map((m) => ({ id: m.id, title: m.title, target_label: m.targetLabel, deleted: m.deleted })),
    stages: draft.tracks.flatMap((t) => t.stages).map((s) => ({ id: s.id, title: s.title, requires_milestones: s.requiresMilestones, deleted: s.deleted })),
    quests,
  };
}

/**
 * "Start this plan": the only commit point. One RPC, one transaction (fn_start_plan): applies the
 * review edits, makes this the one active plan (older plans stay as history, their quests retired)
 * and lays out today and tomorrow. It all lands or none of it does, so a retry is always safe.
 */
export async function commitDraft(draft: PlanDraft, original: PlanDraft): Promise<CommitResult> {
  const edits = draftEdits(draft, original);
  const { data, error } = await requireSupabase().rpc(RPC.startPlan, { p_plan: draft.planId, p_edits: edits as unknown as Json });
  const today = data && typeof data === 'object' && !Array.isArray(data) && typeof data.today === 'string' ? data.today : null;
  if (error || !today) return fail(TRY_AGAIN);

  forgetDraft();
  track('plan_edited', {
    plan_id: draft.planId,
    stages_removed: edits.stages.filter((s) => s.deleted).length,
    milestones_removed: edits.milestones.filter((m) => m.deleted).length,
    quests_added: edits.quests.filter((q) => !('id' in q)).length,
    quests_removed: edits.quests.filter((q) => q.deleted).length,
  });
  track('day_generated', { local_date: today, source: 'plan_start' });
  return { ok: true, today };
}

/** "2026-10-07" + 1 → "2026-10-08", in calendar terms (no timezone drift). */
export function addDays(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const t = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n));
  return t.toISOString().slice(0, 10);
}
