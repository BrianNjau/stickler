import { Pressable, StyleSheet, View } from 'react-native';

import { DESTINATION_MAX } from '@/lib/plans';
import { haptic, radius, size, space, Text, TextField, useTheme } from '@/ui';

import { destinationCopy as copy } from './copy';

/**
 * The destination, in the user's own words: free text, with examples that fill the field (and stay
 * editable) for anyone who'd rather start from one. Nothing is chosen for them.
 */
export function DestinationField({ value, onChange, autoFocus }: { value: string; onChange: (text: string) => void; autoFocus?: boolean }) {
  const { theme } = useTheme();
  return (
    <View style={styles.col}>
      <TextField label={copy.label} placeholder={copy.placeholder} value={value} onChangeText={onChange} multiline maxLength={DESTINATION_MAX} autoFocus={autoFocus} />
      <Text variant="label" color="ink3">
        {copy.examplesLabel}
      </Text>
      <View style={styles.examples}>
        {copy.examples.map((e) => (
          <Pressable
            key={e}
            accessibilityRole="button"
            accessibilityLabel={copy.useExample(e)}
            onPress={() => {
              haptic('press');
              onChange(e);
            }}
            style={({ pressed }) => [styles.example, { borderColor: theme.line2, backgroundColor: pressed ? theme.surface2 : theme.surface }]}
          >
            <Text variant="small">{e}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  col: { gap: space.md },
  examples: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  example: { minHeight: size.hit, justifyContent: 'center', paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill, borderWidth: 1 },
});
