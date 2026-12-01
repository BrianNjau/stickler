import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Polygon } from 'react-native-svg';

import { useMotion } from './motion';

const PERIOD = 14;

/**
 * Hazard tape: diagonal stripes in two colours, crawling sideways while the camera records (the
 * Snitch's REC bar). Solid shapes, not a gradient. Under Reduce Motion the tape holds still.
 */
export function HazardStripes({ height = 6, width = 640, a, b }: { height?: number; width?: number; a: string; b: string }) {
  const m = useMotion();
  const x = useSharedValue(0);
  useEffect(() => {
    x.set(m.animate(0, ({ withRepeat, withTiming, Easing }) => withRepeat(withTiming(-PERIOD, { duration: 900, easing: Easing.linear }), -1, false)));
    return () => cancelAnimation(x);
  }, [m, x]);
  const crawl = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const n = Math.ceil((width + PERIOD * 2) / PERIOD);
  return (
    <View style={[styles.clip, { height, backgroundColor: b }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
      <Animated.View style={crawl}>
        <Svg width={width + PERIOD * 2} height={height}>
          {Array.from({ length: n }, (_, i) => {
            const x0 = i * PERIOD;
            return <Polygon key={i} points={`${x0},${height} ${x0 + PERIOD / 2},${height} ${x0 + PERIOD / 2 + height},0 ${x0 + height},0`} fill={a} />;
          })}
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', alignSelf: 'stretch' },
});
