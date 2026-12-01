// The design states for the Path (docs/design/Path), as real PathData so the preview and the live
// screen share one view. ?state=preview | new | mid | late
import type { PathData, PathMilestone, PathStage } from '@/lib/path';

export type PathState = 'preview' | 'new' | 'mid' | 'late';
export const parsePathState = (s: string | undefined): PathState | null => (s === 'preview' || s === 'new' || s === 'mid' || s === 'late' ? s : null);

const ms = (id: string, title: string, when: string, keystone: boolean, done: boolean): PathMilestone => ({
  id,
  title,
  detail: null,
  skill: null,
  targetLabel: when,
  targetDate: null,
  keystone,
  done,
  xp: keystone ? 500 : 300,
  tokens: keystone ? 5 : 3,
});

/** How far along: 0 = brand new, 1 = the artboard (stage 2), 2 = late (most stages done). */
export function pathPreview(state: PathState): PathData {
  const level = state === 'new' ? 0 : state === 'late' ? 2 : 1;
  const m = {
    saa: ms('m1', 'Cloud associate', 'Oct 2026', true, level >= 1),
    tf: ms('m2', 'Terraform associate', 'Nov 2026', true, level >= 1),
    sap: ms('m3', 'SA Professional', 'Feb 2027', true, level >= 1),
    togaf: ms('m4', 'TOGAF 10', 'Mar 2027', true, level >= 2),
    talks: ms('m5', '20 real conversations', 'Dec 2026', false, level >= 2),
    invoice: ms('m6', 'First invoice paid', 'Feb 2027', true, level >= 2),
  };
  const st = (id: string, title: string, description: string, done: boolean, rule: PathStage['rule'], milestones: PathMilestone[] = [], skill: PathStage['skill'] = null): PathStage => ({
    id,
    title,
    description,
    done,
    rule,
    milestones,
    skill,
  });
  const role = [
    st('s1', 'Cloud credentials', 'SAA, Terraform and CKA on the CV.', level >= 1, 'milestones', [m.saa, m.tf]),
    st('s2', 'Architect credentials', 'SA Professional and TOGAF: the pair that gets you read as an architect, not a senior dev.', level >= 2, 'milestones', [m.sap, m.togaf]),
    st('s3', 'Design portfolio', '10 written design docs. Staff-level hiring runs on written reasoning.', level >= 2, 'skill', [], { key: 'arch', label: 'Architecture', need: 1500, have: level >= 2 ? 1620 : 340 }),
    st('s4', 'Interview machine', '150 problems, 8 mocks. The part nobody enjoys.', false, 'manual'),
    st('s5', 'Offer in hand', 'Negotiated at least once.', false, 'manual'),
  ];
  const build = [
    st('b1', 'Offer written', 'One page: who, what, how much.', level >= 1, 'manual'),
    st('b2', 'First client', 'One paid engagement, start to invoice.', level >= 2, 'milestones', [m.talks, m.invoice]),
    st('b3', 'Three clients', 'Repeatable, not accidental.', false, 'manual'),
    st('b4', 'Runs without heroics', 'A month with no rescue weekends.', false, 'manual'),
  ];
  return {
    goal: { title: 'A senior cloud role, or a consultancy that replaces it', why: 'Options' },
    plan: { summary: null, northStar: 'Optionality: a job that pays like a founder, or a business that means you don’t need one.' },
    tracks: [
      { id: 't1', key: 'job', title: 'Credentials', goalLine: 'A senior role that pays like a founder', destination: 'role', stages: role, done: role.filter((x) => x.done).length },
      { id: 't2', key: 'independence', title: 'Consulting', goalLine: 'Consulting income that doesn’t need a boss', destination: 'build', stages: build, done: build.filter((x) => x.done).length },
    ],
    milestones: Object.values(m),
    week: [
      { key: 'arch', label: 'Architecture', xp: 40 },
      { key: 'cloud', label: 'Cloud', xp: 320 },
    ],
  };
}
