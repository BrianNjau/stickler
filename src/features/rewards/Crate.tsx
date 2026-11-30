import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';

import { Burst, haptic, motion, palette, radius, space, Text, useMotion, useTheme } from '@/ui';

export const CRATE = 120;

/**
 * idle:    the crate, closed.
 * shaking: the crate rattles while the server picks (it never runs ahead of the real draw).
 * open:    the lid flies off, a burst, and the prize card flips in.
 */
export type CratePhase = 'idle' | 'shaking' | 'open';

/**
 * The crate, drawn: amber box, darker band, a star on the lid. Motion goes through useMotion, so
 * under Reduce Motion each phase is a still frame: closed, then open with the prize showing.
 */
export function Crate({ phase, locked }: { phase: CratePhase; locked?: boolean }) {
  const m = useMotion();
  const shake = useSharedValue(0);
  const lid = useSharedValue(phase === 'open' ? 1 : 0);

  useEffect(() => {
    if (phase === 'shaking') {
      shake.set(
        m.animate(0, ({ withRepeat, withSequence, withTiming }) =>
          withRepeat(withSequence(withTiming(-6, { duration: 70 }), withTiming(6, { duration: 70 }), withTiming(0, { duration: 70 })), -1, false),
        ),
      );
      lid.set(0);
    } else {
      shake.set(m.timing(0, motion.press));
      lid.set(phase === 'open' ? m.animate(1, ({ withSpring }) => withSpring(1, motion.overshoot)) : m.timing(0, motion.state));
    }
  }, [phase, m, shake, lid]);

  const body = useAnimatedStyle(() => ({ transform: [{ rotate: `${shake.get()}deg` }] }));
  const lidStyle = useAnimatedStyle(() => ({
    opacity: 1 - lid.get() * 0.85,
    transform: [{ translateY: -lid.get() * 70 }, { translateX: lid.get() * 26 }, { rotate: `${lid.get() * 24}deg` }],
  }));

  const amber = locked ? palette.light.line2 : palette.light.amber;
  const band = locked ? palette.light.ink3 : palette.light.onButter;
  return (
    <View style={styles.box} accessible={false}>
      <Svg width={CRATE} height={20} style={styles.shadow}>
        <Ellipse cx={CRATE / 2} cy={10} rx={CRATE / 2.3} ry={7} fill={palette.light.ink} opacity={0.35} />
      </Svg>
      <Animated.View style={body}>
        <Svg width={CRATE} height={70}>
          <Rect x={8} y={4} width={CRATE - 16} height={62} rx={8} fill={amber} />
          <Rect x={CRATE / 2 - 9} y={4} width={18} height={62} fill={band} opacity={0.55} />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.lid, lidStyle]}>
        <Svg width={CRATE} height={40}>
          <Rect x={2} y={14} width={CRATE - 4} height={22} rx={6} fill={amber} />
          <Rect x={CRATE / 2 - 9} y={14} width={18} height={22} fill={band} opacity={0.55} />
          <Path d={`M${CRATE / 2} 0 l4 9 h9.5 l-7.7 5.6 3 9.3 -8.8 -6 -8.8 6 3 -9.3 -7.7 -5.6 h9.5 z`} fill={palette.light.inkOn} />
        </Svg>
      </Animated.View>
      {phase === 'open' && <Burst distance={90} size={9} />}
    </View>
  );
}

/** The prize: a card that flips in (scaleX 0 → 1 with a little rise). Under Reduce Motion: there. */
export function PrizeCard({ eyebrow, label, children }: { eyebrow: string; label: string; children?: React.ReactNode }) {
  const { tint } = useTheme();
  const m = useMotion();
  const flip = useSharedValue(m.reduced ? 1 : 0);
  useEffect(() => {
    haptic('crate');
    flip.set(m.animate(1, ({ withDelay, withSpring }) => withDelay(180, withSpring(1, motion.overshoot))));
  }, [m, flip]);
  const look = useAnimatedStyle(() => ({ opacity: Math.min(1, flip.get() * 1.4), transform: [{ scaleX: Math.max(0.02, flip.get()) }, { translateY: (1 - flip.get()) * 14 }] }));
  const butter = tint('butter');
  return (
    <Animated.View style={[styles.prize, { backgroundColor: butter.bg }, look]} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${eyebrow}: ${label}`}>
      <Text variant="label" fg={butter.fg}>
        {eyebrow}
      </Text>
      <Text variant="h2" fg={butter.fg} style={styles.center}>
        {label}
      </Text>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'center', width: CRATE, height: 118, justifyContent: 'flex-end' },
  // The lid sits on the box (its band lines up with the box's), as drawn.
  lid: { position: 'absolute', top: 16, left: 0 },
  shadow: { position: 'absolute', bottom: -12 },
  prize: { borderRadius: radius.panel, padding: space.lg, gap: space.sm, alignItems: 'center' },
  center: { textAlign: 'center' },
});
