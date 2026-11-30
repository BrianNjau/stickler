// Design states for the Vault (?state=new | mid | high): a brand-new account, mid-progress, and a
// long-time user with their own rewards. Fixtures shaped like the live read; never used live.
import type { Vault } from '@/lib/progress';

const DEFAULTS = [
  'A proper coffee, the expensive one',
  '20 guilt-free minutes of whatever you scroll',
  'One episode tonight',
  'A walk outside with music',
  'Order the good lunch',
  'A 20-minute nap, fully horizontal',
];
const rewards = (labels: string[], off: string[] = []) => labels.map((label, i) => ({ id: `r${i}`, label, weight: 3, active: !off.includes(label) }));
const claims = (labels: string[]) => labels.map((label, i) => ({ id: `c${i}`, label, claimedAt: '2026-11-2' + (8 - i) }));

export type VaultPreviewState = 'new' | 'mid' | 'high';
export const parseVaultState = (s: unknown): VaultPreviewState | null => (s === 'new' || s === 'mid' || s === 'high' ? s : null);

export const vaultPreview: Record<VaultPreviewState, Vault> = {
  new: { tokens: 0, rewards: rewards(DEFAULTS), claims: [] },
  mid: { tokens: 3, rewards: rewards(DEFAULTS), claims: claims(['A proper coffee, the expensive one', 'One episode tonight']) },
  high: {
    tokens: 9,
    rewards: rewards(
      ['Climbing session on Saturday', 'A proper coffee, the expensive one', 'New paperback, no guilt', 'One episode tonight', 'Order the good lunch', 'Sleep in an hour'],
      ['Sleep in an hour'],
    ),
    claims: claims(['New paperback, no guilt', 'Climbing session on Saturday', 'A proper coffee, the expensive one', 'Order the good lunch']),
  },
};

/** What the preview crate "draws": the next active reward, so the sequence can be watched offline. */
export const previewDraw = (v: Vault, n: number) => {
  const on = v.rewards.filter((r) => r.active);
  return on[n % Math.max(1, on.length)]?.label ?? '';
};
