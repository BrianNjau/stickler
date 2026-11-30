import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useStore } from 'zustand';

import { useSessionStore, useSessionView } from '@/lib/session';
import { formatClock } from '@/lib/timer/clock';
import { Button, Card, EmptyState, Screen, ScreenHeader, space, Text, useTheme } from '@/ui';
import { Play } from '@/ui/icons';

import { sessionCopy as copy } from './copy';

/** The Focus tab: the running session (one tap back into it), or Nimbus asleep with the way to Today. */
export function FocusIdle() {
  const { theme, hero } = useTheme();
  const { live, clock } = useSessionView();
  const block = useStore(useSessionStore, (s) => s.block);

  return (
    <Screen>
      <ScreenHeader title="Focus" />
      {live && clock ? (
        <Card elevation="hero" style={styles.card}>
          <Text variant="label" fg={theme.amber}>
            {copy.liveCard.label} · {copy.roundPill(clock.round, clock.rounds)}
          </Text>
          <Text variant="h2" fg={hero.fg} accessibilityRole="header">
            {block?.title ?? ''}
          </Text>
          <View style={styles.row}>
            <Text style={styles.time} fg={hero.fg} accessibilityLabel={`${formatClock(clock.remainingMs)} ${clock.phase === 'break' ? copy.breakLabel : copy.leftInRound}`}>
              {formatClock(clock.remainingMs)}
            </Text>
            <Text variant="small" fg={hero.fg2}>
              {clock.phase === 'break' ? copy.breakLabel : clock.phase === 'paused' ? copy.paused : copy.leftInRound}
            </Text>
          </View>
          <Button label={copy.liveCard.back} variant="live" icon={Play} onPress={() => router.push('/session')} />
        </Card>
      ) : (
        <EmptyState hero mascot={{ persona: 'nimbus', mood: 'sleep' }} line={copy.idle.line} action={{ label: copy.idle.action, onPress: () => router.navigate('/') }} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  time: { fontFamily: 'IBMPlexMono_600SemiBold', fontSize: 40, lineHeight: 46, fontVariant: ['tabular-nums'] },
});
