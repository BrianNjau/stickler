import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { newId, queryClient } from '@/lib/day';
import { track } from '@/lib/events';
import { deleteReward, openCrate, saveReward, useVault, type Vault } from '@/lib/progress';
import { chime, useMotion } from '@/ui';

import { vaultCopy as copy } from './copy';
import type { CratePhase } from './Crate';
import { parseVaultState, previewDraw, vaultPreview } from './preview';
import { VaultView } from './VaultView';

/** The crate stays shaking at least this long, so the rattle reads (skipped under Reduce Motion). */
const MIN_SHAKE_MS = 650;

function useCrate(draw: (claimId: string) => Promise<{ ok: true; reward: string } | { ok: false; problem: string }>) {
  const m = useMotion();
  const [phase, setPhase] = useState<CratePhase>('idle');
  const [prize, setPrize] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // One id per opening, kept until that opening resolves: a double tap or a retry after a dropped
  // connection sends the same id, and the server spends one token for it.
  const claimId = useRef<string | null>(null);

  const open = async () => {
    if (phase === 'shaking') return;
    claimId.current ??= newId();
    setProblem(null);
    setPhase('shaking');
    const [res] = await Promise.all([draw(claimId.current), new Promise((r) => setTimeout(r, m.reduced ? 0 : MIN_SHAKE_MS))]);
    if (res.ok) {
      claimId.current = null;
      setPrize(res.reward);
      setPhase('open');
      chime();
    } else {
      setPhase('idle');
      setProblem(res.problem);
    }
  };
  const done = () => {
    setPhase('idle');
    setPrize(null);
  };
  return { phase, prize, problem, open, done };
}

function LiveVault() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const q = useVault(uid);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['vault'] });
    void queryClient.invalidateQueries({ queryKey: ['player'] });
  };
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: ['vault'] });
      void queryClient.invalidateQueries({ queryKey: ['player'] });
    }, []),
  );
  const crate = useCrate(async (claimId) => {
    const r = await openCrate(claimId);
    refresh();
    if (r.ok) {
      track('crate_opened', { reward: r.reward });
      return { ok: true, reward: r.reward };
    }
    return { ok: false, problem: copy.failed[r.reason] };
  });
  const save = async (r: { id?: string; label: string; weight: number; active: boolean }) => {
    try {
      await saveReward(uid!, r);
      refresh();
      return true;
    } catch {
      return false;
    }
  };
  const remove = async (id: string) => {
    try {
      await deleteReward(id);
      refresh();
      return true;
    } catch {
      return false;
    }
  };
  return (
    <VaultView
      state={q.data ? { kind: 'ready', vault: q.data } : q.isError ? { kind: 'error', retry: () => void q.refetch() } : { kind: 'loading' }}
      phase={crate.phase}
      prize={crate.prize}
      problem={crate.problem}
      onOpen={() => void crate.open()}
      onPrizeDone={crate.done}
      onSaveReward={save}
      onDeleteReward={remove}
    />
  );
}

/** A design state, fully interactive on local data: the crate can be opened without a server. */
function PreviewVault({ start }: { start: Vault }) {
  const [v, setV] = useState(start);
  const n = useRef(0);
  const crate = useCrate(async () => {
    if (v.tokens < 1) return { ok: false, problem: copy.failed.no_tokens };
    const reward = previewDraw(v, n.current++);
    setV((cur) => ({ ...cur, tokens: cur.tokens - 1, claims: [{ id: `p${n.current}`, label: reward, claimedAt: '' }, ...cur.claims] }));
    return { ok: true, reward };
  });
  return (
    <VaultView
      state={{ kind: 'ready', vault: v }}
      phase={crate.phase}
      prize={crate.prize}
      problem={crate.problem}
      onOpen={() => void crate.open()}
      onPrizeDone={crate.done}
      onSaveReward={async (r) => {
        setV((cur) => ({
          ...cur,
          rewards: r.id ? cur.rewards.map((x) => (x.id === r.id ? { ...x, ...r } : x)) : [...cur.rewards, { id: `n${cur.rewards.length}`, ...r }],
        }));
        return true;
      }}
      onDeleteReward={async (id) => {
        setV((cur) => ({ ...cur, rewards: cur.rewards.filter((x) => x.id !== id) }));
        return true;
      }}
    />
  );
}

/** The Vault. ?state=new | mid | high shows a design state (development and the screenshots). */
export function VaultScreen() {
  const { state } = useLocalSearchParams<{ state?: string }>();
  const preview = parseVaultState(state);
  return preview ? <PreviewVault key={preview} start={vaultPreview[preview]} /> : <LiveVault />;
}
