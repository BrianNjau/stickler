import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { Burst } from './Burst';
import { Button } from './Button';
import { haptic } from './haptics';
import { useMotion } from './motion';
import { chime } from './sound';
import { Text } from './Text';
import { useTheme } from './theme';
import { palette, space } from './tokens';

/** The trophy mark: a hexagon in a hexagon (the cabinet's icon, larger). */
export function TrophyMark({ size, fg, bg }: { size: number; fg: string; bg: string }) {
  return (
    <Svg width={size} height={size * (28 / 26)} viewBox="0 0 26 28">
      <Path d="M13 1 L25 8 V20 L13 27 L1 20 V8 Z" fill={fg} />
      <Path d="M13 9 L18 12 V17 L13 20 L8 17 V12 Z" fill={bg} />
    </Svg>
  );
}

/**
 * A trophy unlocked: a full-screen takeover like the level-up. The mark springs in from small,
 * a burst, a heavy haptic and the chime. Under Reduce Motion it is simply there. Tap anywhere, or
 * the button, to carry on.
 */
export function TrophyUnlock({ eyebrow, title, description, xpLine, onClose }: { eyebrow: string; title: string; description: string; xpLine: string; onClose: () => void }) {
  const { isDark, tint } = useTheme();
  const m = useMotion();
  const scale = useSharedValue(m.reduced ? 1 : 0.4);
  useEffect(() => {
    haptic('crate');
    chime();
    scale.set(m.bounce(1));
  }, [m, scale]);
  const look = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const mint = tint('mint');
  const ink = palette.light.inkOn;
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Pressable
        style={[styles.fill, { backgroundColor: isDark ? palette.dark.focusBg : palette.light.ink }]}
        onPress={onClose}
        accessibilityViewIsModal
        accessibilityLabel={`${eyebrow}: ${title}. ${description}. ${xpLine}`}
      >
        <View style={styles.center}>
          <Text variant="label" fg={palette.light.amber}>
            {eyebrow}
          </Text>
          <View style={styles.markBox}>
            <Burst distance={110} size={10} />
            <Animated.View style={look}>
              <TrophyMark size={104} fg={mint.bg} bg={palette.light.ink} />
            </Animated.View>
          </View>
          <Text variant="h1" fg={ink} style={styles.text}>
            {title}
          </Text>
          <Text fg={palette.dark.ink2} style={styles.text}>
            {description}
          </Text>
          <Text variant="mono" fg={palette.light.amber}>
            {xpLine}
          </Text>
          <Button label="Carry on" variant="secondary" size="md" block={false} onPress={onClose} style={styles.cta} />
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', gap: space.lg, paddingHorizontal: space.xxl, maxWidth: 480 },
  markBox: { alignItems: 'center', justifyContent: 'center', minWidth: 160, minHeight: 150 },
  text: { textAlign: 'center' },
  cta: { alignSelf: 'center', marginTop: space.sm },
});

