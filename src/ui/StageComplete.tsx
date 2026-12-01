import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { G, Polygon } from 'react-native-svg';

import { Burst } from './Burst';
import { Button } from './Button';
import { haptic } from './haptics';
import { useMotion } from './motion';
import { Ring } from './Ring';
import { chime } from './sound';
import { Text } from './Text';
import { useTheme } from './theme';
import { glow, palette, space } from './tokens';

const BOX = 640;

/** A ray layer. Two of them turn in opposite directions; under Reduce Motion both hold still. */
function RayLayer({ count, seconds, reverse, opacity }: { count: number; seconds: number; reverse?: boolean; opacity: number }) {
  const m = useMotion();
  const spin = useSharedValue(0);
  useEffect(() => {
    spin.set(m.animate(0, ({ withRepeat, withTiming, Easing }) => withRepeat(withTiming(reverse ? -360 : 360, { duration: seconds * 1000, easing: Easing.linear }), -1, false)));
  }, [m, spin, seconds, reverse]);
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.get()}deg` }] }));
  const c = BOX / 2;
  const p = (a: number) => `${c + Math.cos(a) * c},${c + Math.sin(a) * c}`;
  return (
    <Animated.View pointerEvents="none" style={[styles.rays, turn]}>
      <Svg width={BOX} height={BOX}>
        <G opacity={opacity}>
          {Array.from({ length: count }, (_, i) => {
            const a = (i / count) * Math.PI * 2;
            const w = Math.PI / count / 1.5;
            return <Polygon key={i} points={`${c},${c} ${p(a - w)} ${p(a + w)}`} fill={glow.color} />;
          })}
        </G>
      </Svg>
    </Animated.View>
  );
}

/** The stage card rises into place (spring). Under Reduce Motion it is simply there. */
function Lift({ children }: { children: React.ReactNode }) {
  const m = useMotion();
  const t = useSharedValue(m.reduced ? 1 : 0);
  useEffect(() => {
    t.set(m.animate(1, ({ withSpring }) => withSpring(1, { damping: 11, stiffness: 160, mass: 0.8 })));
  }, [m, t]);
  const look = useAnimatedStyle(() => ({ opacity: Math.min(1, t.get() * 1.5), transform: [{ translateY: (1 - t.get()) * 40 }, { scale: 0.92 + t.get() * 0.08 }] }));
  return <Animated.View style={[styles.center, look]}>{children}</Animated.View>;
}

export interface StageCompleteProps {
  eyebrow: string;
  stage: string;
  track: string;
  /** Stages done in the track (this one included), and how many it has. */
  done: number;
  of: number;
  progressLabel: string;
  reward: string;
  line: string;
  cta: string;
  onClose: () => void;
}

/**
 * A stage of the Endgame cleared: one grade above a level-up. Two ray layers turn against each
 * other, two bursts fire in turn, the track's ring fills to its new count and the card lifts in,
 * with a heavy haptic and the chime. Under Reduce Motion every one of those is a still frame: the
 * rays hold, no bursts, the ring is simply full to its count. Tap anywhere, or the button, to go on.
 */
export function StageComplete({ eyebrow, stage, track, done, of, progressLabel, reward, line, cta, onClose }: StageCompleteProps) {
  const { isDark } = useTheme();
  const m = useMotion();
  const [second, setSecond] = useState(false);
  useEffect(() => {
    haptic('crate');
    chime();
    if (m.reduced) return;
    const id = setTimeout(() => setSecond(true), 420);
    return () => clearTimeout(id);
  }, [m.reduced]);
  const ink = palette.light.inkOn;
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Pressable
        style={[styles.fill, { backgroundColor: isDark ? palette.dark.focusBg : palette.light.ink }]}
        onPress={onClose}
        accessibilityViewIsModal
        accessibilityLabel={`${eyebrow}. ${stage}, ${track}. ${progressLabel}. ${reward}. ${line}`}
      >
        <RayLayer count={18} seconds={30} opacity={0.12} />
        <RayLayer count={10} seconds={18} reverse opacity={0.14} />
        <Lift>
          <Text variant="label" fg={palette.light.amber}>
            {eyebrow}
          </Text>
          <View style={styles.ringBox}>
            <Burst distance={150} size={11} />
            {second && <Burst distance={95} size={8} />}
            <Ring value={of ? done / of : 1} size={132} stroke={12} color={palette.light.amber} track={palette.dark.line2} label={progressLabel}>
              <Text variant="h1" fg={ink}>{`${done}/${of}`}</Text>
            </Ring>
          </View>
          <Text variant="display" fg={ink} style={styles.title} accessibilityRole="header">
            {stage}
          </Text>
          <Text variant="label" fg={palette.dark.ink2}>
            {track}
          </Text>
          <Text variant="h3" fg={palette.light.amber}>
            {reward}
          </Text>
          <Text variant="h3" fg={ink} style={styles.line}>
            {line}
          </Text>
          <Button label={cta} variant="secondary" size="md" block={false} onPress={onClose} style={styles.cta} />
        </Lift>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', zIndex: 60, overflow: 'hidden' },
  rays: { position: 'absolute', width: BOX, height: BOX },
  center: { alignItems: 'center', gap: space.md, paddingHorizontal: space.xxl, maxWidth: 520 },
  ringBox: { alignItems: 'center', justifyContent: 'center', width: 180, height: 180 },
  title: { textAlign: 'center', fontSize: 40, lineHeight: 46 },
  line: { textAlign: 'center' },
  cta: { alignSelf: 'center', marginTop: space.sm },
});
