import { X } from './icons';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useMotion } from './motion';
import { Text } from './Text';
import { useTheme } from './theme';
import { elevation, motion, radius, size, space } from './tokens';

export interface SheetProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  children?: ReactNode;
}

const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 900;

/**
 * Bottom sheet. Nothing traps the user: it closes by swipe-down (on the handle and title), by the ×
 * button, by tapping the backdrop, and by the system back gesture / Escape. It rides up with the
 * keyboard, and its content scrolls, so a field being typed into is never hidden.
 */
export function Sheet({ visible, title, onClose, children }: SheetProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const m = useMotion();
  const { height } = useWindowDimensions();
  // Stays mounted after `visible` turns false until the exit animation has finished.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  // Reduce Motion: no exit animation to wait for.
  if (!visible && mounted && m.reduced) setMounted(false);

  const y = useSharedValue(height);
  const dim = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      y.set(m.timing(0, motion.enter));
      dim.set(m.timing(1, motion.enter));
    } else {
      dim.set(m.timing(0, motion.enter));
      if (m.reduced) {
        y.set(height);
        return;
      }
      y.set(
        m.animate(height, ({ withTiming }) =>
          withTiming(height, { duration: motion.enter }, (finished) => {
            if (finished) scheduleOnRN(setMounted, false);
          }),
        ),
      );
    }
  }, [visible, m, height, y, dim]);

  // Animation builders live behind the motion gate on the JS side, so the snap-back hops there.
  const snapBack = () => y.set(m.timing(0, motion.state));
  const close = () => onClose();
  const pan = usePanGesture({
    activeOffsetY: 8,
    onUpdate: (e) => {
      'worklet';
      y.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) scheduleOnRN(close);
      else scheduleOnRN(snapBack);
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: dim.get() * 0.55 }));

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.focusBg }, backdropStyle]}>
          <Pressable
            style={styles.fill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close sheet"
          />
        </Animated.View>

        {/* The one thing that makes room for the keyboard. The sheet shrinks into what is left and
            its body scrolls, so the field being typed into stays in view. */}
        <KeyboardAvoidingView behavior="padding" style={[styles.dock, { paddingTop: insets.top + space.lg }]} pointerEvents="box-none">
          <Animated.View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              elevation.raised,
              { backgroundColor: theme.surface },
              sheetStyle,
            ]}
          >
            <GestureDetector gesture={pan}>
              <View style={styles.grip}>
                <View style={[styles.handle, { backgroundColor: theme.line2 }]} />
                <View style={styles.header}>
                  <Text variant="h2" accessibilityRole="header" style={styles.title}>
                    {title}
                  </Text>
                  <Pressable
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    hitSlop={8}
                    style={[styles.close, { backgroundColor: theme.surface2 }]}
                  >
                    <X size={18} color={theme.ink} strokeWidth={2.4} />
                  </Pressable>
                </View>
              </View>
            </GestureDetector>
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={[styles.body, { paddingBottom: space.xl + insets.bottom }]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dock: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 640,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
    // Shrinks to the space above the keyboard (and below the status bar) instead of overflowing it.
    flexShrink: 1,
  },
  grip: { paddingHorizontal: size.gutter, paddingTop: space.sm, paddingBottom: space.md, gap: space.lg },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: size.gutter, gap: space.lg },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: radius.pill },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { flex: 1 },
  close: {
    width: size.hit,
    height: size.hit,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
