// WP9: the day that includes your life, on Today. Commitments and the journeys between them, the
// verdict on whether the work still fits, and the assistant moment: adding something shows what it
// costs and offers the way out, one tap each. Nimbus speaks for all of it (the line engine); the
// Snitch has no say over a commitment.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  addCommitment,
  parseTime,
  recheckDay,
  removeCommitment,
  setRouteMinutes,
  usePlaces,
  verdictEvent,
  learnedLine,
  type DayCheck,
  type Feasibility,
  type LowTask,
} from '@/lib/commitments';
import { nextMoment } from '@/lib/activity';
import { dayActions, type DayBlock, type DayLeg, type DayTask } from '@/lib/day';
import { useLine } from '@/lib/lines';
import { formatDuration } from '@/lib/time';
import { Button, Card, MascotBubble, radius, Sheet, size, space, Stepper, Text, TextField, useTheme } from '@/ui';

import { todayCopy } from './copy';

const copy = todayCopy.life;
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// ── what Nimbus says (all of it from the line engine) ─────────────────────────────────────────

function NimbusSays({ event, slot, vars, mood = 'idle' }: { event: Parameters<typeof useLine>[1]; slot: string; vars?: Parameters<typeof useLine>[3]; mood?: 'idle' | 'happy' | 'focus' | 'sad' }) {
  // Always Nimbus: a commitment is outside the Snitch's jurisdiction.
  const line = useLine('nimbus', event, slot, vars);
  if (!line) return null;
  return (
    <MascotBubble key={line.text} persona="nimbus" mood={mood} tint="mint" avatar={false}>
      {line.text}
    </MascotBubble>
  );
}

// ── the verdict ───────────────────────────────────────────────────────────────────────────────

function Verdict({ uid, date, check }: { uid: string; date: string; check: DayCheck }) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState<'cut' | 'check' | null>(null);
  const f = check.feasibility;
  const tone = f.verdict === 'fits' ? theme.good : f.verdict === 'tight' ? theme.amber : theme.warn;
  const learned = learnedLine(f.learned);
  const slot = `${date}:${f.verdict}:${f.required}:${f.available}`;
  const cutAll = async () => {
    setBusy('cut');
    dayActions.defer(check.cuts.map((c) => c.taskId));
    await recheckDay(uid, date).catch(() => {});
    setBusy(null);
  };
  return (
    <Card accessibilityLabel={copy.verdict.label(copy.verdict[f.verdict], copy.impact.numbers(f.required, f.available))}>
      <View style={styles.verdictHead}>
        <View style={[styles.dot, { backgroundColor: tone }]} />
        <Text variant="label" fg={tone}>
          {copy.verdict[f.verdict]}
        </Text>
        <Text variant="mono" color="ink3" style={styles.grow}>
          {copy.impact.numbers(f.required, f.available)}
        </Text>
      </View>
      <NimbusSays event={verdictEvent(f.verdict)} slot={slot} vars={{ minutes: f.verdict === 'fits' ? f.spare : f.overflow }} mood={f.verdict === 'not_possible' ? 'focus' : 'happy'} />
      {f.verdict === 'not_possible' && check.cuts.length > 0 && (
        <View style={styles.cuts}>
          {check.cuts.map((c) => (
            <Text key={c.taskId} variant="small" color="ink2">
              · {c.title} <Text variant="mono" color="ink3">{c.minutes} min</Text>
            </Text>
          ))}
          <Button label={copy.verdict.cutAll(check.cuts.length)} loading={busy === 'cut'} onPress={() => void cutAll()} />
        </View>
      )}
      <NimbusSays event={learned.event} slot={`${date}:learned:${f.learned.timed}`} vars={learned.vars} />
      <Button
        label={copy.verdict.recheck}
        variant="quiet"
        size="md"
        block={false}
        loading={busy === 'check'}
        onPress={async () => {
          setBusy('check');
          await recheckDay(uid, date).catch(() => {});
          setBusy(null);
        }}
      />
    </Card>
  );
}

// ── the day's fixed points: commitments and the journeys between them ─────────────────────────

function sourceLine(l: DayLeg): string {
  if (l.source === 'traffic') return copy.source.traffic(l.depart);
  if (l.source === 'static') return copy.source.static(l.staticMinutes ?? l.minutes, l.bufferMinutes ?? 0);
  return copy.source[l.source];
}

export function LifeSection({
  uid,
  date,
  blocks,
  legs,
  realEnd,
  workdayEnd,
  check,
  editable,
}: {
  uid: string;
  date: string;
  blocks: DayBlock[];
  legs: DayLeg[];
  realEnd: number | null;
  workdayEnd: number;
  check: DayCheck | undefined;
  editable: boolean;
}) {
  const { theme } = useTheme();
  const [adding, setAdding] = useState(false);
  const [route, setRoute] = useState<DayLeg | null>(null);
  const [removing, setRemoving] = useState<DayBlock | null>(null);
  const items = [
    ...blocks.filter((b) => b.kind === 'commitment').map((b) => ({ at: b.start, kind: 'c' as const, b })),
    ...legs.map((l) => ({ at: l.depart, kind: 't' as const, l })),
  ].sort((x, y) => x.at.localeCompare(y.at));

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text variant="h2" accessibilityRole="header" style={styles.grow}>
          {copy.title}
        </Text>
        {editable && <Button label={copy.add} variant="secondary" size="md" block={false} onPress={() => setAdding(true)} />}
      </View>
      {items.length === 0 ? (
        <Text variant="small" color="ink2">
          {copy.empty}
        </Text>
      ) : (
        items.map((it) =>
          it.kind === 'c' ? (
            <Pressable
              key={it.b.id}
              disabled={!editable}
              onPress={() => setRemoving(it.b)}
              accessibilityRole={editable ? 'button' : undefined}
              accessibilityLabel={`${it.b.start}${it.b.end !== it.b.start ? `–${it.b.end}` : ''} ${it.b.title}${it.b.placeLabel ? `, ${it.b.placeLabel}` : ''}`}
              accessibilityHint={editable ? copy.remove : undefined}
              style={[styles.row, { borderColor: theme.line2, backgroundColor: theme.surface }]}
            >
              <Text variant="mono" color="ink2" style={styles.time}>
                {it.b.end !== it.b.start ? `${it.b.start}–${it.b.end}` : copy.momentAt(it.b.start)}
              </Text>
              <View style={styles.grow}>
                <Text>{it.b.title}</Text>
                {it.b.placeLabel && (
                  <Text variant="small" color="ink3">
                    {it.b.placeLabel}
                  </Text>
                )}
              </View>
            </Pressable>
          ) : (
            <Pressable
              key={it.l.id}
              disabled={!editable || !it.l.fromId || !it.l.toId}
              onPress={() => setRoute(it.l)}
              accessibilityRole={editable && it.l.fromId && it.l.toId ? 'button' : undefined}
              accessibilityLabel={copy.travelLabel(it.l.toLabel ?? '', it.l.minutes, it.l.fromLabel ?? '', it.l.depart)}
              style={[styles.row, styles.travel, { borderColor: theme.line }]}
            >
              <Text variant="mono" color="ink3" style={styles.time}>
                {it.l.depart}–{it.l.arrive}
              </Text>
              <View style={styles.grow}>
                <Text color="ink2">{copy.travel(it.l.toLabel ?? '', it.l.minutes)}</Text>
                <Text variant="small" color="ink3">
                  {sourceLine(it.l)}
                </Text>
              </View>
            </Pressable>
          ),
        )
      )}
      {realEnd != null && realEnd < workdayEnd && (
        <Text variant="small" color="ink2">
          {copy.realEnd(hhmm(realEnd))}
        </Text>
      )}
      {check && <Verdict uid={uid} date={date} check={check} />}
      {editable && <CommitmentSheet uid={uid} date={date} open={adding} onClose={() => setAdding(false)} blocks={blocks} />}
      <RouteSheet uid={uid} date={date} leg={route} onClose={() => setRoute(null)} />
      <RemoveSheet uid={uid} date={date} block={removing} onClose={() => setRemoving(null)} />
    </View>
  );
}

// ── adding a commitment ───────────────────────────────────────────────────────────────────────

function CommitmentSheet({ uid, date, open, onClose, blocks }: { uid: string; date: string; open: boolean; onClose: () => void; blocks: DayBlock[] }) {
  const { theme } = useTheme();
  const places = usePlaces(open ? uid : null).data ?? [];
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [place, setPlace] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cost, setCost] = useState<Cost | null>(null);
  const s = parseTime(start);
  const e = end.trim() ? parseTime(end) : null;
  const badEnd = !!e && !!s && e < s;
  const valid = !!title.trim() && !!s && (!end.trim() || (!!e && !badEnd));

  const reset = () => {
    setTitle('');
    setStart('');
    setEnd('');
    setPlace(null);
    setError(null);
  };
  const save = async () => {
    if (!valid || !s) return;
    setBusy(true);
    setError(null);
    const r = await addCommitment(uid, { date, title, start: s, end: e, placeId: place });
    setBusy(false);
    if (!r.ok) {
      setError(r.reason === 'offline' ? copy.offline : copy.failed);
      return;
    }
    reset();
    onClose();
    setCost({ kind: 'commitment', end: r.value.studyEndAfter, lost: r.value.minutesLost, feasibility: r.value.feasibility, lowest: r.value.lowest, slot: r.value.blockId ?? String(nextMoment()) });
  };

  return (
    <>
      <Sheet visible={open} title={copy.sheetTitle} onClose={onClose}>
        <TextField label={copy.whatLabel} value={title} onChangeText={setTitle} placeholder={copy.whatPlaceholder} maxLength={80} autoFocus />
        <View style={styles.times}>
          <View style={styles.grow}>
            <TextField
              label={copy.startLabel}
              value={start}
              onChangeText={setStart}
              placeholder="19:00"
              keyboardType="numbers-and-punctuation"
              hint={start.trim() && !s ? copy.badTime : copy.startHint}
            />
          </View>
          <View style={styles.grow}>
            <TextField
              label={copy.endLabel}
              value={end}
              onChangeText={setEnd}
              placeholder="19:45"
              keyboardType="numbers-and-punctuation"
              hint={end.trim() && !e ? copy.badTime : badEnd ? copy.badEnd : copy.endHint}
            />
          </View>
        </View>
        <Text variant="label" color="ink3">
          {copy.whereLabel}
        </Text>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={copy.whereLabel}>
          {[{ id: null as string | null, label: copy.nowhere }, ...places.map((p) => ({ id: p.id as string | null, label: p.label }))].map((p) => {
            const on = p.id === place;
            return (
              <Pressable
                key={p.id ?? 'none'}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setPlace(p.id)}
                style={[styles.chip, on ? { backgroundColor: theme.ink, borderColor: theme.ink } : { backgroundColor: theme.surface, borderColor: theme.line2 }]}
              >
                <Text variant="small" color={on ? 'inkOn' : 'ink'}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {places.length === 0 && (
          <Text variant="small" color="ink3">
            {copy.placesHint}
          </Text>
        )}
        {error && (
          <Text variant="small" color="ink2" accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
        <Button label={copy.save} loading={busy} disabled={!valid} onPress={() => void save()} />
      </Sheet>
      <CostSheet uid={uid} date={date} cost={cost} blocks={blocks} onClose={() => setCost(null)} />
    </>
  );
}

// ── what it cost, and the way out ─────────────────────────────────────────────────────────────

export type Cost =
  | { kind: 'commitment'; end: string | null; lost: number; feasibility: Feasibility; lowest: LowTask | null; slot: string }
  | { kind: 'task'; minutes: number; feasibility: Feasibility; lowest: LowTask | null; slot: string };

/**
 * The assistant moment. A commitment: when study now ends and how many minutes went. A task: whether
 * the day still holds it. Then, one tap each: drop the lowest-priority task, or move it to tomorrow.
 */
export function CostSheet({ uid, date, cost, blocks, onClose }: { uid: string; date: string; cost: Cost | null; blocks: DayBlock[]; onClose: () => void }) {
  const f = cost?.feasibility;
  const lowest = cost?.lowest ?? null;
  const task: DayTask | undefined = lowest ? blocks.flatMap((b) => b.tasks).find((t) => t.id === lowest.taskId) : undefined;
  // A task that still fits says so and offers nothing; a commitment always offers the two moves.
  const offer = !!cost && (cost.kind === 'commitment' || cost.feasibility.verdict !== 'fits');
  const done = (act: () => void) => {
    act();
    onClose();
    void recheckDay(uid, date).catch(() => {});
  };
  return (
    <Sheet visible={!!cost} title={cost?.kind === 'task' ? copy.impact.taskTitle : copy.impact.title} onClose={onClose}>
      {cost?.kind === 'commitment' && cost.end && <NimbusSays event="commitment_cost" slot={`cost:${cost.slot}`} vars={{ time: cost.end, minutes: cost.lost }} mood="focus" />}
      {cost?.kind === 'commitment' && <NimbusSays event="commitment_added" slot={`added:${cost.slot}`} mood="happy" />}
      {f && <NimbusSays event={verdictEvent(f.verdict)} slot={`verdict:${cost?.slot}`} vars={{ minutes: f.verdict === 'fits' ? f.spare : f.overflow }} />}
      {f && (
        <Text variant="mono" color="ink3">
          {copy.impact.numbers(f.required, f.available)}
        </Text>
      )}
      {offer && lowest && task ? (
        <>
          <Button label={copy.impact.drop(lowest.title)} variant="secondary" onPress={() => done(() => dayActions.remove(task))} />
          <Button label={copy.impact.move(lowest.title)} variant="secondary" onPress={() => done(() => dayActions.defer([lowest.taskId]))} />
        </>
      ) : offer ? (
        <Text variant="small" color="ink2">
          {copy.impact.none}
        </Text>
      ) : null}
      <Button label={copy.impact.keep} variant="quiet" onPress={onClose} />
    </Sheet>
  );
}

// ── the user's own time for a route ───────────────────────────────────────────────────────────

function RouteSheet({ uid, date, leg, onClose }: { uid: string; date: string; leg: DayLeg | null; onClose: () => void }) {
  const [minutes, setMinutes] = useState(leg?.minutes ?? 30);
  const [forId, setForId] = useState<string | null>(leg?.id ?? null);
  const [busy, setBusy] = useState(false);
  if (leg && leg.id !== forId) {
    setForId(leg.id);
    setMinutes(Math.max(5, leg.minutes));
  }
  const save = async () => {
    if (!leg?.fromId || !leg.toId) return;
    setBusy(true);
    await setRouteMinutes(uid, date, leg.fromId, leg.toId, minutes);
    setBusy(false);
    onClose();
  };
  return (
    <Sheet visible={!!leg} title={leg ? copy.route.title(leg.fromLabel ?? '', leg.toLabel ?? '') : ''} onClose={onClose}>
      <Text color="ink2">{copy.route.body}</Text>
      <Stepper label={copy.route.label} value={minutes} min={5} max={240} step={5} format={formatDuration} onChange={setMinutes} />
      <Button label={copy.route.save} loading={busy} onPress={() => void save()} />
    </Sheet>
  );
}

function RemoveSheet({ uid, date, block, onClose }: { uid: string; date: string; block: DayBlock | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet visible={!!block} title={block?.title ?? ''} onClose={onClose}>
      <Button
        label={copy.remove}
        variant="destructive"
        loading={busy}
        accessibilityLabel={block ? copy.removeLabel(block.title) : undefined}
        onPress={async () => {
          if (!block) return;
          setBusy(true);
          await removeCommitment(uid, date, block.id);
          setBusy(false);
          onClose();
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: size.hit, padding: space.md, borderRadius: radius.panel, borderWidth: 1 },
  travel: { borderStyle: 'dashed' },
  time: { minWidth: 92 },
  times: { flexDirection: 'row', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: size.hit, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1 },
  verdictHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  cuts: { gap: space.sm },
});
