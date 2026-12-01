// WP7: Nimbus on Today. It speaks when there is something to say — a tick, a boss, a combo, a
// finished day, the day waiting to start — and its mood follows: happy after a tick, cool in
// sunglasses at a combo of three or more, asleep after ten idle minutes (a touch wakes it). Tap it
// for a joke and a squish.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { nextMoment, useIdleFor } from '@/lib/activity';
import { say, useLine, useMascotContext, type LineEvent } from '@/lib/lines';
import { MascotBubble, Nimbus, space, Squish, type NimbusMood } from '@/ui';

import { todayCopy as copy } from './copy';

const IDLE_MS = 10 * 60_000;

export interface TodayMascotProps {
  uid: string | null;
  /** The last tick on Today (not untick), as it happened. */
  tick: { event: 'task_done' | 'boss_done'; at: number } | null;
  /** Bumps each time Today comes into view: a fresh idle line per visit. */
  visit: number;
  allDone: boolean;
  /** A session is running. */
  live: boolean;
  /** A line that must be said now instead (the sweep's answer). */
  override?: string | null;
}

export function TodayMascot({ uid, tick, visit, allDone, live, override }: TodayMascotProps) {
  const { combo } = useMascotContext(uid);
  const asleep = useIdleFor(IDLE_MS);
  const [joke, setJoke] = useState<{ text: string; at: number } | null>(null);
  // The latest of a tick and a tap is what Nimbus is talking about.
  const freshTick = tick && (!joke || tick.at > joke.at) ? tick : null;

  const pick: { event: LineEvent; slot: string; mood: NimbusMood; vars?: { count: number } } = asleep
    ? { event: 'sleep', slot: `sleep:${visit}`, mood: 'sleep' }
    : freshTick
      ? { event: freshTick.event, slot: `${freshTick.event}:${freshTick.at}`, mood: 'happy' }
      : allDone
        ? { event: 'day_done', slot: `day_done:${visit}`, mood: 'happy' }
        : live
          ? { event: 'watch', slot: `live:${visit}`, mood: 'focus' }
          : combo >= 3
            ? { event: 'combo', slot: `combo:${combo}`, mood: 'cool', vars: { count: combo } }
            : { event: 'idle', slot: `idle:${visit}`, mood: 'idle' };
  const line = useLine('nimbus', pick.event, pick.slot, pick.vars);

  const showJoke = joke && !asleep && (!tick || joke.at > tick.at);
  const text = override ?? (showJoke ? joke.text : line?.text) ?? null;
  const mood: NimbusMood = override ? 'happy' : showJoke ? 'happy' : pick.mood;
  if (!text) return null;
  return (
    <View style={styles.row}>
      <Squish
        label={copy.nimbusTap}
        hint={copy.nimbusTapHint}
        onTap={() => {
          const j = say('nimbus', 'joke');
          if (j) setJoke({ text: j.text, at: nextMoment() });
        }}
      >
        <Nimbus mood={mood} size={64} fill="sky" />
      </Squish>
      <View style={styles.bubble}>
        <MascotBubble key={text} persona="nimbus" tint="sky" avatar={false}>
          {text}
        </MascotBubble>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  bubble: { flex: 1 },
});
