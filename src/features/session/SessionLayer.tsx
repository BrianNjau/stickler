import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useStore } from 'zustand';

import { useAuth } from '@/lib/auth';
import { tasksOf, useDay } from '@/lib/day';
import { sessionActions, useSessionStore, type Prompt, type SessionBlock } from '@/lib/session';
import { Button, haptic, Nimbus, radius, Sheet, Snitch, space, Text, TextField, useMotion, useSnitchEnabled, useTheme } from '@/ui';
import { Check } from '@/ui/icons';

import { awayLabel, sessionCopy as copy, type CauseKey } from './copy';

/** Who asks: the Snitch, unless the user has switched it off — then Nimbus, gently. */
function Asker({ snitch }: { snitch: boolean }) {
  return <View style={styles.asker}>{snitch ? <Snitch mood="angry" size={56} /> : <Nimbus mood="idle" size={56} />}</View>;
}

// ── pre-flight ─────────────────────────────────────────────────────────────────────────────────

function Preflight({ block, firstTask }: { block: SessionBlock; firstTask: string | null }) {
  const { theme } = useTheme();
  const [checked, setChecked] = useState<boolean[]>(copy.preflight.checks.map(() => false));
  const [mission, setMission] = useState('');
  const all = checked.every(Boolean) && mission.trim().length > 0;
  const launch = (skipped: boolean) => {
    sessionActions.start(block, { preflight: !skipped && all, skipped, intent: skipped ? null : mission.trim() || null });
    router.push('/session');
  };
  return (
    <>
      <Text color="ink2">{copy.preflight.lead(block.title)}</Text>
      <View style={styles.list}>
        {copy.preflight.checks.map((label, i) => (
          <Pressable
            key={label}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: checked[i] }}
            accessibilityLabel={label}
            onPress={() => {
              haptic('press');
              setChecked((c) => c.map((v, j) => (j === i ? !v : v)));
            }}
            style={[styles.check, { borderColor: theme.line }]}
          >
            <View style={[styles.box, checked[i] ? { backgroundColor: theme.ink, borderColor: theme.ink } : { borderColor: theme.line2 }]}>
              {checked[i] && <Check size={14} color={theme.inkOn} strokeWidth={3} />}
            </View>
            <Text style={styles.grow}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <TextField label={copy.preflight.mission} value={mission} onChangeText={setMission} placeholder={copy.preflight.missionPlaceholder(firstTask)} returnKeyType="go" onSubmitEditing={() => launch(false)} />
      <Button label={copy.preflight.launch} onPress={() => launch(false)} />
      <Button label={copy.preflight.skip} variant="quiet" onPress={() => launch(true)} />
      <Text variant="small" color="ink3">
        {copy.preflight.why}
      </Text>
    </>
  );
}

// ── the drift guard ────────────────────────────────────────────────────────────────────────────

function Checkin({ awayMs, snitch }: { awayMs: number; snitch: boolean }) {
  const voice = snitch ? copy.checkin.snitch : copy.checkin.nimbus;
  return (
    <>
      <Asker snitch={snitch} />
      <Text variant="label" color="ink3">
        {voice.eyebrow}
      </Text>
      <Text variant="h2">{voice.title(awayLabel(awayMs))}</Text>
      <Text color="ink2">{voice.body}</Text>
      <Button label={copy.checkin.studying} variant="secondary" onPress={() => sessionActions.checkin('studying', awayMs, copy.checkin.elsewhereSource)} />
      <Button label={copy.checkin.drift} variant="destructive" onPress={() => sessionActions.checkin('drift', awayMs, copy.checkin.elsewhereSource)} />
      <Text variant="small" color="ink3">
        {copy.checkin.tip}
      </Text>
    </>
  );
}

function Receipt({ awayMs, source, snitch }: { awayMs: number; source: string; snitch: boolean }) {
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const log = () => {
    if (body.trim().length < 4) return setError(copy.receipt.tooShort);
    sessionActions.receipt(body, awayMs, source);
  };
  return (
    <>
      <Asker snitch={snitch} />
      <Text variant="label" color="ink3">
        {copy.receipt.eyebrow}
      </Text>
      <Text variant="h2">{copy.receipt.title(source)}</Text>
      <Text color="ink2">{copy.receipt.body(awayLabel(awayMs))}</Text>
      <TextField label={copy.receipt.label} value={body} onChangeText={(v) => (setBody(v), setError(null))} placeholder={copy.receipt.placeholder} error={error} multiline autoFocus />
      <Button label={copy.receipt.log} onPress={log} />
      <Button label={copy.receipt.wandered} variant="destructive" onPress={() => sessionActions.checkin('drift', awayMs, source)} />
    </>
  );
}

function Attention({ snitch }: { snitch: boolean }) {
  const voice = snitch ? copy.attention.snitch : copy.attention.nimbus;
  return (
    <>
      <Asker snitch={snitch} />
      <Text color="ink2">{voice.body}</Text>
      <Button label={copy.attention.yes} onPress={() => sessionActions.answerAttention('yes')} />
      <Button label={copy.attention.no} variant="secondary" onPress={() => sessionActions.answerAttention('no')} />
    </>
  );
}

// ── the snap-out protocol ──────────────────────────────────────────────────────────────────────

const BREATH = [
  { ms: 2000, scale: 0.9 },
  { ms: 1000, scale: 1 },
  { ms: 6000, scale: 0.6 },
] as const;

/** Two physiological sighs, paced. Under Reduce Motion the words lead and the circle stays still. */
function Breath() {
  const { theme } = useTheme();
  const m = useMotion();
  const scale = useSharedValue(0.6);
  const [label, setLabel] = useState<string>(copy.snap.breathReady);
  useEffect(() => {
    let step = 0;
    let cycle = 0;
    let id: ReturnType<typeof setTimeout>;
    const next = () => {
      if (cycle >= 2) return setLabel(copy.snap.breathDone);
      const s = BREATH[step]!;
      setLabel(copy.snap.breath[step]!);
      scale.set(m.timing(s.scale, s.ms));
      step += 1;
      if (step >= BREATH.length) {
        step = 0;
        cycle += 1;
      }
      id = setTimeout(next, s.ms);
    };
    id = setTimeout(next, 400);
    return () => clearTimeout(id);
  }, [m, scale]);
  const look = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <View style={styles.breathSlot} accessible accessibilityLiveRegion="polite" accessibilityLabel={label}>
      <Animated.View style={[styles.breath, { backgroundColor: theme.sky }, look]} />
      <Text variant="h3" style={styles.breathText}>
        {label}
      </Text>
    </View>
  );
}

function SnapOut({ drifted, firstTask }: { drifted: boolean; firstTask: string | null }) {
  const [cause, setCause] = useState<CauseKey | null>(null);
  const [step, setStep] = useState<'cause' | 'breathe' | 'shrink'>('cause');
  const [tiny, setTiny] = useState(firstTask ?? '');
  const causes = Object.entries(copy.snap.causes) as [CauseKey, (typeof copy.snap.causes)[CauseKey]][];

  if (step === 'cause') {
    return (
      <>
        <View style={styles.asker}>
          <Nimbus mood="idle" size={56} />
        </View>
        <Text variant="h2">{copy.snap.title}</Text>
        <Text color="ink2">{drifted ? copy.snap.bodyDrift : copy.snap.body}</Text>
        <View style={styles.list}>
          {causes.map(([k, c]) => (
            <Button
              key={k}
              label={c.label}
              variant="secondary"
              size="md"
              onPress={() => {
                setCause(k);
                setStep('breathe');
              }}
            />
          ))}
        </View>
      </>
    );
  }
  if (step === 'breathe' && cause) {
    const c = copy.snap.causes[cause];
    return (
      <>
        <Text variant="label" color="ink3">
          {copy.snap.step1}
        </Text>
        <Text variant="h2">{c.title}</Text>
        <Text color="ink2">{c.tip}</Text>
        <Breath />
        <Text variant="small" color="ink3">
          {copy.snap.breathIntro}
        </Text>
        <Button label={copy.snap.next} onPress={() => setStep('shrink')} />
      </>
    );
  }
  return (
    <>
      <Text variant="label" color="ink3">
        {copy.snap.step2}
      </Text>
      <Text variant="h2">{copy.snap.shrinkTitle}</Text>
      <Text color="ink2">{copy.snap.shrinkBody}</Text>
      <TextField label={copy.snap.stepLabel} value={tiny} onChangeText={setTiny} autoFocus selectTextOnFocus />
      <Button label={copy.snap.go} onPress={() => sessionActions.sprint(tiny.trim() || (firstTask ?? copy.snap.stepLabel), cause)} />
      <Text variant="small" color="ink3">
        {copy.snap.goNote}
      </Text>
    </>
  );
}

// ── the stamp ──────────────────────────────────────────────────────────────────────────────────

/** "INFRACTION LOGGED", slammed on a confessed drift. The Snitch's alone: skipped when it is muted, and under Reduce Motion. */
function Infraction() {
  const { theme } = useTheme();
  const m = useMotion();
  const snitch = useSnitchEnabled();
  const stamp = useStore(useSessionStore, (s) => s.stamp);
  // The last stamp already shown (starts at the current one, so a stale stamp never replays on mount).
  const [doneFor, setDoneFor] = useState(stamp);
  const visible = stamp > 0 && stamp !== doneFor && snitch && !m.reduced;
  const scale = useSharedValue(1.6);
  const opacity = useSharedValue(0);
  useEffect(() => {
    if (!visible) return;
    scale.set(1.6);
    opacity.set(1);
    scale.set(m.spring(1, { damping: 9, stiffness: 220, mass: 0.7 }));
    const id = setTimeout(() => {
      opacity.set(m.timing(0, 200));
      setDoneFor(stamp);
    }, 950);
    return () => clearTimeout(id);
  }, [visible, stamp, m, scale, opacity]);
  const look = useAnimatedStyle(() => ({ opacity: opacity.get(), transform: [{ scale: scale.get() }, { rotate: '-8deg' }] }));
  if (!visible) return null;
  return (
    <View pointerEvents="none" style={styles.stampLayer} accessibilityLiveRegion="assertive" accessibilityLabel={copy.infraction}>
      <Animated.View style={[styles.stamp, { borderColor: theme.snitch }, look]}>
        <Text variant="h2" fg={theme.snitch} style={styles.stampText}>
          {copy.infraction}
        </Text>
      </Animated.View>
    </View>
  );
}

// ── the layer ──────────────────────────────────────────────────────────────────────────────────

const titleOf = (p: Prompt, snitch: boolean) =>
  p.kind === 'preflight'
    ? copy.preflight.title
    : p.kind === 'checkin'
      ? (snitch ? copy.checkin.snitch : copy.checkin.nimbus).eyebrow
      : p.kind === 'receipt'
        ? copy.receipt.eyebrow
        : p.kind === 'attention'
          ? (snitch ? copy.attention.snitch : copy.attention.nimbus).title
          : copy.snap.eyebrow;

/**
 * Every question the session asks, over whatever screen the user is on: pre-flight, the drift
 * guard's check-in, the brain receipt, attention checks, the snap-out protocol. Each is a Sheet, so
 * each closes (×, swipe, backdrop, back) — closing one simply dismisses the question.
 */
export function SessionLayer() {
  const { user } = useAuth();
  const today = useDay(user?.id ?? null, null);
  const prompt = useStore(useSessionStore, (s) => s.prompt);
  const blockId = useStore(useSessionStore, (s) => s.block?.id ?? null);
  const snitch = useSnitchEnabled();
  // Keep the last prompt on screen while the sheet slides away.
  const [last, setLast] = useState<Prompt | null>(prompt);
  if (prompt && prompt !== last) setLast(prompt);
  const p = prompt ?? last;
  // The block's top unfinished task: the pre-flight's example mission and the snap-out's tiny step.
  const forBlock = p?.kind === 'preflight' ? p.block.id : blockId;
  const order = ['side', 'main', 'boss'];
  const open = tasksOf(today.data?.kind === 'day' ? today.data.blocks.filter((b) => b.id === forBlock) : [])
    .filter((t) => !t.done)
    .sort((a, b) => order.indexOf(b.priority) - order.indexOf(a.priority));
  const firstTask = open[0]?.title ?? null;

  return (
    <>
      <Sheet visible={!!prompt} title={p ? titleOf(p, snitch) : ''} onClose={() => (prompt?.kind === 'attention' ? sessionActions.answerAttention('timeout') : sessionActions.closePrompt())}>
        {p?.kind === 'preflight' && <Preflight key={p.block.id} block={p.block} firstTask={firstTask} />}
        {p?.kind === 'checkin' && <Checkin awayMs={p.awayMs} snitch={snitch} />}
        {p?.kind === 'receipt' && <Receipt awayMs={p.awayMs} source={p.source} snitch={snitch} />}
        {p?.kind === 'attention' && <Attention snitch={snitch} />}
        {p?.kind === 'snap' && <SnapOut key={String(p.drifted)} drifted={p.drifted} firstTask={firstTask} />}
      </Sheet>
      <Infraction />
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  asker: { alignSelf: 'flex-start' },
  list: { gap: space.sm },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderWidth: 1, borderRadius: radius.panel, padding: space.md, minHeight: 48 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  breathSlot: { alignSelf: 'center', width: 180, height: 180, alignItems: 'center', justifyContent: 'center' },
  breath: { position: 'absolute', width: 180, height: 180, borderRadius: 90 },
  breathText: { textAlign: 'center' },
  stampLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  stamp: { borderWidth: 4, borderRadius: 10, paddingHorizontal: space.xl, paddingVertical: space.md },
  stampText: { letterSpacing: 2 },
});
