import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';

import { useAuth } from '@/lib/auth';
import { tasksOf, useDay, useSync, useTangents, xpOf, type DayTask } from '@/lib/day';
import { sessionActions, useSessionStore, useSessionView } from '@/lib/session';
import { formatClock, formatObserved, GUARD, observedMs } from '@/lib/timer/clock';
import {
  Button,
  elevation,
  glow,
  HazardStripes,
  MascotBubble,
  radius,
  Ring,
  SessionGlow,
  Sheet,
  size,
  Snitch,
  space,
  Squish,
  StatNumber,
  TaskCard,
  Text,
  TextField,
  ThemeOverride,
  useMotion,
  useSnitchEnabled,
  useTheme,
  bubbleCopy,
  type NimbusMood,
  type SnitchMood,
} from '@/ui';
import { BookOpen, CircleParking, Pause, Play, X } from '@/ui/icons';
import { useLine, type LineEvent } from '@/lib/lines';

import { sessionCopy as copy } from './copy';
import { CLOSE_SIZE, lineFit, PAUSE_HEIGHT, ringFor } from './layout';

/** The REC bar plus its hazard tape. */
const REC_HEIGHT = 34;
const STRIPE = 4;
const VF_GAP = 8;

const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

// ── the Snitch's surveillance: REC strip and the vignette, from real interruption data ──────────

function RecStrip({ observed, suspicion }: { observed: number; suspicion: number }) {
  const { theme } = useTheme();
  // The REC bar with its hazard tape underneath (crawling while it records; still under Reduce Motion).
  return (
    <View>
      <View
        style={[styles.rec, { backgroundColor: theme.snitchBg }]}
        accessible
        accessibilityLabel={`${copy.observed} ${formatObserved(observed)}. ${copy.suspicion(suspicion)}`}
      >
        <View style={[styles.recDot, { backgroundColor: theme.snitch }]} />
        <Text variant="label" fg={theme.snitch}>
          {copy.rec}
        </Text>
        <Text variant="label" fg={theme.ink2} style={styles.grow} numberOfLines={1}>
          {copy.observed} {formatObserved(observed)}
        </Text>
        <StatNumber value={suspicion} format={(n) => `${n}%`} variant="mono" color="ink2" />
        <View style={[styles.recBar, { backgroundColor: theme.line }]}>
          <View style={[styles.recFill, { width: `${suspicion}%`, backgroundColor: theme.snitch }]} />
        </View>
      </View>
      <HazardStripes height={STRIPE} a={theme.snitch} b={theme.snitchBg} />
    </View>
  );
}

/**
 * The prototype's vignette, without a gradient (one gradient, four places): viewfinder brackets in
 * the corners and a frame whose strength follows suspicion. Hot at 60%+.
 */
function Vignette({ suspicion, top }: { suspicion: number; top: number }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const hot = suspicion >= GUARD.hot;
  const strength = 0.15 + Math.min(1, suspicion / 100) * 0.55;
  const bracket = { borderColor: theme.snitch, opacity: hot ? 0.85 : 0.55 };
  // Inside the safe area (clear of the notch, the island, the home indicator and the rounded
  // corners), below the REC strip, with the frame rounded to sit inside the screen's own corners.
  const box = { top: insets.top + top + VF_GAP, bottom: insets.bottom + VF_GAP, left: insets.left + VF_GAP, right: insets.right + VF_GAP };
  return (
    <View pointerEvents="none" style={[styles.vignette, box]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[StyleSheet.absoluteFill, styles.frame, { borderWidth: hot ? 4 : 2, borderColor: theme.snitch, opacity: suspicion > 0 ? strength : 0 }]} />
      <View style={[styles.vf, styles.tl, bracket]} />
      <View style={[styles.vf, styles.tr, bracket]} />
      <View style={[styles.vf, styles.bl, bracket]} />
      <View style={[styles.vf, styles.br, bracket]} />
    </View>
  );
}

// Where a finger (or pointer) is, -1…1 from the middle of the screen: the Snitch's eye follows it.
// Its own little store, so following a finger re-renders the Snitch and nothing else.
let lookAt: { x: number; y: number } | null = null;
const lookListeners = new Set<() => void>();
const setLook = (v: { x: number; y: number } | null) => {
  lookAt = v;
  lookListeners.forEach((l) => l());
};
const useLook = () =>
  useSyncExternalStore(
    (l) => {
      lookListeners.add(l);
      return () => lookListeners.delete(l);
    },
    () => lookAt,
    () => lookAt,
  );

function SnitchTile({ line, mood, maxLines, truncated }: { line: string; mood: SnitchMood; maxLines: number; truncated: boolean }) {
  const { theme } = useTheme();
  const look = useLook();
  // The line yields, never the ring or the controls: clamped to its box, a tap reads it all.
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.snitchRow}>
      <Pressable
        disabled={!truncated}
        onPress={() => setExpanded((e) => !e)}
        style={[styles.snitchBubble, { backgroundColor: theme.snitchBg, borderColor: theme.snitch }]}
        accessible
        accessibilityLabel={`${copy.snitchSays} ${line}`}
        accessibilityHint={truncated ? bubbleCopy.hint : undefined}
        accessibilityLiveRegion="polite"
      >
        <Text variant="label" fg={theme.snitch}>
          {copy.snitchName}
        </Text>
        <Text variant="mono" fg={theme.ink} style={styles.snitchText} numberOfLines={expanded ? undefined : maxLines}>
          {line}
        </Text>
        {truncated && (
          <Text variant="label" fg={theme.ink3}>
            {expanded ? bubbleCopy.less : bubbleCopy.more}
          </Text>
        )}
      </Pressable>
      {/* The Snitch is its own tile (housing, lens, LED): no second frame around it. Tap to poke it. */}
      <View style={[styles.snitchTile, elevation.raised]}>
        <Squish label={copy.poke} onTap={sessionActions.poke}>
          <Snitch mood={mood} size={64} look={look} />
        </Squish>
      </View>
    </View>
  );
}

/**
 * The session's mascot and its line, from the line engine: the moment just cued (a drift, a receipt,
 * an answer, a poke) for a minute, else the phase (paused, break, trip, hot, watching), a fresh line
 * every five minutes while watching. The Snitch when on; Nimbus, in its own words, when it is off.
 */
function SessionMascot({ sessionId, phase, round, observed, hot, onTrip }: { sessionId: string; phase: string; round: number; observed: number; hot: boolean; onTrip: boolean }) {
  const snitchOn = useSnitchEnabled();
  const cue = useStore(useSessionStore, (st) => st.cue);
  const [spent, setSpent] = useState<number | null>(null);
  useEffect(() => {
    if (!cue) return;
    const id = setTimeout(() => setSpent(cue.at), 60_000);
    return () => clearTimeout(id);
  }, [cue]);
  const cued = cue && spent !== cue.at && !(cue.event === 'poke' && !snitchOn) ? cue : null;
  const event: LineEvent = cued ? cued.event : phase === 'paused' ? 'paused' : phase === 'break' ? 'break' : onTrip ? 'trip' : hot ? 'hot' : 'watch';
  const slot = cued ? `${sessionId}:cue:${cued.at}` : event === 'watch' || event === 'hot' ? `${sessionId}:${Math.floor(observed / 300_000)}` : `${sessionId}:${phase}:${round}`;
  const line = useLine(snitchOn ? 'snitch' : 'nimbus', event, slot);
  const { width, fontScale } = useWindowDimensions();
  if (!line) return null;
  const fit = lineFit(line.text, line.persona, { width, fontScale });
  if (snitchOn && line.persona === 'snitch') {
    const mood: SnitchMood = phase === 'paused' || phase === 'break' ? 'asleep' : hot || cued?.event === 'drift' || cued?.event === 'poke' ? 'angry' : 'watch';
    return <SnitchTile key={line.text} line={line.text} mood={mood} maxLines={fit.maxLines} truncated={fit.truncated} />;
  }
  const mood: NimbusMood =
    phase === 'paused' ? 'sleep' : phase === 'break' || cued?.event === 'receipt' || cued?.event === 'attention_yes' ? 'happy' : hot || cued?.event === 'drift' ? 'sad' : 'focus';
  return (
    <MascotBubble key={line.text} persona="nimbus" mood={mood} tint="mint" maxLines={fit.maxLines} truncated={fit.truncated}>
      {line.text}
    </MascotBubble>
  );
}

/** A labelled secondary action under the main controls (the artboard: "Park a tangent", "Study trip ↗"). */
function SideButton({ label, icon: Icon, onPress, active }: { label: string; icon: typeof BookOpen; onPress: () => void; active?: boolean }) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[styles.side, { backgroundColor: active ? theme.sky : theme.focusCard, borderColor: theme.line2 }]}
    >
      <Icon size={18} color={active ? theme.onSky : theme.ink2} />
      <Text variant="small" fg={active ? theme.onSky : theme.ink2} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Pips({ round, of, done }: { round: number; of: number; done: number }) {
  const { theme } = useTheme();
  return (
    <View style={styles.pipsRow} accessible accessibilityLabel={copy.roundPill(round, of)}>
      {Array.from({ length: of }, (_, i) => (
        <View key={i} style={[styles.pip, { backgroundColor: i < done ? theme.amber : i === done ? theme.ink3 : theme.line2 }]} />
      ))}
      <Text variant="mono" color="ink3" style={styles.pipText}>
        {copy.round(round, of)}
      </Text>
    </View>
  );
}

/** A strip under the ring (sprint, urge hold, study trip), accented in the tint of what it is. */
function Banner({ children, tone }: { children: ReactNode; tone: 'sky' | 'mint' | 'butter' }) {
  const { theme, tint } = useTheme();
  return <View style={[styles.banner, { backgroundColor: theme.focusCard, borderLeftColor: tint(tone).bg }]}>{children}</View>;
}

// ── sheets: the study-trip launchpad and the parking lot ────────────────────────────────────────

function TripSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { theme } = useTheme();
  const sources = useStore(useSessionStore, (s) => s.local.sources);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const go = (source: string, link: string | null) => {
    sessionActions.startTrip(source, link);
    onClose();
    if (link) Linking.openURL(/^https?:\/\//.test(link) ? link : `https://${link}`).catch(() => {});
  };
  return (
    <Sheet visible={open} title={copy.trip.title} onClose={onClose}>
      <Text color="ink2">{copy.trip.body}</Text>
      {sources.length === 0 && (
        <Text variant="small" color="ink3">
          {copy.trip.none}
        </Text>
      )}
      {sources.map((s) => (
        <View key={s.name} style={styles.sourceRow}>
          <Button label={`${s.name} ↗`} variant="secondary" size="md" onPress={() => go(s.name, s.url)} style={styles.grow} />
          <Pressable accessibilityRole="button" accessibilityLabel={copy.trip.remove(s.name)} onPress={() => sessionActions.removeSource(s.name)} hitSlop={8} style={styles.iconBtn}>
            <X size={18} color={theme.ink3} />
          </Pressable>
        </View>
      ))}
      <Button label={copy.trip.elsewhere} variant="secondary" size="md" onPress={() => go(copy.trip.elsewhere, null)} />
      <Text variant="label" color="ink3">
        {copy.trip.addTitle}
      </Text>
      <TextField label={copy.trip.name} value={name} onChangeText={setName} placeholder={copy.trip.namePlaceholder} />
      <TextField label={copy.trip.url} value={url} onChangeText={setUrl} placeholder={copy.trip.urlPlaceholder} autoCapitalize="none" keyboardType="url" />
      <Button
        label={copy.trip.add}
        variant="quiet"
        disabled={!name.trim() || !url.trim()}
        onPress={() => {
          sessionActions.addSource(name, url);
          setName('');
          setUrl('');
        }}
      />
    </Sheet>
  );
}

function ParkSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [body, setBody] = useState('');
  const urge = useStore(useSessionStore, (s) => s.local.urge);
  const park = () => {
    if (!body.trim()) return;
    sessionActions.park(body);
    setBody('');
    onClose();
  };
  return (
    <Sheet visible={open} title={copy.park} onClose={onClose}>
      <TextField label={copy.parkSheet.label} value={body} onChangeText={setBody} placeholder={copy.parkSheet.placeholder} onSubmitEditing={park} returnKeyType="done" autoFocus />
      <Button label={copy.parkSheet.cta} onPress={park} disabled={!body.trim()} />
      {!urge && (
        <Button
          label={copy.urge.hold}
          variant="secondary"
          onPress={() => {
            sessionActions.holdUrge();
            onClose();
          }}
        />
      )}
    </Sheet>
  );
}

function ParkingLot({ uid }: { uid: string | null }) {
  const tangents = useTangents(uid);
  return (
    <View style={styles.section}>
      <Text variant="label" color="ink3">
        {copy.parked}
      </Text>
      {tangents.length === 0 ? (
        <Text variant="small" color="ink3">
          {copy.parkedEmpty}
        </Text>
      ) : (
        tangents.slice(0, 6).map((t) => (
          <Text key={t.id} variant="small" color="ink2">
            · {t.body}
          </Text>
        ))
      )}
    </View>
  );
}

// ── the result ─────────────────────────────────────────────────────────────────────────────────

function Result({ title }: { title: string }) {
  const { theme } = useTheme();
  const result = useStore(useSessionStore, (s) => s.result);
  const { session: s } = useSessionView();
  const drifts = s?.driftCount ?? 0;
  const snitchOn = useSnitchEnabled();
  const clean = result?.clean ?? drifts === 0;
  const said = useLine(snitchOn ? 'snitch' : 'nimbus', clean ? 'block_clean' : 'block_drifted', `result:${s?.id ?? 'none'}`);
  const verdict = !said ? null : said.persona === 'snitch' ? (
    <MascotBubble persona="snitch">{said.text}</MascotBubble>
  ) : (
    <MascotBubble persona="nimbus" mood={clean ? 'happy' : 'idle'} tint="mint">
      {said.text}
    </MascotBubble>
  );
  if (result?.sprint) {
    // A sprint: one round on one task. The block stays open; the task is the user's to tick.
    return (
      <View style={styles.resultCol}>
        <Text variant="label" fg={theme.good}>
          {copy.done.sprintTitle}
        </Text>
        <Text variant="h1" style={styles.center} accessibilityRole="header">
          {result.sprint.task || title}
        </Text>
        <StatNumber value={result.xp} format={(n) => copy.done.xp(n)} variant="h2" fg={theme.good} style={styles.center} />
        <Text color="ink2" style={styles.center}>
          {result.clean ? copy.done.sprintClean : copy.done.drifted(drifts)}
        </Text>
        <Text variant="small" color="ink3" style={styles.center}>
          {copy.done.sprintTick}
        </Text>
        {verdict}
        <Button
          label={copy.done.cta}
          onPress={() => {
            sessionActions.dismissResult();
            router.replace('/');
          }}
        />
      </View>
    );
  }
  return (
    <View style={styles.resultCol}>
      <Text variant="label" fg={theme.good}>
        {copy.done.title}
      </Text>
      <Text variant="h1" style={styles.center} accessibilityRole="header">
        {title}
      </Text>
      {result && (
        <StatNumber value={result.xp + (result.clean ? 25 : 0)} format={(n) => copy.done.xp(n)} variant="h2" fg={theme.good} style={styles.center} />
      )}
      <Text color="ink2" style={styles.center}>
        {result?.clean ?? drifts === 0 ? copy.done.clean : copy.done.drifted(drifts)}
      </Text>
      {result && !result.estimate && result.clean && result.combo > 1 && (
        <Text variant="mono" color="ink2" style={styles.center}>
          {copy.done.combo(result.combo, result.multiplier)}
        </Text>
      )}
      {result?.dayComplete && (
        <Text color="ink2" style={styles.center}>
          {copy.done.day}
        </Text>
      )}
      {result?.estimate && (
        <Text variant="small" color="ink3" style={styles.center}>
          {copy.done.estimate}
        </Text>
      )}
      <Text variant="small" color="ink3" style={styles.center}>
        {copy.done.tick}
      </Text>
      {verdict}
      <Button
        label={copy.done.cta}
        onPress={() => {
          sessionActions.dismissResult();
          router.replace('/');
        }}
      />
    </View>
  );
}

// ── the session ────────────────────────────────────────────────────────────────────────────────

function LiveSession() {
  const { theme } = useTheme();
  const m = useMotion();
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const snitchOn = useSnitchEnabled();
  const { session: s, clock, now } = useSessionView();
  const block = useStore(useSessionStore, (st) => st.block);
  const local = useStore(useSessionStore, (st) => st.local);
  const pulse = useStore(useSessionStore, (st) => st.pulse);
  const result = useStore(useSessionStore, (st) => st.result);
  const { waiting } = useSync();
  const today = useDay(uid, null);
  const [sheet, setSheet] = useState<'trip' | 'park' | null>(null);
  const glowLevel = useSharedValue(glow.rest / glow.peak);
  const { width, height } = useWindowDimensions();
  // The app root's insets, not a SafeAreaView: inside an iOS full-screen modal the native view can
  // miss the notch and home bar on its first presentation, which ran the screen off the phone.
  const insets = useSafeAreaInsets();
  const safe = { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right };

  // A round ending in front of the user: the glow brightens 20% → 32% and settles (the ring pulses).
  useEffect(() => {
    if (!pulse) return;
    glowLevel.set(
      m.animate(glow.rest / glow.peak, ({ withSequence, withTiming }) => withSequence(withTiming(1, { duration: 260 }), withTiming(glow.rest / glow.peak, { duration: 1400 }))),
    );
  }, [pulse, m, glowLevel]);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glowLevel.get() }));

  if (!s || !clock) {
    return null;
  }

  const blocks = today.data?.kind === 'day' ? today.data.blocks : [];
  const tasks: DayTask[] = tasksOf(blocks.filter((b) => b.id === s.blockId));
  const open = tasks.filter((t) => !t.done).sort((a, b) => ['side', 'main', 'boss'].indexOf(b.priority) - ['side', 'main', 'boss'].indexOf(a.priority))[0];
  const title = block?.title ?? '';
  const tunnel = local.tunnel;
  const sprint = !!s.sprintTaskId;
  const onTrip = !!local.trip && local.trip.sessionId === s.id;
  const observed = observedMs(s, now);
  const hot = s.suspicion >= GUARD.hot;
  const watching = snitchOn && !tunnel && (clock.phase === 'running' || clock.phase === 'paused' || clock.phase === 'break');

  if (clock.phase === 'completed' || clock.phase === 'abandoned') {
    return (
      <View style={[styles.fill, safe, { backgroundColor: theme.focusBg }]}>
        <View style={styles.column}>
          <View style={styles.top}>
            <View />
            <Pressable accessibilityRole="button" accessibilityLabel={copy.close} onPress={close} style={[styles.close, { borderColor: theme.line2, backgroundColor: theme.focusCard }]}>
              <X size={20} color={theme.ink} />
            </Pressable>
          </View>
          {clock.phase === 'completed' || result ? <Result title={title} /> : <Text color="ink2">{copy.idle.line}</Text>}
        </View>
      </View>
    );
  }

  const isBreak = clock.phase === 'break';
  const paused = clock.phase === 'paused';
  // The ring's size comes from the screen alone (layout.ts): no text size, no mascot line, nothing
  // that arrives late can shrink it. What doesn't fit scrolls; the mascot's line clamps instead.
  const ring = ringFor({ width, height, insets });
  const glowSize = Math.round(ring * 1.42);
  const ringBox = { width: ring, height: ring };
  const glowBox = { width: glowSize, height: glowSize, left: (ring - glowSize) / 2, top: (ring - glowSize) / 2 };
  const timerSize = { fontSize: Math.round(ring * 0.224), lineHeight: Math.round(ring * 0.246) };

  // The Snitch's eye follows a finger (or a pointer) anywhere on the screen, relative to where it sits.
  const follow = (x: number, y: number) => setLook({ x: (x - width / 2) / (width / 2), y: (y - (height - insets.bottom - 90)) / (height / 2) });
  return (
    <View
      style={[styles.fill, safe, { backgroundColor: theme.focusBg }]}
      onTouchStart={snitchOn ? (e) => follow(e.nativeEvent.pageX, e.nativeEvent.pageY) : undefined}
      onTouchMove={snitchOn ? (e) => follow(e.nativeEvent.pageX, e.nativeEvent.pageY) : undefined}
      onPointerMove={snitchOn ? (e) => follow(e.nativeEvent.pageX, e.nativeEvent.pageY) : undefined}
    >
      {watching && <RecStrip observed={observed} suspicion={s.suspicion} />}
      <ScrollView contentContainerStyle={styles.column} contentInsetAdjustmentBehavior="never" bounces={false} showsVerticalScrollIndicator={false}>
        <View style={styles.top}>
          <Pips round={clock.round} of={clock.rounds} done={clock.roundsDone} />
          <View style={styles.topRight}>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: tunnel }}
              accessibilityLabel={tunnel ? copy.tunnelOff : copy.tunnelOn}
              accessibilityHint={copy.tunnelHint}
              onPress={sessionActions.toggleTunnel}
              style={[styles.tunnel, { borderColor: theme.line2, backgroundColor: tunnel ? theme.sky : theme.focusCard }]}
            >
              <Text variant="label" fg={tunnel ? theme.onSky : theme.ink}>
                {tunnel ? copy.tunnelOff : copy.tunnelOn}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={copy.close} onPress={close} style={[styles.close, { borderColor: theme.line2, backgroundColor: theme.focusCard }]}>
              <X size={20} color={theme.ink} />
            </Pressable>
          </View>
        </View>

        <View style={styles.titles}>
          {sprint && (
            <Text variant="label" fg={theme.amber} style={styles.center}>
              {copy.sprintLabel(s.roundMinutes)}
            </Text>
          )}
          <Text variant="h1" style={styles.center} accessibilityRole="header">
            {title}
          </Text>
          {block?.intent ? (
            <Text variant="small" color="ink2" style={styles.center}>
              <Text variant="small" fg={theme.amber} style={styles.bold}>
                {copy.mission}
              </Text>{' '}
              {block.intent}
            </Text>
          ) : null}
        </View>

        {/* The hero: the ring, on its glow, at a size fixed by the screen, centred in what is left. */}
        <View style={[styles.slot, { minHeight: ring }]}>
          <View style={[styles.ringSlot, ringBox]} testID="hero">
            <Animated.View style={[styles.glow, glowBox, glowStyle]} pointerEvents="none">
              <SessionGlow size={glowSize} intensity={glow.peak} />
            </Animated.View>
            <Ring
              value={1 - clock.progress}
              size={ring}
              stroke={ring >= 220 ? 14 : 11}
              color={isBreak ? theme.good : paused ? theme.ink3 : 'live'}
              track={theme.focusCard}
              knob={theme.ink}
              pulse={pulse}
              label={`${formatClock(clock.remainingMs)} ${isBreak ? copy.breakLabel : paused ? copy.paused : copy.leftInRound}`}
            >
              {/* Drawn to the ring's size, which is fixed: the digits don't scale with the text size
                  (they'd overflow it). VoiceOver reads the time from the ring's label. */}
              <Text style={[styles.timer, timerSize]} fg={theme.ink} allowFontScaling={false} accessibilityElementsHidden importantForAccessibility="no">
                {formatClock(clock.remainingMs)}
              </Text>
              <Text variant="label" color="ink3" maxFontSizeMultiplier={1.3} numberOfLines={1}>
                {isBreak ? copy.breakLabel : paused ? copy.paused : copy.leftInRound}
              </Text>
            </Ring>
          </View>
        </View>

        {waiting && (
          <Text variant="small" color="ink3" style={styles.center}>
            {copy.offlineNote}
          </Text>
        )}
        {local.sprint && now < local.sprint.endsAt && (
          <Banner tone="mint">
            <Text variant="mono">{formatClock(local.sprint.endsAt - now)}</Text>
            <Text variant="small" style={styles.grow}>
              {copy.sprint(local.sprint.step)}
            </Text>
          </Banner>
        )}
        {local.urge && (
          <Banner tone="butter">
            <Text variant="mono">{formatClock(local.urge.endsAt - now)}</Text>
            <View style={styles.grow}>
              <Text variant="small">{copy.urge.holding}</Text>
              <View style={styles.row}>
                <Button label={copy.urge.passed} size="md" block={false} variant="secondary" onPress={sessionActions.urgePassed} />
                <Button label={copy.urge.cancel} size="md" block={false} variant="quiet" onPress={sessionActions.cancelUrge} />
              </View>
            </View>
          </Banner>
        )}
        {onTrip && !tunnel && (
          <Banner tone="sky">
            <Text variant="small" style={styles.grow}>
              {copy.trip.active(local.trip!.source)}
            </Text>
            <Button label={copy.trip.end} size="md" block={false} variant="quiet" onPress={sessionActions.endTrip} />
          </Banner>
        )}

        {isBreak ? (
          <View style={styles.section}>
            <Text style={styles.center}>{copy.breakBody}</Text>
            <Text variant="small" color="ink3" style={styles.center}>
              {copy.breakNext(clock.round)}
            </Text>
            <Button label={copy.skipBreak(clock.round)} variant="live" icon={Play} onPress={sessionActions.resume} />
          </View>
        ) : (
          <>
            <View style={styles.controls}>
              <Button label={paused ? copy.resume : copy.pause} icon={paused ? Play : Pause} variant="live" onPress={paused ? sessionActions.resume : sessionActions.pause} style={styles.pause} />
              {!tunnel && <Button label={copy.distracted} variant="secondary" block={false} onPress={sessionActions.openSnapOut} />}
            </View>
            <View style={styles.controls}>
              <SideButton label={copy.park} icon={CircleParking} onPress={() => setSheet('park')} />
              {!tunnel && <SideButton label={`${copy.studyTrip} ↗`} icon={BookOpen} active={onTrip} onPress={() => setSheet('trip')} />}
            </View>
          </>
        )}

        {/* The next task (the artboard's "boss up"); tunnel vision lists every open one. */}
        {tunnel ? (
          <View style={styles.section}>
            <Text variant="label" color="ink3">
              {copy.tasks}
            </Text>
            {tasks.filter((t) => !t.done).length === 0 ? (
              <Text variant="small" color="ink3">
                {copy.noTasks}
              </Text>
            ) : (
              tasks
                .filter((t) => !t.done)
                .map((t) => (
                  <TaskCard key={t.id} title={t.title} priority={t.isRescue ? 'rescue' : t.priority} minutes={t.estimateMinutes} done={t.done} xp={xpOf(t)} onToggle={() => sessionActions.tickTask(t)} />
                ))
            )}
          </View>
        ) : open ? (
          <TaskCard key={open.id} title={open.title} priority={open.isRescue ? 'rescue' : open.priority} minutes={open.estimateMinutes} done={open.done} xp={xpOf(open)} onToggle={() => sessionActions.tickTask(open)} />
        ) : (
          <Text variant="small" color="ink3" style={styles.center}>
            {tasks.length ? copy.allDone : copy.noTasks}
          </Text>
        )}

        {tunnel && <ParkingLot uid={uid} />}

        {!tunnel && <SessionMascot sessionId={s.id} phase={clock.phase} round={clock.round} observed={observed} hot={hot} onTrip={onTrip} />}

        <View style={styles.footer}>
          {/* A sprint is not the block: it ends with its round (or early), never by finishing the block. */}
          {sprint ? <View /> : <Button label={copy.finish} variant="quiet" size="md" block={false} onPress={sessionActions.finishBlock} />}
          <Button
            label={sprint ? copy.endSprint : copy.stop}
            variant="quiet"
            size="md"
            block={false}
            onPress={() => {
              sessionActions.stop();
              close();
            }}
          />
        </View>
      </ScrollView>
      {watching && <Vignette suspicion={s.suspicion} top={REC_HEIGHT} />}

      <TripSheet open={sheet === 'trip'} onClose={() => setSheet(null)} />
      <ParkSheet open={sheet === 'park'} onClose={() => setSheet(null)} />
    </View>
  );
}

/** The session: full-screen, always dark, no tab bar; it closes with × and keeps running. */
export function SessionScreen() {
  const { live, session: s } = useSessionView();
  const result = useStore(useSessionStore, (st) => st.result);
  const showing = live || !!result || s?.state === 'completed';
  useEffect(() => {
    if (!showing) router.replace('/focus');
  }, [showing]);
  if (!showing) return null;
  return (
    <ThemeOverride dark>
      <StatusBar style="light" />
      <LiveSession />
    </ThemeOverride>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  row: { flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' },
  column: { flexGrow: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: size.gutter, paddingBottom: space.sm, gap: space.md },
  // Basis 0 so the ring inside never props the slot open: the slot is exactly the leftover height,
  // never less than the smallest ring (below that the column scrolls).
  // The ring's box: its size is fixed (layout.ts); any spare height centres it, nothing shrinks it.
  slot: { flexGrow: 1, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  pause: { flex: 1, minHeight: PAUSE_HEIGHT, flexShrink: 0 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rec: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: size.gutter, minHeight: REC_HEIGHT - STRIPE },
  recDot: { width: 8, height: 8, borderRadius: 4 },
  recBar: { width: 40, height: 4, borderRadius: 2, overflow: 'hidden' },
  recFill: { height: 4 },
  vignette: { position: 'absolute' },
  frame: { borderRadius: 28 },
  vf: { position: 'absolute', width: 22, height: 22, borderWidth: 3 },
  tl: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.md, gap: space.sm },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  tunnel: { flexShrink: 1, minHeight: size.hit, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  pipsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  pip: { width: 22, height: 5, borderRadius: 3 },
  pipText: { marginLeft: space.sm },
  // The exit never shrinks, whatever the text size does to the tunnel label beside it.
  close: { width: CLOSE_SIZE, height: CLOSE_SIZE, flexShrink: 0, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ringSlot: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute' },
  timer: { fontFamily: 'IBMPlexMono_600SemiBold', fontSize: 60, lineHeight: 66, letterSpacing: -1.2, fontVariant: ['tabular-nums'] },
  titles: { gap: space.xs },
  center: { textAlign: 'center' },
  bold: { fontWeight: '600' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  side: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: size.hit, borderRadius: radius.panel, borderWidth: 1, paddingHorizontal: space.md },
  section: { gap: space.md },
  taskRow: { gap: space.xs },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.panel, padding: space.md, borderLeftWidth: 4 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  iconBtn: { width: size.hit, height: size.hit, alignItems: 'center', justifyContent: 'center' },
  snitchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.md },
  snitchBubble: { flex: 1, gap: space.xs, borderWidth: 1, borderRadius: 16, borderBottomRightRadius: 4, paddingHorizontal: space.lg, paddingVertical: space.md },
  snitchText: { textTransform: 'uppercase', fontSize: 12, lineHeight: 16 },
  snitchTile: { width: 64, height: 64, borderRadius: 18 },
  resultCol: { flex: 1, justifyContent: 'center', gap: space.lg },
});
