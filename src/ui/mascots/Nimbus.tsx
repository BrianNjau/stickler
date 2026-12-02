import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Line, Path, Text as SvgText } from 'react-native-svg';

import { useMotion } from '../motion';
import type { TintName } from '../theme';
import { palette, skillColors } from '../tokens';
import { useBlink } from './useBlink';

export type NimbusMood = 'idle' | 'focus' | 'happy' | 'sad' | 'cool' | 'sleep';

export interface NimbusProps {
  mood?: NimbusMood;
  /** Rendered width in px; height follows the 80×60 artboard. */
  size?: number;
  /** Body colour. On the artboards Nimbus takes the tint of the bubble or card it sits beside. */
  fill?: TintName | 'paper';
}

// Drawn to docs/design (Intro 3, Sign in): ink outline, tinted body, peach cheeks when pleased.
// Colours are fixed across themes: Nimbus is a character, not a surface.
const c = {
  ink: palette.light.ink,
  cheek: palette.light.amber,
  rain: skillColors[0].solid,
  zzz: palette.light.ink3,
};

const BODY =
  'M18 50c-8 0-14-6-14-13 0-7 5-12 12-13 1-9 9-16 19-16 8 0 14 4 17 11 1 0 2 0 3 0 8 0 15 7 15 15 0 9-7 16-15 16z';

/** Sad: rain falls from under the cloud, on a loop. Under Reduce Motion the drops hang still. */
function Rain({ size }: { size: number }) {
  const m = useMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(m.animate(0, ({ withRepeat, withTiming, Easing }) => withRepeat(withTiming(1, { duration: 900, easing: Easing.in(Easing.quad) }), -1, false)));
    return () => cancelAnimation(t);
  }, [m, t]);
  const fall = useAnimatedStyle(() => ({ opacity: 1 - t.get() * 0.7, transform: [{ translateY: t.get() * size * 0.12 }] }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, fall]}>
      <Svg width="100%" height="100%" viewBox="0 0 80 60">
        <G stroke={c.rain} strokeWidth={2} strokeLinecap="round">
          <Line x1={26} y1={53} x2={25} y2={57} />
          <Line x1={40} y1={53} x2={39} y2={57} />
          <Line x1={54} y1={53} x2={53} y2={57} />
        </G>
      </Svg>
    </Animated.View>
  );
}

/** Asleep: the z's drift up and fade, on a loop. Under Reduce Motion they simply sit there. */
function Zzz() {
  const m = useMotion();
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(m.animate(0, ({ withRepeat, withTiming, Easing }) => withRepeat(withTiming(1, { duration: 2600, easing: Easing.out(Easing.quad) }), -1, false)));
    return () => cancelAnimation(t);
  }, [m, t]);
  const float = useAnimatedStyle(() => ({ opacity: 1 - t.get() * 0.8, transform: [{ translateY: -t.get() * 8 }, { translateX: t.get() * 3 }] }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, float]}>
      <Svg width="100%" height="100%" viewBox="0 0 80 60">
        <SvgText x={62} y={9} fontSize={11} fontWeight="700" fill={c.zzz}>
          z z
        </SvgText>
      </Svg>
    </Animated.View>
  );
}

export function Nimbus({ mood = 'idle', size = 80, fill = 'paper' }: NimbusProps) {
  const m = useMotion();
  const reduced = m.reduced;
  const blinking = useBlink(!reduced && mood !== 'sleep', 4500, 140);
  const y = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(y);
    y.set(0);
    // Gentle hover per mood. Under Reduce Motion, animate() returns 0 and the cloud holds still.
    y.set(
      m.animate(0, ({ withRepeat, withSequence, withTiming, Easing }) => {
        const ease = { easing: Easing.inOut(Easing.sin) };
        if (mood === 'focus' || mood === 'cool')
          return withRepeat(withSequence(withTiming(-4, { duration: 1600, ...ease }), withTiming(0, { duration: 1600, ...ease })), -1);
        if (mood === 'happy') return withRepeat(withSequence(withTiming(-10, { duration: 220 }), withTiming(0, { duration: 380 })), 2);
        if (mood === 'sleep')
          return withRepeat(withSequence(withTiming(-2, { duration: 2400, ...ease }), withTiming(0, { duration: 2400, ...ease })), -1);
        if (mood === 'sad') return withRepeat(withSequence(withTiming(1.5, { duration: 1800, ...ease }), withTiming(0, { duration: 1800, ...ease })), -1);
        return 0;
      }),
    );
  }, [mood, m, y]);

  const motionStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const eyeRy = mood === 'sleep' || blinking ? 0.45 : 3.4;
  const body = fill === 'paper' ? palette.light.ground : palette.light[fill];
  const mouth = { stroke: c.ink, strokeWidth: 2.6, strokeLinecap: 'round' as const, fill: 'none' };
  const box = { width: size, height: (size * 60) / 80 };

  return (
    <Animated.View style={[box, motionStyle]} accessible={false}>
      <View style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%" viewBox="0 0 80 60">
          <Path d={BODY} fill={body} stroke={c.ink} strokeWidth={3} strokeLinejoin="round" />
          {mood === 'happy' && (
            <G opacity={0.45}>
              <Circle cx={24} cy={38} r={3.8} fill={c.cheek} />
              <Circle cx={56} cy={38} r={3.8} fill={c.cheek} />
            </G>
          )}
          <Ellipse cx={33} cy={30} rx={2.6} ry={eyeRy} fill={c.ink} />
          <Ellipse cx={47} cy={30} rx={2.6} ry={eyeRy} fill={c.ink} />
          {mood === 'cool' && <Path d="M24 26h31v3c0 4-3 6-6.5 6S43 33 42 30h-5c-1 3-3 5-6.5 5S24 33 24 29z" fill={c.ink} />}

          {(mood === 'idle' || mood === 'sleep') && <Path d="M35.5 40h9" {...mouth} />}
          {(mood === 'focus' || mood === 'cool') && <Path d="M34.5 38.5q5.5 4.5 11 0" {...mouth} />}
          {mood === 'happy' && <Path d="M34 37.5q6 7 12 0z" fill={c.ink} stroke={c.ink} strokeWidth={1} strokeLinejoin="round" />}
          {mood === 'sad' && <Path d="M34.5 42q5.5-4 11 0" {...mouth} />}
        </Svg>
      </View>
      {mood === 'sad' && <Rain size={size} />}
      {mood === 'sleep' && <Zzz />}
    </Animated.View>
  );
}
