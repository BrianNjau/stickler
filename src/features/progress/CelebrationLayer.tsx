import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/lib/auth';
import { queryClient } from '@/lib/day';
import { kv } from '@/lib/kv';
import { useLine } from '@/lib/lines';
import { ackCelebrations, fetchCelebrations, type Celebration } from '@/lib/progress';
import { LevelUp, StageComplete, TrophyUnlock } from '@/ui';

import { progressCopy as copy } from './copy';

const shownKey = (uid: string) => `stickler.celebrations.shown.${uid}`;

/** A level-up, with Nimbus's line from the library (one pick per celebration). */
function LevelUpSaid({ id, from, to, onClose }: { id: string; from: number; to: number; onClose: () => void }) {
  const line = useLine('nimbus', 'level_up', `level:${id}`, { count: to });
  return <LevelUp from={from} to={to} title={copy.levelUp} line={line?.text ?? ''} onClose={onClose} />;
}

/**
 * Level-ups and trophies, each celebrated exactly once. The server records them the moment an
 * award crosses a level or a trophy unlocks (11_progression.sql); this layer shows what it has
 * not shown yet, one at a time, and acknowledges each as it closes. An acknowledgement that can't
 * reach the server is remembered on the device until it can, so nothing replays — not on reopening
 * the screen, not after a kill, not on a second device.
 */
export function CelebrationLayer() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const q = useQuery({ queryKey: ['celebrations', uid ?? 'none'], queryFn: fetchCelebrations, enabled: !!uid });
  const [shown, setShown] = useState<string[]>([]);
  const [forUid, setForUid] = useState<string | null>(null);
  if (uid !== forUid) {
    setForUid(uid);
    setShown(uid ? (kv.getJSON<string[]>(shownKey(uid)) ?? []) : []);
  }

  // Back in the foreground: anything earned elsewhere (another device, a sync) shows up.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void queryClient.invalidateQueries({ queryKey: ['celebrations'] });
    });
    return () => sub.remove();
  }, []);

  // Acknowledgements that didn't land last time: try again whenever the list arrives.
  const pending = q.data;
  useEffect(() => {
    if (!uid || !pending || shown.length === 0) return;
    const stillOpen = shown.filter((id) => pending.some((c) => c.id === id));
    const settle = (ids: string[]) => {
      setShown(ids);
      kv.setJSON(shownKey(uid), ids);
    };
    if (stillOpen.length === 0) return settle([]);
    ackCelebrations(stillOpen).then(
      () => settle([]),
      () => {},
    );
  }, [uid, pending, shown]);

  const next: Celebration | undefined = pending?.find((c) => !shown.includes(c.id));
  if (!uid || !next) return null;

  const done = () => {
    const ids = [...shown, next.id];
    setShown(ids);
    kv.setJSON(shownKey(uid), ids);
    ackCelebrations([next.id]).then(
      () => {
        queryClient.setQueryData<Celebration[]>(['celebrations', uid], (list) => list?.filter((c) => c.id !== next.id));
      },
      () => {},
    );
  };

  if (next.kind === 'stage') {
    return (
      <StageComplete
        key={next.id}
        eyebrow={copy.stage.eyebrow}
        stage={next.stage}
        track={next.track}
        done={next.done}
        of={next.of}
        progressLabel={copy.stage.progress(next.done, next.of)}
        reward={copy.stage.reward(next.xp, next.tokens)}
        line={copy.stage.line(next.destination, next.done, next.of)}
        cta={copy.stage.cta}
        onClose={done}
      />
    );
  }
  return next.kind === 'level' ? (
    <LevelUpSaid key={next.id} id={next.id} from={next.from} to={next.to} onClose={done} />
  ) : (
    <TrophyUnlock key={next.id} eyebrow={copy.trophy} title={next.title} description={next.description} xpLine={copy.trophyXp(next.xp)} onClose={done} />
  );
}
