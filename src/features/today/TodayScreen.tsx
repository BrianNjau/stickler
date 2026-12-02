import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { levelFromXp, xpForLevel } from '@shared/types';

import { useAccount } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import {
  canSplit,
  clearRejected,
  currentBlock,
  dayActions,
  keys,
  queryClient,
  tasksOf,
  useDay,
  useSync,
  xpOf,
  type DayBlock,
  type DayTask,
} from '@/lib/day';
import { usePaceView } from '@/lib/pace';
import { addDays } from '@/lib/plans';
import { levelProgress, usePlayer } from '@/lib/progress';
import { sessionActions, useSessionView } from '@/lib/session';
import { nowIn, timeToMinutes } from '@/lib/time';
import { Button, LevelUp, skillColors, space, type Priority } from '@/ui';

import { todayCopy as copy } from './copy';
import { dayPart, localIso, stripDays, weekdayName } from './days';
import { DevBackendStatus } from './DevBackendStatus';
import { CatchUpBanner, SweepSheet } from './Pace';
import { ReviewPrompt } from './ReviewPrompt';
import { TodayMascot } from './TodayMascot';
import { nextMoment } from '@/lib/activity';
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
      // Design preview only (fixture XP, never real data): the curve shared with fn_level.
      level={state === 'populated' ? levelFromXp(xp) : 1}
      levelProgress={state === 'populated' ? levelProgress({ xp, levelFloor: xpForLevel(levelFromXp(xp)), levelNext: xpForLevel(levelFromXp(xp) + 1) }) : 0}
      streak={state === 'populated' ? todayPreview.streak : 0}
      days={stripDays(today, todayPreview.restDays)}
      selected={selected}
      onSelect={setSelected}
      day={day}
      onToggle={toggle}
      // ?roundSeconds=N passes through, so a round can end on camera without a 23-minute wait.
      onStart={() => router.push('/focus')}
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

  const { live } = useSessionView();
  const sync = useSync();
  const [openTask, setOpenTask] = useState<string | null>(null);
  // WP8: the pace banner and the sweep, on today only (computed here from the loaded day).
  const paceUi = usePaceView(uid, mode === 'today' ? todayQ.data : undefined, { live });
  const [sweepLine, setSweepLine] = useState<string | null>(null);
  // WP7: what Nimbus talks about — the last tick, and each visit (a fresh idle line per visit).
  const [tick, setTick] = useState<{ event: 'task_done' | 'boss_done'; at: number } | null>(null);
  const [visit, setVisit] = useState(0);
  // Back on Today: refresh the day (a plan started a moment ago, a tick from another device).
  useFocusEffect(
    useCallback(() => {
      setVisit((v) => v + 1);
      if (!uid) return;
      void queryClient.invalidateQueries({ queryKey: keys.days(uid) });
      void queryClient.invalidateQueries({ queryKey: ['player'] });
    }, [uid]),
  );

  // A rejected write has already rolled back; say so once, briefly.
  useEffect(() => {
    if (!sync.rejected) return;
    const id = setTimeout(clearRejected, 5000);
    return () => clearTimeout(id);
  }, [sync.rejected]);

  const blocks = q.data?.kind === 'day' ? q.data.blocks : [];
  // XP, level and streak are the server's (fn_player). A tick floats its +XP at once; the header
  // moves when the server has counted it. Level-ups arrive as celebrations (CelebrationLayer).
  const player = usePlayer(uid).data;

  const nowMinutes = timeToMinutes((zone && nowIn(zone)) || `${new Date().getHours()}:${new Date().getMinutes()}`);
  const now = mode === 'today' ? currentBlock(blocks, nowMinutes) : null;
  const target = mode === 'today' ? now : mode === 'tomorrow' ? currentBlock(blocks, -1) : null;
  const allTasks = tasksOf(blocks);
  const find = (id: string) => allTasks.find((t) => t.id === id);

  // Start: the pre-flight inspection opens (SessionLayer); launching it starts the clock. Queued
  // like every other write, so a block can be started with no signal at all.
  const start = () => {
    if (live) return router.push('/session');
    if (!now) return;
    sessionActions.requestStart({ id: now.id, title: now.title, intent: null, kind: now.kind, skill: null, start: now.start, end: now.end });
  };

  const nextVm = (b: DayBlock | null): NextVM | null => {
    if (!b) return null;
    const length = timeToMinutes(b.end) - timeToMinutes(b.start);
    const per = (settings?.round_minutes ?? 25) + (settings?.break_minutes ?? 3);
    const rounds = Math.max(1, Math.ceil(length / per));
    const roundMinutes = Math.max(5, Math.floor((length - (rounds - 1) * (settings?.break_minutes ?? 3)) / rounds));
    return { start: b.start, title: b.title, rounds, roundMinutes, live };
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
              : { kind: 'day', next: mode === 'today' ? nextVm(now) : null, tasks: toTasks(blocks), line: mode === 'today' ? sweepLine : null };

  const editable = mode === 'today' || mode === 'tomorrow';
  const notice = sync.rejected
    ? copy.sync.rejected
    : sync.waiting
      ? copy.sync.waiting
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
      xp={player?.xp ?? 0}
      level={player?.level ?? 1}
      levelProgress={player ? levelProgress(player) : 0}
      streak={player?.streak ?? 0}
      days={stripDays(todayIso, settings?.rest_days ?? [0])}
      selected={date}
      onSelect={setSelected}
      day={day}
      notice={notice}
      onToggle={
        mode === 'today'
          ? (id) => {
              const t = find(id);
              if (!t) return;
              if (!t.done) setTick({ event: t.priority === 'boss' ? 'boss_done' : 'task_done', at: nextMoment() });
              dayActions.toggle(t);
            }
          : undefined
      }
      mascot={
        mode === 'today' ? (
          <TodayMascot uid={uid} tick={tick} visit={visit} allDone={allTasks.length > 0 && allTasks.every((t) => t.done)} live={live} override={sweepLine} />
        ) : null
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
      onStart={mode === 'today' && (now || live) ? start : undefined}
      captureBlock={target?.title ?? null}
      onCapture={
        editable
          ? (c: Capture) => {
              if (c.kind === 'tangent') dayActions.park(c.body);
              else if (target && uid) dayActions.add(uid, target, c.title, c.priority);
            }
          : undefined
      }
      banner={
        paceUi?.behind ? (
          <CatchUpBanner ui={paceUi} />
        ) : mode === 'today' && (settings?.rest_days ?? [0]).includes(new Date(`${todayIso}T12:00:00Z`).getUTCDay()) ? (
          <ReviewPrompt />
        ) : null
      }
      takeover={
        <>
          {paceUi && <SweepSheet ui={paceUi} date={todayIso} onDone={setSweepLine} />}
          <TaskSheet
            task={sheetTask ? { id: sheetTask.id, title: sheetTask.title, priority: sheetTask.priority, done: sheetTask.done, canSplit: canSplit(sheetTask, allTasks) } : null}
            onClose={() => setOpenTask(null)}
            onRename={(title) => sheetTask && dayActions.edit(sheetTask, title)}
            onPriority={(p) => sheetTask && dayActions.setPriority(sheetTask, p)}
            onSplit={() => sheetTask && dayActions.split(sheetTask, copy.sheet.splitParts)}
            onDelete={() => sheetTask && dayActions.remove(sheetTask)}
          />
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
