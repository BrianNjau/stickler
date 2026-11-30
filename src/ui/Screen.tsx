import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from './Rise';
import { useTheme } from './theme';
import { size, space } from './tokens';

export interface ScreenProps {
  children: ReactNode;
  /** Fixed above the scroll: the FAB, a takeover. */
  overlay?: ReactNode;
  /** Extra room at the bottom so the last card clears the FAB. */
  clearFab?: boolean;
}

/**
 * A calm tab screen: warm ground, one scrolling column, gutter padding. Each top-level child
 * rises in on mount, 40 ms after the one before (still under Reduce Motion).
 */
export function Screen({ children, overlay, clearFab }: ScreenProps) {
  const { theme } = useTheme();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.fill, { backgroundColor: theme.ground }]}>
      {/* The keyboard never covers a field: the scroll insets itself and taps go through. */}
      <ScrollView
        contentContainerStyle={[styles.content, clearFab && styles.clearFab]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
      >
        {flatten(children).map((child, i) => (
          <Rise key={i} index={i}>
            {child}
          </Rise>
        ))}
      </ScrollView>
      {overlay && <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>{overlay}</View>}
    </SafeAreaView>
  );
}

/** Top-level children, with inline fragments opened up, so every card gets the column's gap. */
function flatten(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement(child) && child.type === Fragment ? flatten((child as ReactElement<{ children?: ReactNode }>).props.children) : [child],
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    width: '100%',
    // The kit is a phone layout; on wide screens the column stays phone-readable and centred.
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: size.gutter,
    paddingTop: space.xl,
    paddingBottom: space.xxxl,
    gap: size.cardGap,
  },
  clearFab: { paddingBottom: 60 + space.xxxl * 2 },
});
