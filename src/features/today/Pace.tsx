// WP8 on Today: the behind-pace banner (with its one-tap recovery sprint) and the end-of-day sweep.
// Both start sprints as real sessions through the session engine, never a separate timer.
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import type { DayBlock } from '@/lib/day';
import { RECOVERY_MINUTES, SWEEP_SPRINT_MINUTES, callItADay, moveToTomorrow, type PaceUi } from '@/lib/pace';
import { sessionActions } from '@/lib/session';
import { Button, MascotBubble, Nimbus, PriorityPill, radius, Sheet, Snitch, space, Text, useSnitchEnabled, useTheme } from '@/ui';
import { Play } from '@/ui/icons';

import { todayCopy } from './copy';

const copy = todayCopy;

type OpenTask = NonNullable<PaceUi['next']>;

const sessionBlock = (b: Pick<DayBlock, 'id' | 'title' | 'kind' | 'start' | 'end'>) => ({ id: b.id, title: b.title, intent: null, kind: b.kind, skill: null, start: b.start, end: b.end });

/** One tap: a real session, one round of `minutes`, on this task's block. */
function sprint(t: OpenTask, minutes: number, source: 'recovery' | 'sweep') {
  sessionActions.startSprint(sessionBlock(t.block), { id: t.id, title: t.title }, minutes, source);
  router.push('/session');
}

const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Behind by three or more: the Snitch (or Nimbus, with the Snitch off) and the pace bar. */
export function CatchUpBanner({ ui, time = hhmm() }: { ui: PaceUi; time?: string }) {
  const { theme } = useTheme();
  const snitchOn = useSnitchEnabled();
  const { pace, next } = ui;
  const voice = snitchOn ? copy.catchUp.snitch : copy.catchUp.nimbus;
  const donePct = Math.round(pace.donePct * 100);
  const expPct = Math.round(pace.expectedPct * 100);
  return (
    <View style={[styles.banner, { backgroundColor: theme.surface, borderColor: theme.line, borderLeftColor: snitchOn ? theme.snitch : theme.sky }]} accessibilityRole="summary">
      <View style={styles.bannerHead}>
        {snitchOn ? <Snitch mood="angry" size={44} /> : <Nimbus mood="sad" size={44} />}
        <View style={styles.grow}>
          <Text variant="h3" accessibilityRole="header">
            {voice.title(pace.behind)}
          </Text>
          <Text variant="small" color="ink2">
            {voice.body(time, pace.expected, pace.total, pace.done)}
          </Text>
        </View>
      </View>

      <View style={styles.paceRow} accessible accessibilityRole="progressbar" accessibilityLabel={copy.catchUp.paceLabel(donePct, expPct)}>
        <Text variant="mono" color="ink3">
          {copy.catchUp.pace}
        </Text>
        <View style={[styles.track, { backgroundColor: theme.surface2 }]}>
          <View style={[styles.fill, { width: `${donePct}%`, backgroundColor: theme.ink }]} />
          <View style={[styles.marker, { left: `${expPct}%`, backgroundColor: theme.snitch }]} />
        </View>
        <Text variant="mono" color="ink3">
          {copy.catchUp.paceLine(donePct, expPct)}
        </Text>
      </View>

      {next && (
        <View style={styles.nextRow}>
          <Text variant="label" color="ink3">
            {copy.catchUp.next}
          </Text>
          <Text variant="small" style={styles.grow}>
            {next.title}
          </Text>
          <PriorityPill priority={next.priority} />
        </View>
      )}
      {next && <Button label={copy.catchUp.sprint} icon={Play} onPress={() => sprint(next, RECOVERY_MINUTES, 'recovery')} />}
      <Button label={copy.catchUp.snooze} variant="quiet" size="md" onPress={ui.snooze} />
    </View>
  );
}

/**
 * The sweep: the top three unfinished tasks (15 minutes on one, or move it to tomorrow), move the
 * lot, or call it a day. No guilt, no penalty, and it never comes back the same day.
 */
export function SweepSheet({ ui, date, onDone }: { ui: PaceUi; date: string; onDone: (line: string) => void }) {
  const { theme } = useTheme();
  const close = (line?: string) => {
    ui.answerSweep();
    if (line) onDone(line);
  };
  return (
    <Sheet visible={ui.sweepOpen} title={copy.sweep.title} onClose={() => close()}>
      <MascotBubble persona="nimbus" mood="idle" tint="sky">
        {copy.sweep.line(ui.openCount)}
      </MascotBubble>
      <View style={styles.stack}>
        {ui.top.map((t) => (
          <View key={t.id} style={[styles.sweepRow, { borderColor: theme.line, backgroundColor: theme.surface }]}>
            <View style={styles.sweepHead}>
              <Text variant="small" style={styles.grow}>
                {t.title}
              </Text>
              <PriorityPill priority={t.priority} />
            </View>
            <View style={styles.sweepActions}>
              <Button
                label={copy.sweep.sprint}
                accessibilityLabel={copy.sweep.sprintLabel(t.title)}
                icon={Play}
                size="md"
                block={false}
                variant="secondary"
                onPress={() => {
                  close();
                  sprint(t, SWEEP_SPRINT_MINUTES, 'sweep');
                }}
              />
              <Button
                label={copy.sweep.tomorrow}
                accessibilityLabel={copy.sweep.tomorrowLabel(t.title)}
                size="md"
                block={false}
                variant="quiet"
                onPress={() => {
                  moveToTomorrow([t.id]);
                  if (ui.openCount <= 1) close(copy.sweep.moved);
                }}
              />
            </View>
          </View>
        ))}
      </View>
      {ui.openCount > 1 && (
        <Button
          label={copy.sweep.moveAll(ui.openCount)}
          variant="secondary"
          onPress={() => {
            moveToTomorrow(ui.all.map((t) => t.id));
            close(copy.sweep.moved);
          }}
        />
      )}
      <Button
        label={copy.sweep.callIt}
        variant="quiet"
        onPress={() => {
          callItADay(date);
          close(copy.sweep.calledIt);
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, gap: space.xs },
  stack: { gap: space.sm },
  banner: { borderWidth: 1, borderLeftWidth: 5, borderRadius: radius.panel, padding: space.lg, gap: space.md },
  bannerHead: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  track: { flex: 1, height: 8, borderRadius: radius.pill, overflow: 'visible' },
  fill: { height: 8, borderRadius: radius.pill },
  marker: { position: 'absolute', top: -3, bottom: -3, width: 2, marginLeft: -1 },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  // The title gets the full width (it wraps at any text size); the two actions sit under it.
  sweepRow: { gap: space.sm, borderWidth: 1, borderRadius: radius.panel, padding: space.md },
  sweepHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  sweepActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.sm },
});
