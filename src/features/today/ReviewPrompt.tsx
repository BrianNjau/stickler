// On the user's rest day, Today offers the weekly review (WP10). Flat: the screen's hero stays the
// next-block card.
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, MascotBubble, space } from '@/ui';

import { todayCopy as copy } from './copy';

export function ReviewPrompt() {
  return (
    <View style={styles.stack}>
      <MascotBubble persona="nimbus" mood="happy" tint="mint">
        {`${copy.reviewPrompt.title}. ${copy.reviewPrompt.line}`}
      </MascotBubble>
      <Button label={copy.reviewPrompt.action} variant="secondary" onPress={() => router.push('/review')} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
});
