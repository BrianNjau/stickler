import { router } from 'expo-router';

import { EmptyState, Screen, ScreenHeader } from '@/ui';

import { notFoundCopy as copy } from './copy';

/** Any address the app doesn't have: say so, and offer the way back. */
export function NotFoundScreen() {
  return (
    <Screen>
      <ScreenHeader title={copy.title} />
      <EmptyState hero mascot={{ persona: 'nimbus', mood: 'idle' }} line={copy.line} action={{ label: copy.action, onPress: () => router.replace('/') }} />
    </Screen>
  );
}
