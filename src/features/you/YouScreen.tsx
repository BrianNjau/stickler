import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

import { useAccount } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { queryClient } from '@/lib/day';
import { usePlayer } from '@/lib/progress';

import { parseYouState, youPreview } from './preview';
import { YouView } from './YouView';

/** You, live: every figure from fn_player (derived from the ledgers on the server). */
function LiveYou() {
  const { user } = useAuth();
  const { account } = useAccount();
  const uid = user?.id ?? null;
  const q = usePlayer(uid);
  useFocusEffect(
    useCallback(() => {
      if (uid) void queryClient.invalidateQueries({ queryKey: ['player', uid] });
    }, [uid]),
  );
  return (
    <YouView
      name={account?.profile.display_name ?? null}
      state={q.data ? { kind: 'ready', player: q.data } : q.isError ? { kind: 'error', retry: () => void q.refetch() } : { kind: 'loading' }}
    />
  );
}

/** The You screen. ?state=new | mid | high shows a design state (development and the screenshots). */
export function YouScreen() {
  const { state } = useLocalSearchParams<{ state?: string }>();
  const preview = parseYouState(state);
  if (preview) return <YouView name="Brian" state={{ kind: 'ready', player: youPreview[preview] }} />;
  return <LiveYou />;
}
