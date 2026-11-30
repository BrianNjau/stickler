import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { levelFromXp } from '@shared/types';

import { useAccount } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import {
  canSplit,
  clearRejected,
  currentBlock,
  dayActions,
  keys,
  pendingXp,
  queryClient,
  startSession,
  tasksOf,
  useDay,
  useLiveSession,
  useStats,
  useSync,
  xpOf,
  type DayBlock,
  type DayTask,
} from '@/lib/day';
import { track } from '@/lib/events';
import { addDays } from '@/lib/plans';
import { nowIn, timeToMinutes } from '@/lib/time';
import { Button, LevelUp, skillColors, space, type Priority } from '@/ui';

import { todayCopy as copy } from './copy';
import { dayPart, localIso, stripDays, weekdayName } from './days';
import { DevBackendStatus } from './DevBackendStatus';
import { parseTodayState, todayPreview, xpFor, type PreviewTask, type TodayState } from './preview';
import { TaskSheet, type Capture } from './sheets';
import { TodayView, type DayVM, type NextVM, type TodayTaskVM } from './TodayView';

const greetingFor = (name: string | null) => copy.greetingNamed(copy.greeting[dayPart(new Date().getHours())], name);

/** Development-only: the design states (?state= on web), or back to live data. */
function DevTools({ current }: { current: TodayState | 'live' }) {
  if (!__DEV__) return null;
  return (
    <View style={styles.dev}>
      <View style={styles.devRow}>
        {(['live', 'empty', 'loading', 'populated'] as const).map((s) => (
          <Button
            key={s}
            label={s}
            size="md"
            block={false}
            variant={s === current ? 'primary' : 'secondary'}
            onPress={() => router.setParams({ state: s === 'live' ? undefined : s })}
          />
        ))}
      </View>
      <DevBackendStatus />
    </View>
  );
}

// ── Preview: the artboard, fully interactive on local state. Nothing is written anywhere. ────
function PreviewToday({ state, roundSeconds }: { state: TodayState; roundSeconds?: string }) {
  const today = localIso();
  const [selected, setSelected] = useState(today);
  const [tasks, setTasks] = useState<PreviewTask[]>(todayPreview.tasks);
  const [xp, setXp] = useState(todayPreview.xp);
  const [levelUp, setLevelUp] = useState<{ from: number; to: number } | null>(null);

  const toggle = (id: string) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    const gain = t.done ? -xpFor(t.priority) : xpFor(t.priority);
    const before = levelFromXp(xp);
    const after = levelFromXp(xp + gain);
    setTasks((ts) => ts.map((x) => (x.id === id ? { ...x, done: !x.done } : x)));
    setXp(xp + gain);
    // Let the tick, the float and the burst land before the takeover.
    if (after > before) setTimeout(() => setLevelUp({ from: before, to: after }), 900);
  };

  const backToToday = { label: copy.future('').action, onPress: () => setSelected(today) };
  const done = tasks.filter((t) => t.done).length;
  const day: DayVM =
    state === 'loading'
      ? { kind: 'loading' }
      : state === 'empty'
        ? { kind: 'empty', line: copy.noPlan.line, action: { label: copy.noPlan.action, onPress: () => router.push('/intake') } }
        : selected < today
          ? { kind: 'empty', line: copy.past(weekdayName(selected)).line, action: backToToday }
          : selected > today
            ? { kind: 'empty', line: copy.future(weekdayName(selected)).line, action: backToToday }
            : {
                kind: 'day',
                next: todayPreview.next,
                line: todayPreview.lines[done] ?? null,
                tasks: tasks.map((t) => ({
                  id: t.id,
                  title: t.title,
                  priority: t.priority,
                  minutes: t.minutes,
                  done: t.done,
                  xp: xpFor(t.priority),
                  color: skillColors[t.skill % skillColors.length]?.solid,
                })),
              };

  return (
    <TodayView
      greeting={greetingFor(state === 'populated' ? todayPreview.name : null)}
      title={state === 'populated' ? todayPreview.title : null}
      xp={state === 'populated' ? xp : 0}
      streak={state === 'populated' ? todayPreview.streak : 0}
      days={stripDays(today, todayPreview.restDays)}
      selected={selected}
      onSelect={setSelected}
      day={day}
      onToggle={toggle}
      // ?roundSeconds=N passes through, so a round can end on camera without a 23-minute wait.
      onStart={() => router.push({ pathname: '/session', params: roundSeconds ? { preview: '1', roundSeconds } : { preview: '1' } })}
      captureBlock={todayPreview.next.title}
      onCapture={(c) => {
        if (c.kind === 'task') setTasks((ts) => [...ts, { id: `n${ts.length + 1}`, title: c.title, minutes: 15, priority: c.priority, done: false, skill: 2 }]);
      }}
      takeover={levelUp && <LevelUp from={levelUp.from} to={levelUp.to} title={copy.levelUp} line={todayPreview.levelUpLine} onClose={() => setLevelUp(null)} />}
      footer={<DevTools current={state} />}
    />
  );
}

// ── Live ───────────────────────────────────────────────────────────────────────────────────────

const shown = (t: DayTask): Priority => (t.isRescue ? 'rescue' : t.priority);

/** Skill colours by the order skills first appear in the day, so a skill keeps its colour all day. */
function toTasks(blocks: DayBlock[]): TodayTaskVM[] {
  const skills: string[] = [];
  return tasksOf(blocks).map((t) => {
    const key = t.skill ?? t.blockId;
    if (!skills.includes(key)) skills.push(key);
    return {
      id: t.id,
      title: t.title,
      priority: shown(t),
      minutes: t.estimateMinutes,
      done: t.done,
      xp: xpOf(t),
      color: skillColors[skills.indexOf(key) % skillColors.length]?.solid,
    };
  });
}

type DayMode = 'past' | 'today' | 'tomorrow' | 'later';

function LiveToday() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const { account } = useAccount();
  const settings = account?.settings;
  const zone = account?.profile.timezone ?? null;

  // Today's date comes from the server (fn_local_date), so the strip agrees with the user's zone.
  const todayQ = useDay(uid, null);
  const todayIso = todayQ.data?.kind === 'day' ? todayQ.data.localDate : localIso();
  const [selected, setSelected] = useState<string | null>(null);
  const date = selected ?? todayIso;
  const mode: DayMode = date < todayIso ? 'past' : date === todayIso ? 'today' : date === addDays(todayIso, 1) ? 'tomorrow' : 'later';
  const otherQ = useDay(mode === 'today' || mode === 'later' ? null : uid, date, { generate: mode === 'tomorrow' });
  const q = mode === 'today' ? todayQ : otherQ;

  const stats = useStats(uid);
  const live = useLiveSession(uid);
  const sync = useSync();
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [levelUp, setLevelUp] = useState<{ from: number; to: number } | null>(null);

  // Back on Today: refresh the day (a plan started a moment ago, a tick from another device).
  useFocusEffect(
    useCallback(() => {
      if (!uid) return;
      void queryClient.invalidateQueries({ queryKey: keys.days(uid) });
      void queryClient.invalidateQueries({ queryKey: keys.stats(uid) });
      void queryClient.invalidateQueries({ queryKey: keys.live(uid) });
    }, [uid]),
  );

  // A rejected write has already rolled back; say so once, briefly.
  useEffect(() => {
    if (!sync.rejected) return;
    const id = setTimeout(clearRejected, 5000);
    return () => clearTimeout(id);
  }, [sync.rejected]);

  const blocks = q.data?.kind === 'day' ? q.data.blocks : [];
  const serverToday = todayQ.data?.kind === 'day' ? todayQ.data.blocks : [];
  // The header moves the moment a box is ticked, offline included; the server total takes over on sync.
  const xp = (stats.data?.xp ?? 0) + pendingXp(serverToday, sync.pending);

  // Level-up: crossing a level boundary while the screen is up gets the takeover.
  const level = levelFromXp(xp);
  const lastLevel = useRef<number | null>(null);
  useEffect(() => {
    if (!stats.data) return;
    const prev = lastLevel.current;
    lastLevel.current = level;
    if (prev == null || level <= prev) return;
    const id = setTimeout(() => setLevelUp({ from: prev, to: level }), 900);
    return () => clearTimeout(id);
  }, [level, stats.data]);

  const nowMinutes = timeToMinutes((zone && nowIn(zone)) || `${new Date().getHours()}:${new Date().getMinutes()}`);
  const now = mode === 'today' ? currentBlock(blocks, nowMinutes) : null;
  const target = mode === 'today' ? now : mode === 'tomorrow' ? currentBlock(blocks, -1) : null;
  const allTasks = tasksOf(blocks);
  const find = (id: string) => allTasks.find((t) => t.id === id);

  const start = async () => {
    if (live.data) return router.push({ pathname: '/session', params: { id: live.data.id } });
    if (!now || starting) return;
    setStarting(true);
    setStartFailed(false);
    try {
      const id = await startSession(now.id);
      track('block_started', { block_id: now.id });
      void queryClient.invalidateQueries({ queryKey: keys.live(uid!) });
      router.push({ pathname: '/session', params: { id } });
    } catch {
      setStartFailed(true);
    } finally {
      setStarting(false);
    }
  };

  const nextVm = (b: DayBlock | null): NextVM | null => {
    if (!b) return null;
    const length = timeToMinutes(b.end) - timeToMinutes(b.start);
    const per = (settings?.round_minutes ?? 25) + (settings?.break_minutes ?? 3);
    const rounds = Math.max(1, Math.ceil(length / per));
    const roundMinutes = Math.max(5, Math.floor((length - (rounds - 1) * (settings?.break_minutes ?? 3)) / rounds));
    return { start: b.start, title: b.title, rounds, roundMinutes, live: !!live.data, busy: starting };
  };

  const backToToday = { label: copy.future('').action, onPress: () => setSelected(todayIso) };
  const day: DayVM =
    q.failed
      ? { kind: 'error', retry: () => void q.refetch() }
      : mode === 'later'
        ? { kind: 'empty', line: copy.future(weekdayName(date)).line, action: backToToday }
        : !q.data
          ? { kind: 'loading' }
          : q.data.kind === 'noPlan'
            ? { kind: 'empty', line: copy.noPlan.line, action: { label: copy.noPlan.action, onPress: () => router.push('/intake') } }
            : q.data.kind === 'none' || (mode === 'past' && blocks.length === 0)
              ? { kind: 'empty', line: (mode === 'past' ? copy.past : copy.future)(weekdayName(date)).line, action: backToToday }
              : { kind: 'day', next: mode === 'today' ? nextVm(now) : null, tasks: toTasks(blocks), line: null };

  const editable = mode === 'today' || mode === 'tomorrow';
  const notice = sync.rejected
    ? copy.sync.rejected
    : sync.waiting
      ? copy.sync.waiting
      : startFailed
        ? copy.startFailed
        : mode === 'past' && day.kind === 'day'
          ? copy.readOnlyPast
          : mode === 'tomorrow' && day.kind === 'day'
            ? copy.tomorrowNote
            : null;

  const sheetTask = openTask ? find(openTask) : undefined;

  return (
    <TodayView
      greeting={greetingFor(account?.profile.display_name ?? null)}
      title={null}
      xp={xp}
      streak={stats.data?.streak ?? 0}
      days={stripDays(todayIso, settings?.rest_days ?? [0])}
      selected={date}
      onSelect={setSelected}
      day={day}
      notice={notice}
      onToggle={
        mode === 'today'
          ? (id) => {
              const t = find(id);
              if (t) dayActions.toggle(t);
            }
          : undefined
      }
      onOpenTask={editable ? setOpenTask : undefined}
      onDeleteTask={
        editable
          ? (id) => {
              const t = find(id);
              if (t) dayActions.remove(t);
            }
          : undefined
      }
      onStart={mode === 'today' && (now || live.data) ? start : undefined}
      captureBlock={target?.title ?? null}
      onCapture={
        editable
          ? (c: Capture) => {
              if (c.kind === 'tangent') dayActions.park(c.body);
              else if (target && uid) dayActions.add(uid, target, c.title, c.priority);
            }
          : undefined
      }
      takeover={
        <>
          <TaskSheet
            task={sheetTask ? { id: sheetTask.id, title: sheetTask.title, priority: sheetTask.priority, done: sheetTask.done, canSplit: canSplit(sheetTask, allTasks) } : null}
            onClose={() => setOpenTask(null)}
            onRename={(title) => sheetTask && dayActions.edit(sheetTask, title)}
            onPriority={(p) => sheetTask && dayActions.setPriority(sheetTask, p)}
            onSplit={() => sheetTask && dayActions.split(sheetTask, copy.sheet.splitParts)}
            onDelete={() => sheetTask && dayActions.remove(sheetTask)}
          />
          {levelUp && <LevelUp from={levelUp.from} to={levelUp.to} title={copy.levelUp} line={copy.levelUpLine(levelUp.to)} onClose={() => setLevelUp(null)} />}
        </>
      }
      footer={<DevTools current="live" />}
    />
  );
}


export function TodayScreen() {
  const { state, roundSeconds } = useLocalSearchParams<{ state?: string; roundSeconds?: string }>();
  return state ? <PreviewToday state={parseTodayState(state)} roundSeconds={roundSeconds} /> : <LiveToday />;
}

const styles = StyleSheet.create({
  dev: { gap: space.md, marginTop: space.xl },
  devRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
