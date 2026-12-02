// The mascots on a stage (/character?mascots=tour | grid, or /kit in dev), for the WP7 recording and the
// Reduce Motion frame count.
//  tour: Nimbus through its six moods, the Snitch through its three, the Snitch's eye following the
//        pointer, and a tap on Nimbus for a joke and a squish.
//  grid: every mood at once, nothing cycling: what moves here is the motion itself, so under Reduce
//        Motion the page is a single still frame.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { say } from '@/lib/lines';
import { HazardStripes, MascotBubble, Nimbus, Screen, ScreenHeader, Snitch, space, Squish, Text, useTheme, type NimbusMood, type SnitchMood } from '@/ui';

const NIMBUS: NimbusMood[] = ['idle', 'focus', 'happy', 'sad', 'cool', 'sleep'];
const SNITCH: SnitchMood[] = ['asleep', 'watch', 'angry'];

function Tour() {
  const { theme } = useTheme();
  const [step, setStep] = useState(0);
  const [look, setLook] = useState<{ x: number; y: number } | null>(null);
  const [joke, setJoke] = useState<string | null>(null);
  useEffect(() => {
    const id = setInterval(() => setStep((s) => Math.min(s + 1, NIMBUS.length + SNITCH.length)), 1800);
    return () => clearInterval(id);
  }, []);
  const n = NIMBUS[Math.min(step, NIMBUS.length - 1)]!;
  const sn = SNITCH[Math.max(0, Math.min(step - NIMBUS.length, SNITCH.length - 1))]!;
  return (
    <View
      style={styles.stage}
      onPointerMove={(e) => setLook({ x: (e.nativeEvent.pageX - 195) / 195, y: (e.nativeEvent.pageY - 560) / 300 })}
      onTouchMove={(e) => setLook({ x: (e.nativeEvent.pageX - 195) / 195, y: (e.nativeEvent.pageY - 560) / 300 })}
    >
      <View style={styles.slot}>
        <Squish label="Nimbus. Tap for a joke." onTap={() => setJoke(say('nimbus', 'joke')?.text ?? null)}>
          <Nimbus mood={n} size={170} fill="sky" />
        </Squish>
        <Text variant="label" color="ink2" testID="nimbus-mood">{`Nimbus · ${n}`}</Text>
      </View>
      {joke && (
        <MascotBubble key={joke} persona="nimbus" tint="sky" avatar={false}>
          {joke}
        </MascotBubble>
      )}
      <View style={styles.slot}>
        <Snitch mood={sn} size={150} look={look} />
        <Text variant="label" color="ink2" testID="snitch-mood">{`The Snitch · ${sn}`}</Text>
      </View>
      <HazardStripes height={8} a={theme.snitch} b={theme.snitchBg} />
    </View>
  );
}

function Grid() {
  const { theme } = useTheme();
  return (
    <View style={styles.stack}>
      <View style={styles.grid}>
        {NIMBUS.map((m) => (
          <View key={m} style={styles.cell}>
            <Nimbus mood={m} size={96} fill="sky" />
            <Text variant="label" color="ink2">
              {m}
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.grid}>
        {SNITCH.map((m) => (
          <View key={m} style={styles.cell}>
            <Snitch mood={m} size={90} look={{ x: 0.6, y: 0.3 }} />
            <Text variant="label" color="ink2">
              {m}
            </Text>
          </View>
        ))}
      </View>
      <HazardStripes height={8} a={theme.snitch} b={theme.snitchBg} />
    </View>
  );
}

export function MascotStage({ mode }: { mode: 'tour' | 'grid' }) {
  return (
    <Screen>
      <ScreenHeader eyebrow="WP7" title={mode === 'tour' ? 'The mascots, every mood' : 'Every mood at once'} />
      {mode === 'tour' ? <Tour /> : <Grid />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: { gap: space.xl, alignItems: 'stretch' },
  slot: { alignItems: 'center', gap: space.sm },
  stack: { gap: space.xl },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg, justifyContent: 'center' },
  cell: { alignItems: 'center', gap: space.xs, width: 100 },
});
