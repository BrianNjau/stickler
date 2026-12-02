import { useState } from 'react';

import { queryClient } from '@/lib/day';
import { track } from '@/lib/events';
import { cleanDestination, updateGoal } from '@/lib/plans';
import { Button, Card, Text, useTheme } from '@/ui';

import { destinationCopy as copy } from './copy';
import { DestinationField } from './DestinationField';

/**
 * For a goal made before the destination was asked at intake: the question, once, in place at the
 * top of the Path. It never fills itself in, and once answered it is the Path's destination card.
 */
export function DestinationAsk({ goalId }: { goalId: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const value = cleanDestination(text);
  const fg = useTheme().tint('butter').fg;

  const save = async () => {
    if (!value) return;
    setBusy(true);
    setFailed(false);
    try {
      await updateGoal(goalId, { destination: value });
      track('destination_set', { where: 'path' });
      await queryClient.invalidateQueries({ queryKey: ['path'] });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card tint="butter">
      <Text variant="label" fg={fg}>
        {copy.askEyebrow}
      </Text>
      <Text variant="h2" fg={fg} accessibilityRole="header">
        {copy.title}
      </Text>
      <Text variant="small" fg={fg}>
        {copy.askBody}
      </Text>
      <DestinationField value={text} onChange={setText} />
      {failed && (
        <Text variant="small" fg={fg} accessibilityLiveRegion="polite">
          {copy.saveFailed}
        </Text>
      )}
      <Button label={copy.save} loading={busy} disabled={!value} onPress={() => void save()} />
    </Card>
  );
}
