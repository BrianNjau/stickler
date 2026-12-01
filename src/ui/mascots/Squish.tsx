import type { ReactNode } from 'react';
import { Pressable } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { haptic } from '../haptics';
import { useMotion } from '../motion';

/**
 * Tap a mascot: it squishes (wide and short, then springs back) and `onTap` says something. Under
 * Reduce Motion there is no squish; the tap still works.
 */
export function Squish({ label, hint, onTap, children }: { label: string; hint?: string; onTap: () => void; children: ReactNode }) {
  const m = useMotion();
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);
  const look = useAnimatedStyle(() => ({ transform: [{ scaleX: sx.get() }, { scaleY: sy.get() }] }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      hitSlop={8}
      onPress={() => {
        haptic('press');
        sx.set(m.animate(1, ({ withSequence, withTiming, withSpring }) => withSequence(withTiming(1.18, { duration: 90 }), withSpring(1, { damping: 6, stiffness: 260, mass: 0.6 }))));
        sy.set(m.animate(1, ({ withSequence, withTiming, withSpring }) => withSequence(withTiming(0.82, { duration: 90 }), withSpring(1, { damping: 6, stiffness: 260, mass: 0.6 }))));
        onTap();
      }}
    >
      <Animated.View style={look}>{children}</Animated.View>
    </Pressable>
  );
}
