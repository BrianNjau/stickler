import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { requireSupabase } from '@/lib/supabase';
import { ErrorState, Ring, SessionGlow, size, Skeleton, space, Text, useTheme } from '@/ui';
import { X } from '@/ui/icons';

import { sessionCopy as copy } from './copy';

const RING = 268;
const GLOW = 380;

async function fetchSession(id: string) {
  const { data, error } = await requireSupabase()
    .from('focus_sessions')
    .select('id, round_index, rounds_planned, round_minutes, blocks(title, intent, start_local, end_local)')
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

/**
 * WP3a: the session that "Start the timer" just created, shown as it stands — block, mission, round
 * plan — with the ring full and still. The clock itself (rounds, breaks, drift guard) is WP3b.
 */
export function SessionReady({ id }: { id: string }) {
  const { theme } = useTheme();
  const q = useQuery({ queryKey: ['session', id], queryFn: () => fetchSession(id) });
  const s = q.data;
  const block = s?.blocks;

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.focusBg }]} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.column}>
        <View style={styles.top}>
          <Text variant="label" color="ink3">
            {s ? copy.round(s.round_index, s.rounds_planned) : ' '}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.close}
            onPress={close}
            style={[styles.close, { borderColor: theme.line2, backgroundColor: theme.focusCard }]}
          >
            <X size={20} color={theme.ink} />
          </Pressable>
        </View>

        {q.isError ? (
          <ErrorState message={copy.loadFailed.message} action={{ label: copy.loadFailed.action, onPress: () => void q.refetch() }} />
        ) : !s || !block ? (
          <Skeleton width={RING} height={RING} rounded={RING / 2} style={styles.skeleton} />
        ) : (
          <>
            <View style={styles.titles}>
              <Text variant="h1" style={styles.center} accessibilityRole="header">
                {block.title}
              </Text>
              {block.intent ? (
                <Text variant="small" color="ink2" style={styles.center}>
                  <Text variant="small" fg={theme.amber} style={styles.bold}>
                    {copy.mission}
                  </Text>{' '}
                  {block.intent}
                </Text>
              ) : null}
            </View>
            <View style={styles.ringSlot} testID="hero">
              <View style={styles.glow} pointerEvents="none">
                <SessionGlow size={GLOW} />
              </View>
              <Ring value={1} size={RING} stroke={14} color="live" track={theme.focusCard} label={`${s.round_minutes} ${copy.minuteRounds}`}>
                <Text style={styles.timer} fg={theme.ink} accessibilityElementsHidden importantForAccessibility="no">
                  {`${String(s.round_minutes).padStart(2, '0')}:00`}
                </Text>
                <Text variant="label" color="ink3">
                  {copy.ready}
                </Text>
              </Ring>
            </View>
            <Text variant="small" color="ink2" style={styles.center}>
              {copy.readyNote(block.start_local.slice(0, 5), block.end_local.slice(0, 5))}
            </Text>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  column: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: size.gutter, paddingBottom: space.lg, gap: space.xl },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.lg },
  close: { width: size.hit, height: size.hit, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  titles: { gap: space.xs },
  center: { textAlign: 'center' },
  bold: { fontWeight: '600' },
  skeleton: { alignSelf: 'center' },
  ringSlot: { alignSelf: 'center', width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', width: GLOW, height: GLOW, left: (RING - GLOW) / 2, top: (RING - GLOW) / 2 },
  timer: { fontFamily: 'IBMPlexMono_600SemiBold', fontSize: 60, lineHeight: 66, letterSpacing: -1.2, fontVariant: ['tabular-nums'] },
});
