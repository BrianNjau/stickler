import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Reward, Vault } from '@/lib/progress';
import {
  Button,
  Card,
  ErrorState,
  MascotBubble,
  radius,
  Screen,
  size,
  ScreenHeader,
  Segmented,
  Sheet,
  Skeleton,
  space,
  StatNumber,
  Text,
  TextField,
  ToggleRow,
  useTheme,
} from '@/ui';
import { ChevronRight, Plus } from '@/ui/icons';

import { vaultCopy as copy } from './copy';
import { Crate, PrizeCard, type CratePhase } from './Crate';

export type VaultState = { kind: 'loading' } | { kind: 'error'; retry: () => void } | { kind: 'ready'; vault: Vault };

export interface VaultViewProps {
  state: VaultState;
  phase: CratePhase;
  prize: string | null;
  /** Why the last opening didn't happen, if it didn't. */
  problem: string | null;
  onOpen: () => void;
  onPrizeDone: () => void;
  onSaveReward: (r: { id?: string; label: string; weight: number; active: boolean }) => Promise<boolean>;
  onDeleteReward: (id: string) => Promise<boolean>;
}

type Editing = { reward: Reward | null } | null;

/** Add or edit one of the user's rewards. */
function RewardSheet({ editing, onClose, onSave, onDelete }: { editing: Editing; onClose: () => void; onSave: VaultViewProps['onSaveReward']; onDelete: VaultViewProps['onDeleteReward'] }) {
  const r = editing?.reward ?? null;
  const [label, setLabel] = useState('');
  const [weight, setWeight] = useState(3);
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forKey, setForKey] = useState<string | null>(null);
  const key = editing ? (r?.id ?? 'new') : null;
  if (key !== forKey) {
    setForKey(key);
    setLabel(r?.label ?? '');
    setWeight(r ? (r.weight >= 5 ? 6 : r.weight >= 2 ? 3 : 1) : 3);
    setActive(r?.active ?? true);
    setError(null);
  }
  const save = async () => {
    if (!label.trim() || busy) return;
    setBusy(true);
    const ok = await onSave({ id: r?.id, label: label.trim(), weight, active });
    setBusy(false);
    if (ok) onClose();
    else setError(copy.sheet.saveFailed);
  };
  return (
    <Sheet visible={!!editing} title={r ? copy.sheet.edit : copy.sheet.add} onClose={onClose}>
      <TextField label={copy.sheet.label} value={label} onChangeText={setLabel} placeholder={copy.sheet.placeholder} error={error} maxLength={120} returnKeyType="done" onSubmitEditing={save} />
      <View style={styles.field}>
        <Text variant="label" color="ink3">
          {copy.sheet.chance}
        </Text>
        <Segmented label={copy.sheet.chance} options={copy.sheet.chances} value={weight} onChange={setWeight} />
      </View>
      <ToggleRow label={copy.sheet.active} description={copy.sheet.activeHint} value={active} onChange={setActive} />
      <Button label={copy.sheet.save} onPress={save} loading={busy} disabled={!label.trim()} />
      {r && (
        <Button
          label={copy.sheet.remove}
          variant="destructive"
          onPress={async () => {
            if (await onDelete(r.id)) onClose();
            else setError(copy.sheet.saveFailed);
          }}
        />
      )}
    </Sheet>
  );
}

function RewardRow({ r, last, onPress }: { r: Reward; last: boolean; onPress: () => void }) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${r.label}. ${r.active ? copy.sheet.active : copy.sheet.activeHint}`}
      accessibilityHint={copy.sheet.edit}
      onPress={onPress}
      style={[styles.row, { borderColor: theme.line }, last && styles.lastRow]}
    >
      <View style={[styles.dot, { backgroundColor: r.active ? theme.good : theme.line2 }]} />
      <Text color={r.active ? 'ink' : 'ink3'} style={styles.grow} numberOfLines={2}>
        {r.label}
      </Text>
      <ChevronRight size={18} color={theme.ink3} />
    </Pressable>
  );
}

function Ready({ v, phase, prize, problem, onOpen, onPrizeDone, onEdit, onSuggest }: { v: Vault; onEdit: (e: Editing) => void; onSuggest: (label: string) => void } & Omit<VaultViewProps, 'state' | 'onSaveReward' | 'onDeleteReward'>) {
  const { hero, tint, theme } = useTheme();
  const butter = tint('butter');
  const on = v.rewards.filter((r) => r.active).length;
  const busy = phase === 'shaking';
  const last = v.claims[0];
  return (
    <View style={styles.stack}>
      <Card elevation="hero" style={styles.hero}>
        <Crate phase={phase} locked={v.tokens < 1 && phase === 'idle'} />
        {phase === 'open' && prize ? (
          <PrizeCard eyebrow={copy.prize.eyebrow} label={prize}>
            <Button label={copy.prize.done} variant="secondary" size="md" block={false} onPress={onPrizeDone} />
          </PrizeCard>
        ) : (
          <>
            <View style={styles.tokens} accessible accessibilityLabel={`${v.tokens} ${copy.tokensReady(v.tokens)}`}>
              <StatNumber value={v.tokens} variant="display" fg={hero.fg} style={styles.tokenNumber} />
              <Text variant="label" fg={hero.fg2}>
                {copy.tokensReady(v.tokens)}
              </Text>
            </View>
            {v.tokens > 0 ? (
              <Button label={busy ? copy.opening : copy.open} variant="accent" loading={busy} disabled={busy} onPress={onOpen} />
            ) : (
              <Text variant="small" fg={hero.fg2} style={styles.center}>
                {v.claims.length ? copy.noneLeft : copy.noTokens}
              </Text>
            )}
          </>
        )}
        {problem && (
          <Text variant="small" fg={hero.fg2} style={styles.center} accessibilityRole="alert">
            {problem}
          </Text>
        )}
      </Card>

      {last && (
        <Card tint="butter">
          <Text variant="label" fg={butter.fg}>
            {copy.lastClaimed}
          </Text>
          <Text variant="h3" fg={butter.fg}>
            {last.label}
          </Text>
          <MascotBubble key={last.id} persona="nimbus" tint="butter" avatar={false}>
            {copy.prize.nimbus}
          </MascotBubble>
        </Card>
      )}

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Text variant="h2" accessibilityRole="header" style={styles.grow}>
            {copy.rewards}
          </Text>
          <Text variant="mono" color="ink3">
            {copy.rewardsAside(on, v.rewards.length)}
          </Text>
        </View>
        <Text variant="small" color="ink2">
          {copy.rewardsHint}
        </Text>
        {v.rewards.length > 0 ? (
          <Card style={styles.list}>
            {v.rewards.map((r, i) => (
              <RewardRow key={r.id} r={r} last={i === v.rewards.length - 1} onPress={() => onEdit({ reward: r })} />
            ))}
          </Card>
        ) : (
          // Nothing is put in the crate for the user: an honest empty state, with ideas they can add.
          <Card>
            <Text color="ink2">{copy.empty}</Text>
            <Text variant="label" color="ink3">
              {copy.ideas}
            </Text>
            <View style={styles.ideas}>
              {copy.suggestions.map((label) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={copy.addIdea(label)}
                  onPress={() => onSuggest(label)}
                  style={({ pressed }) => [styles.idea, { borderColor: theme.line2, backgroundColor: pressed ? theme.surface2 : theme.surface }]}
                >
                  <Plus size={14} color={theme.ink2} />
                  <Text variant="small">{label}</Text>
                </Pressable>
              ))}
            </View>
          </Card>
        )}
        <Button label={copy.add} variant="secondary" icon={Plus} onPress={() => onEdit({ reward: null })} />
      </View>

      {v.claims.length > 1 && (
        <View style={styles.section}>
          <Text variant="h2" accessibilityRole="header">
            {copy.history}
          </Text>
          {v.claims.slice(1).map((c) => (
            <Text key={c.id} variant="small" color="ink2">
              · {c.label}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

function Loading() {
  return (
    <View style={styles.stack}>
      <Card elevation="hero" style={styles.hero} accessible accessibilityLabel={copy.loading} accessibilityState={{ busy: true }}>
        <Skeleton onHero width={120} height={118} rounded={radius.panel} style={styles.selfCenter} />
        <Skeleton onHero width="50%" height={36} style={styles.selfCenter} />
        <Skeleton onHero height={52} rounded={radius.panel} />
      </Card>
      <Skeleton height={220} rounded={radius.panel} />
    </View>
  );
}

/** The Vault: the token balance (token_ledger), the crate (fn_open_crate), and the user's rewards. */
export function VaultView(props: VaultViewProps) {
  const [editing, setEditing] = useState<Editing>(null);
  const { state } = props;
  return (
    <Screen>
      <ScreenHeader title={copy.title} />
      <Text color="ink2">{copy.intro}</Text>
      {state.kind === 'loading' && <Loading />}
      {state.kind === 'error' && <ErrorState hero message={copy.loadFailed.message} action={{ label: copy.loadFailed.action, onPress: state.retry }} />}
      {state.kind === 'ready' && <Ready v={state.vault} {...props} onEdit={setEditing} onSuggest={(label) => void props.onSaveReward({ label, weight: 3, active: true })} />}
      <RewardSheet editing={editing} onClose={() => setEditing(null)} onSave={props.onSaveReward} onDelete={props.onDeleteReward} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  selfCenter: { alignSelf: 'center' },
  field: { gap: space.sm },
  hero: { alignItems: 'stretch', gap: space.lg, paddingTop: space.xxl },
  tokens: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: space.sm, marginTop: space.md },
  tokenNumber: { fontSize: 36, lineHeight: 40 },
  section: { gap: space.md },
  sectionHead: { flexDirection: 'row', alignItems: 'center' },
  list: { paddingVertical: space.xs, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth },
  dot: { width: 10, height: 10, borderRadius: 5 },
  lastRow: { borderBottomWidth: 0 },
  stack: { gap: size.cardGap },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  idea: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: size.hit, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1 },
});
