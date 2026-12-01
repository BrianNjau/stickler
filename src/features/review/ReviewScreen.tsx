// WP10: the weekly review. Hours, tasks done against planned, skills going quiet, milestones done
// and slipped, and one pace adjustment, offered only when the history supports a number.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useAuth } from '@/lib/auth';
import { applyRescale, paceOffer, useWeeklyReview, type WeeklyReview } from '@/lib/path';
import { Button, Card, ErrorState, MascotBubble, radius, Ring, Screen, ScreenHeader, size, Skeleton, space, StatNumber, Text, useTheme } from '@/ui';

import { reviewCopy as copy } from './copy';

const short = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

function PaceCard({ review }: { review: WeeklyReview }) {
  const { theme, hero } = useTheme();
  const offer = paceOffer(review);
  const [state, setState] = useState<{ busy: boolean; line: string | null }>({ busy: false, line: null });
  const apply = async () => {
    setState({ busy: true, line: null });
    const r = await applyRescale();
    setState({ busy: false, line: r.ok ? copy.pace.done(r.quests) : copy.pace.failed });
  };
  return (
    <Card elevation="hero">
      <Text variant="label" fg={theme.amber}>
        {copy.pace.title}
      </Text>
      {offer.kind === 'notEnough' && (
        <>
          <Text fg={hero.fg}>{copy.pace.notEnough(offer.timed, offer.needed)}</Text>
          <View style={[styles.bar, { backgroundColor: hero.track }]} accessible accessibilityLabel={copy.pace.progress(offer.timed, offer.needed)}>
            <View style={[styles.barFill, { width: `${Math.min(1, offer.timed / offer.needed) * 100}%`, backgroundColor: theme.amber }]} />
          </View>
          <Text variant="mono" fg={hero.fg2}>
            {copy.pace.progress(offer.timed, offer.needed)}
          </Text>
        </>
      )}
      {offer.kind === 'onTheMoney' && <Text fg={hero.fg}>{copy.pace.onTheMoney(10)}</Text>}
      {offer.kind === 'offer' && (
        <>
          <Text variant="h2" fg={hero.fg} accessibilityRole="header">
            {copy.pace.offer(offer.percent, offer.direction)}
          </Text>
          <Text variant="small" fg={hero.fg2}>
            {copy.pace.basis(review.pace.timed)}
          </Text>
          {!state.line && <Button label={copy.pace.apply(offer.factor)} loading={state.busy} onPress={() => void apply()} />}
        </>
      )}
      {offer.kind === 'applied' && <Text fg={hero.fg}>{copy.pace.applied}</Text>}
      {state.line && (
        <Text fg={hero.fg} accessibilityLiveRegion="polite">
          {state.line}
        </Text>
      )}
    </Card>
  );
}

function ReviewView({ review }: { review: WeeklyReview }) {
  const { theme } = useTheme();
  const max = Math.max(1, ...review.skills.map((s) => s.xp));
  const pct = review.tasksPlanned ? review.tasksDone / review.tasksPlanned : 0;
  return (
    <View style={styles.column}>
        <Text color="ink2">{review.restDay ? copy.restDay : copy.notRestDay}</Text>
        <View style={styles.stats}>
          <Card style={styles.stat}>
            <Text variant="label" color="ink3">
              {copy.hours}
            </Text>
            <StatNumber value={review.focusMinutes} format={copy.hoursValue} variant="h2" />
          </Card>
          <Card style={styles.stat} accessibilityLabel={copy.tasksLabel(review.tasksDone, review.tasksPlanned)}>
            <Text variant="label" color="ink3">
              {copy.tasks}
            </Text>
            <View style={styles.statRow}>
              <Ring value={pct} size={40} stroke={5} color={theme.good} label={copy.tasksLabel(review.tasksDone, review.tasksPlanned)}>
                <View />
              </Ring>
              <StatNumber value={review.tasksDone} format={(n) => copy.tasksValue(n, review.tasksPlanned)} variant="h2" />
            </View>
          </Card>
        </View>

        <PaceCard review={review} />

        <View style={styles.section}>
          <Text variant="h2" accessibilityRole="header">
            {copy.skills}
          </Text>
          {review.skills.length === 0 ? (
            <Text color="ink2">{copy.noSkills}</Text>
          ) : (
            <>
              {review.skills.map((s) => {
                const quiet = review.neglected.includes(s.label);
                return (
                  <View key={s.key} style={styles.skillRow} accessible accessibilityLabel={`${s.label}, ${s.xp} XP${quiet ? ', going quiet' : ''}`}>
                    <Text variant="small" color={quiet ? 'ink' : 'ink2'} style={styles.skillLabel}>
                      {s.label}
                    </Text>
                    <View style={[styles.track, { backgroundColor: theme.surface2 }]}>
                      <View style={[styles.fill, { width: `${(s.xp / max) * 100}%`, backgroundColor: quiet ? theme.snitch : theme.ink }]} />
                    </View>
                    <Text variant="mono" color="ink3">
                      {s.xp}
                    </Text>
                  </View>
                );
              })}
              <Text variant="small" color="ink2">
                {review.skills.every((s) => s.xp === 0) ? copy.noSkillXp : review.neglected.length ? copy.neglected(review.neglected) : copy.balanced}
              </Text>
            </>
          )}
        </View>

        <View style={styles.section}>
          <Text variant="h2" accessibilityRole="header">
            {copy.milestones}
          </Text>
          {review.milestonesDone.length === 0 && review.milestonesSlipped.length === 0 ? (
            <Text color="ink2">{copy.noMilestones}</Text>
          ) : (
            <>
              {review.milestonesDone.length > 0 && (
                <Text color="ink2">
                  {copy.milestonesDone(review.milestonesDone.length)}: {review.milestonesDone.map((m) => m.title).join(', ')}
                </Text>
              )}
              {review.milestonesSlipped.map((m) => (
                <Text key={m.title} color="ink2">
                  {copy.slipped(m.title, m.target ? short(m.target) : null)}
                </Text>
              ))}
            </>
          )}
        </View>
    </View>
  );
}

export function ReviewScreen() {
  const { user } = useAuth();
  const q = useWeeklyReview(user?.id ?? null);
  const r = q.data;
  return (
    <Screen>
      <ScreenHeader title={copy.title} eyebrow={r ? copy.range(short(r.from), short(r.to)) : undefined} back={{ fallbackHref: '/path' }} />
      {r ? (
        <ReviewView review={r} />
      ) : q.isError ? (
        <ErrorState hero message={copy.loadFailed.message} action={{ label: copy.loadFailed.action, onPress: () => void q.refetch() }} />
      ) : (
        <View style={styles.section} accessibilityLabel="Loading your review">
          <Skeleton height={90} rounded={radius.card} />
          <Skeleton height={170} rounded={radius.card} />
          <Skeleton height={120} rounded={radius.card} />
        </View>
      )}
      {r && (
        <MascotBubble persona="nimbus" mood="happy" tint="mint">
          {r.tasksDone > 0 ? copy.nimbus.done(r.tasksDone) : copy.nimbus.quiet}
        </MascotBubble>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Screen spaces its own children; a view that renders many cards needs the same gap inside.
  column: { gap: size.cardGap },
  section: { gap: space.md },
  stats: { flexDirection: 'row', gap: space.md },
  stat: { flex: 1 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  bar: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: radius.pill },
  skillRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  skillLabel: { width: 110 },
  track: { flex: 1, height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
});
