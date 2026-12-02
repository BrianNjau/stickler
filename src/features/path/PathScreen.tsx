// The Path: the app's answer to "why am I doing this", drawn only from the user's own plan and words
// — the destination at the top (what finishing gets them, as they said it; asked once in place if
// their goal predates the question), every track feeding into it with its progress, the tracks as
// tabs when there are several, every stage with how it completes, "You are here" as the screen's one
// hero, and the milestone timeline. Ticking a keystone milestone ticks
// its stage, server-side, and the stage celebration follows (CelebrationLayer).
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { useLine } from '@/lib/lines';
import {
  completeMilestone,
  completeStage,
  currentStage,
  towardDestination,
  usePath,
  type PathData,
  type PathMilestone,
  type PathStage,
  type PathTrack,
} from '@/lib/path';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  MascotBubble,
  Pill,
  radius,
  Ring,
  Screen,
  ScreenHeader,
  Sheet,
  size,
  Skeleton,
  space,
  StatNumber,
  Text,
  useSnitchEnabled,
  useTheme,
} from '@/ui';
import { Check, Flag } from '@/ui/icons';

import { DestinationAsk, destinationCopy } from '../destination';
import { pathCopy as copy } from './copy';

type Confirm = { kind: 'milestone'; m: PathMilestone } | { kind: 'stage'; s: PathStage };

// ── pieces ────────────────────────────────────────────────────────────────────────────────────

function Dot({ done, here, n }: { done: boolean; here: boolean; n: number }) {
  const { theme } = useTheme();
  if (done)
    return (
      <View style={[styles.dot, { backgroundColor: theme.good, borderColor: theme.good }]}>
        <Check size={16} color={theme.inkOn} strokeWidth={3} />
      </View>
    );
  return (
    <View style={[styles.dot, { backgroundColor: theme.surface, borderColor: here ? theme.amber : theme.line2 }]}>
      <Text variant="mono" color={here ? 'ink' : 'ink3'}>
        {n}
      </Text>
    </View>
  );
}

/** The plan's own tracks, as tabs (only when there is more than one). */
function TrackTabs({ tracks, selected, onSelect }: { tracks: PathTrack[]; selected: string; onSelect: (id: string) => void }) {
  const { theme } = useTheme();
  return (
    <View style={styles.destRow} accessibilityRole="tablist">
      {tracks.map((t) => {
        const on = t.id === selected;
        const progress = t.stages.length ? t.done / t.stages.length : 0;
        return (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={copy.trackTab(t.title, t.done, t.stages.length)}
            onPress={() => onSelect(t.id)}
            style={[styles.destTab, on ? { backgroundColor: theme.ink, borderColor: theme.ink } : { backgroundColor: theme.surface, borderColor: theme.line2 }]}
          >
            <Ring value={progress} size={34} stroke={4} color={on ? theme.amber : theme.ink3} track={on ? theme.ink2 : theme.line} label={copy.stagesDone(t.done, t.stages.length)}>
              <View />
            </Ring>
            <Text variant="small" fg={on ? theme.inkOn : theme.ink} style={styles.destText}>
              {t.title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The destination every track feeds into, in the user's own words, with each track's way toward it. */
function DestinationCard({ destination, tracks }: { destination: string; tracks: PathTrack[] }) {
  const { theme, tint } = useTheme();
  const butter = tint('butter');
  const toward = towardDestination(tracks);
  return (
    <Card tint="butter">
      <Text variant="label" fg={butter.fg}>
        {destinationCopy.card}
      </Text>
      <Text variant="h2" fg={butter.fg} accessibilityRole="header">
        {destination}
      </Text>
      {toward.tracks.length > 0 && (
        <View style={styles.toward}>
          <Text variant="small" fg={butter.fg}>
            {destinationCopy.feeds(toward.tracks.length)}
          </Text>
          {toward.tracks.map((t) => (
            <View key={t.id} style={styles.towardRow} accessible accessibilityLabel={`${t.title}: ${destinationCopy.toward(t.done, t.of)}`}>
              <View style={styles.towardHead}>
                <Text variant="small" fg={butter.fg} style={[styles.grow, styles.bold]}>
                  {t.title}
                </Text>
                <Text variant="mono" fg={butter.fg}>
                  {t.done}/{t.of}
                </Text>
              </View>
              <View style={[styles.bar, { backgroundColor: theme.surface }]}>
                <View style={[styles.barFill, { width: `${t.of ? (t.done / t.of) * 100 : 0}%`, backgroundColor: theme.ink }]} />
              </View>
            </View>
          ))}
          <StatNumber value={toward.done} format={(n) => destinationCopy.toward(n, toward.of)} variant="mono" fg={butter.fg} />
        </View>
      )}
    </Card>
  );
}

/** A track as the plan wrote it: its title, its goal line, its progress. */
function TrackCard({ track }: { track: PathTrack }) {
  const { theme, tint } = useTheme();
  const sky = tint('sky');
  const total = track.stages.length;
  return (
    <Card tint="sky">
      <Text variant="h2" fg={sky.fg} accessibilityRole="header">
        {track.title}
      </Text>
      {track.goalLine && (
        <Text variant="small" fg={sky.fg}>
          {track.goalLine}
        </Text>
      )}
      {total > 0 && (
        <>
          <View style={[styles.bar, { backgroundColor: theme.surface }]} accessible={false}>
            <View style={[styles.barFill, { width: `${(track.done / total) * 100}%`, backgroundColor: theme.ink }]} />
          </View>
          <StatNumber value={track.done} format={(n) => copy.stagesDone(n, total)} variant="mono" fg={sky.fg} />
        </>
      )}
    </Card>
  );
}

function MilestoneRow({ m, onHero, onTick }: { m: PathMilestone; onHero?: boolean; onTick?: () => void }) {
  const { theme, hero } = useTheme();
  const fg = onHero ? hero.fg : theme.ink;
  const fg2 = onHero ? hero.fg2 : theme.ink3;
  const box = (
    <View style={[styles.box, m.done ? { backgroundColor: theme.good, borderColor: theme.good } : { borderColor: onHero ? hero.track : theme.line2 }]}>
      {m.done && <Check size={12} color={theme.inkOn} strokeWidth={3} />}
    </View>
  );
  return (
    <Pressable
      disabled={m.done || !onTick}
      onPress={onTick}
      accessibilityRole={onTick && !m.done ? 'button' : undefined}
      accessibilityLabel={`${m.title}${m.targetLabel ? `, ${m.targetLabel}` : ''}${m.keystone ? `, ${copy.keystone}` : ''}${m.done ? `, ${copy.done}` : `. ${copy.didIt}`}`}
      style={styles.msRow}
    >
      {box}
      <Text fg={fg} style={[styles.grow, m.done && styles.struck]}>
        {m.title}
      </Text>
      {m.targetLabel && (
        <Text variant="mono" fg={fg2}>
          {m.targetLabel}
        </Text>
      )}
    </Pressable>
  );
}

function RuleLine({ s }: { s: PathStage }) {
  if (s.rule === 'skill' && s.skill)
    return (
      <Text variant="mono" color="ink3">
        {copy.skillRule(s.skill.label, s.skill.need, s.skill.have)}
      </Text>
    );
  if (s.rule === 'milestones')
    return (
      <Text variant="mono" color="ink3">
        {copy.ticksItself(s.milestones.length)}: {s.milestones.map((m) => m.title).join(', ')}
      </Text>
    );
  return (
    <Text variant="mono" color="ink3">
      {copy.manualRule}
    </Text>
  );
}

/** "You are here": the screen's one hero. */
function HereCard({ s, n, onConfirm }: { s: PathStage; n: number; onConfirm?: (c: Confirm) => void }) {
  const { theme, hero } = useTheme();
  const total = s.rule === 'milestones' ? s.milestones.length : s.rule === 'skill' && s.skill ? s.skill.need : 1;
  const have = s.rule === 'milestones' ? s.milestones.filter((m) => m.done).length : s.rule === 'skill' && s.skill ? Math.min(s.skill.have, s.skill.need) : 0;
  const pct = total ? have / total : 0;
  return (
    <Card elevation="hero">
      <View style={styles.heroTop}>
        <Ring value={pct} size={56} color={theme.amber} track={hero.track} label={copy.stageProgress(Math.round(pct * 100))}>
          <Text variant="mono" fg={hero.fg}>
            {n}
          </Text>
        </Ring>
        <View style={styles.grow}>
          <Text variant="label" fg={theme.amber}>
            {copy.youAreHere}
          </Text>
          <Text variant="h2" fg={hero.fg} accessibilityRole="header">
            {s.title}
          </Text>
        </View>
      </View>
      {s.description && (
        <Text variant="small" fg={hero.fg2}>
          {s.description}
        </Text>
      )}
      {s.rule === 'milestones' && (
        <View style={[styles.checklist, { borderColor: hero.track }]}>
          <Text variant="mono" fg={hero.fg2}>
            {copy.ticksItself(s.milestones.length)}
          </Text>
          {s.milestones.map((m) => (
            <MilestoneRow key={m.id} m={m} onHero onTick={onConfirm && !m.done ? () => onConfirm({ kind: 'milestone', m }) : undefined} />
          ))}
        </View>
      )}
      {s.rule === 'skill' && s.skill && (
        <Text variant="mono" fg={hero.fg2}>
          {copy.skillRule(s.skill.label, s.skill.need, s.skill.have)}
        </Text>
      )}
      {s.rule === 'manual' && (
        <>
          <Text variant="small" fg={hero.fg2}>
            {copy.manualRule}
          </Text>
          {onConfirm && <Button label={copy.markStage} variant="secondary" onPress={() => onConfirm({ kind: 'stage', s })} />}
        </>
      )}
    </Card>
  );
}

function TrackStages({ track, heroHere, showTitle, onConfirm }: { track: PathTrack; heroHere: boolean; showTitle: boolean; onConfirm?: (c: Confirm) => void }) {
  const here = currentStage(track);
  return (
    <View style={styles.track}>
      {showTitle && (
        <View style={styles.trackHead}>
          <Text variant="h3" accessibilityRole="header">
            {track.title}
          </Text>
          {track.goalLine && (
            <Text variant="small" color="ink2">
              {track.goalLine}
            </Text>
          )}
        </View>
      )}
      {track.stages.map((s, i) =>
        s.id === here?.id && heroHere ? (
          <HereCard key={s.id} s={s} n={i + 1} onConfirm={onConfirm} />
        ) : (
          <View key={s.id} style={styles.stage}>
            <Dot done={s.done} here={s.id === here?.id} n={i + 1} />
            <View style={styles.stageBody}>
              <View style={styles.titleRow}>
                <Text variant="h3" color={s.done ? 'ink' : s.id === here?.id ? 'ink' : 'ink2'} style={[styles.shrink, s.done && styles.struck]}>
                  {s.title}
                </Text>
                {s.id === here?.id && <Pill label={copy.youAreHere} tint="butter" />}
              </View>
              {s.description && (
                <Text variant="small" color="ink2">
                  {s.description}
                </Text>
              )}
              {!s.done && <RuleLine s={s} />}
              {!s.done && s.rule === 'manual' && s.id === here?.id && onConfirm && (
                <Button label={copy.markStage} variant="secondary" size="md" block={false} onPress={() => onConfirm({ kind: 'stage', s })} />
              )}
            </View>
          </View>
        ),
      )}
      {!here && (
        <Text variant="small" color="ink2">
          {copy.trackComplete}
        </Text>
      )}
    </View>
  );
}

function Timeline({ milestones, onConfirm }: { milestones: PathMilestone[]; onConfirm?: (c: Confirm) => void }) {
  const { theme } = useTheme();
  return (
    <View style={styles.section}>
      <Text variant="h2" accessibilityRole="header">
        {copy.milestones}
      </Text>
      {milestones.map((m, i) => (
        <View key={m.id} style={styles.tlRow}>
          <View style={styles.tlRail}>
            <View style={[styles.tlNode, m.done ? { backgroundColor: theme.good, borderColor: theme.good } : { backgroundColor: theme.surface, borderColor: m.keystone ? theme.amber : theme.line2 }]}>
              {m.done ? <Check size={12} color={theme.inkOn} strokeWidth={3} /> : m.keystone ? <Flag size={11} color={theme.amber} /> : null}
            </View>
            {i < milestones.length - 1 && <View style={[styles.tlLine, { backgroundColor: theme.line }]} />}
          </View>
          <View style={styles.tlBody}>
            <View style={styles.titleRow}>
              <Text variant="small" color={m.done ? 'ink2' : 'ink'} style={[styles.shrink, m.done && styles.struck]}>
                {m.title}
              </Text>
              {m.keystone && <Pill label={copy.keystone} tint="butter" />}
            </View>
            {m.targetLabel && (
              <Text variant="mono" color="ink3">
                {m.targetLabel}
              </Text>
            )}
            {!m.done && onConfirm && (
              <Button label={copy.didIt} accessibilityLabel={`${copy.didIt}: ${m.title}`} variant="quiet" size="md" block={false} onPress={() => onConfirm({ kind: 'milestone', m })} />
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

function ConfirmSheet({ confirm, onClose }: { confirm: Confirm | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const close = () => {
    setFailed(false);
    onClose();
  };
  const yes = async () => {
    if (!confirm) return;
    setBusy(true);
    setFailed(false);
    const r = confirm.kind === 'milestone' ? await completeMilestone(confirm.m.id) : await completeStage(confirm.s.id);
    setBusy(false);
    if (r.ok) close();
    else setFailed(true);
  };
  const title = confirm?.kind === 'stage' ? copy.confirm.stageTitle : copy.confirm.milestoneTitle;
  const body = !confirm ? '' : confirm.kind === 'stage' ? copy.confirm.stageBody(confirm.s.title) : copy.confirm.milestoneBody(confirm.m.title, confirm.m.xp, confirm.m.keystone);
  return (
    <Sheet visible={!!confirm} title={title} onClose={close}>
      <Text color="ink2">{body}</Text>
      {failed && (
        <Text variant="small" color="ink2" accessibilityLiveRegion="polite">
          {copy.confirm.failed}
        </Text>
      )}
      <Button label={copy.confirm.yes} loading={busy} onPress={() => void yes()} />
      <Button label={copy.confirm.notYet} variant="quiet" onPress={close} />
    </Sheet>
  );
}

/** The whole Path for the user's plan. */
function PathView({ data, onConfirm }: { data: PathData; onConfirm: (c: Confirm) => void }) {
  const snitchOn = useSnitchEnabled();
  const [selected, setSelected] = useState<string>(() => (data.tracks.find((t) => currentStage(t)) ?? data.tracks[0])?.id ?? '');
  const track = data.tracks.find((t) => t.id === selected) ?? data.tracks[0] ?? null;
  const quiet = data.week.length >= 2 ? data.week[0] : null;
  return (
    <View style={styles.column}>
      <ScreenHeader title={copy.title} />
      {/* The answer to "why am I doing this" is the user's, never the plan's: asked once if missing. */}
      {data.goal.destination ? (
        <DestinationCard destination={data.goal.destination} tracks={data.tracks} />
      ) : data.goal.id ? (
        <DestinationAsk goalId={data.goal.id} />
      ) : null}
      {data.tracks.length > 1 && <TrackTabs tracks={data.tracks} selected={track?.id ?? ''} onSelect={setSelected} />}
      {track ? (
        <>
          <TrackCard track={track} />
          <TrackStages track={track} heroHere showTitle={false} onConfirm={onConfirm} />
        </>
      ) : (
        <Text color="ink2">{copy.noTracks}</Text>
      )}
      {data.milestones.length > 0 && <Timeline milestones={data.milestones} onConfirm={onConfirm} />}
      <Card onPress={() => router.push('/review')} accessibilityLabel={`${copy.review.title}. ${copy.review.line}`} accessibilityHint={copy.review.action}>
        <Text variant="h3">{copy.review.title}</Text>
        <Text variant="small" color="ink2">
          {copy.review.line}
        </Text>
      </Card>
      {quiet && <QuietSkill label={quiet.label} xp={quiet.xp} snitchOn={snitchOn} />}
    </View>
  );
}

/** The week's quietest skill, in the Snitch's words (Nimbus's, when the Snitch is off). */
function QuietSkill({ label, xp, snitchOn }: { label: string; xp: number; snitchOn: boolean }) {
  const line = useLine('snitch', 'roast', `roast:${label}:${xp}:${snitchOn ? 'on' : 'off'}`, { skill: label, xp });
  if (!line) return null;
  return line.persona === 'snitch' ? (
    <MascotBubble persona="snitch">{line.text}</MascotBubble>
  ) : (
    <MascotBubble persona="nimbus" mood="idle">
      {line.text}
    </MascotBubble>
  );
}

function PathSkeleton() {
  return (
    <View style={styles.section} accessibilityLabel="Loading your path">
      <Skeleton height={56} rounded={radius.panel} />
      <Skeleton height={150} rounded={radius.card} />
      <Skeleton height={190} rounded={radius.card} />
      <Skeleton height={60} rounded={radius.panel} />
      <Skeleton height={60} rounded={radius.panel} />
    </View>
  );
}

/** The Path: the user's own plan, or an honest empty state when there is none. */
export function PathScreen() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const q = usePath(uid);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  return (
    <Screen>
      {q.data ? (
        <PathView key={uid} data={q.data} onConfirm={setConfirm} />
      ) : q.data === null ? (
        <>
          <ScreenHeader title={copy.title} />
          <EmptyState hero mascot={{ persona: 'nimbus', mood: 'focus' }} line={copy.empty.line} action={{ label: copy.empty.action, onPress: () => router.push('/intake') }} />
        </>
      ) : q.isError ? (
        <>
          <ScreenHeader title={copy.title} />
          <ErrorState hero message={copy.loadFailed.message} action={{ label: copy.loadFailed.action, onPress: () => void q.refetch() }} />
        </>
      ) : (
        <>
          <ScreenHeader title={copy.title} />
          <PathSkeleton />
        </>
      )}
      <ConfirmSheet confirm={confirm} onClose={() => setConfirm(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  bold: { fontWeight: '600' },
  // Screen spaces its own children; a view that renders many cards needs the same gap inside.
  column: { gap: size.cardGap },
  toward: { gap: space.sm },
  towardRow: { gap: space.xs },
  towardHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  section: { gap: space.md },
  track: { gap: size.cardGap },
  trackHead: { gap: space.xs },
  destRow: { flexDirection: 'row', gap: space.sm },
  destTab: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.hit + 8, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.panel, borderWidth: 1 },
  destText: { flex: 1, fontWeight: '600' },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  checklist: { borderWidth: 1, borderRadius: radius.control, padding: space.lg, gap: space.sm },
  msRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: size.hit },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  struck: { textDecorationLine: 'line-through' },
  stage: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.xs },
  stageBody: { flex: 1, gap: space.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  dot: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: radius.pill },
  tlRow: { flexDirection: 'row', gap: space.md },
  tlRail: { width: 22, alignItems: 'center' },
  tlNode: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  tlLine: { width: 2, flex: 1, marginTop: 2 },
  tlBody: { flex: 1, gap: 2, paddingBottom: space.md },
});
