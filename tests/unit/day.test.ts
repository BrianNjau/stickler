import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyOps, canSplit, currentBlock, nextPriority, splitParts, tasksOf, type DayBlock, type DayOp, type DayTask } from '../../src/lib/day/ops.ts';
import { classify, createOutbox, type OutboxStorage } from '../../src/lib/outbox/core.ts';

const task = (id: string, over: Partial<DayTask> = {}): DayTask => ({
  id,
  blockId: 'b1',
  title: id,
  priority: 'side',
  estimateMinutes: 20,
  skill: null,
  isReview: false,
  isRescue: false,
  parentTaskId: null,
  position: 0,
  done: false,
  ...over,
});
const day = (): DayBlock[] => [
  { id: 'b1', title: 'Deep work', kind: 'study', start: '08:00', end: '08:50', position: 0, completed: false, tasks: [task('t1', { priority: 'boss', estimateMinutes: 40 }), task('t2', { position: 1 })] },
  { id: 'br', title: 'Break', kind: 'break', start: '08:50', end: '09:05', position: 1, completed: false, tasks: [] },
  { id: 'b2', title: 'Lock it in', kind: 'review', start: '09:05', end: '09:30', position: 2, completed: false, tasks: [task('t3', { blockId: 'b2' })] },
];

test('the screen is the server day with pending writes on top', () => {
  const ops: DayOp[] = [
    { op: 'complete', taskId: 't2' },
    { op: 'priority', taskId: 't3', priority: 'boss' },
    { op: 'edit', taskId: 't1', title: 'Renamed' },
    { op: 'add', task: { id: 'n1', userId: 'u', blockId: 'b1', title: 'New', priority: 'main', estimateMinutes: 15, position: 2 } },
  ];
  const view = tasksOf(applyOps(day(), ops));
  assert.deepEqual(view.map((t) => [t.id, t.title, t.priority, t.done]), [
    ['t1', 'Renamed', 'boss', false],
    ['t2', 't2', 'side', true],
    ['n1', 'New', 'main', false],
    ['t3', 't3', 'boss', false],
  ]);
});

test('a tick then an untick, both still queued, shows unticked', () => {
  const view = tasksOf(applyOps(day(), [{ op: 'complete', taskId: 't1' }, { op: 'uncomplete', taskId: 't1' }]));
  assert.equal(view[0]!.done, false);
});

test('a rejected write simply leaves the queue, so the screen rolls back', () => {
  const ops: DayOp[] = [{ op: 'complete', taskId: 't1' }];
  assert.equal(tasksOf(applyOps(day(), ops))[0]!.done, true);
  assert.equal(tasksOf(applyOps(day(), []))[0]!.done, false);
});

test('split: three ordered parts, the original becomes the middle one, and it applies once', () => {
  let n = 0;
  const parts = splitParts(task('t1', { title: 'Recall check: VPC design', estimateMinutes: 40 }), ['skim', 'deep pass', 'recall'], () => `p${++n}`);
  assert.deepEqual(parts.map((p) => [p.id, p.title, p.minutes, p.priority]), [
    ['p1', 'VPC design — skim', 10, 'side'],
    ['t1', 'VPC design — deep pass', 20, 'main'],
    ['p2', 'VPC design — recall', 10, 'side'],
  ]);
  const once = applyOps(day(), [{ op: 'split', taskId: 't1', parts }]);
  const twice = applyOps(once, [{ op: 'split', taskId: 't1', parts }]);
  assert.deepEqual(tasksOf(once).map((t) => t.id), ['p1', 't1', 'p2', 't2', 't3']);
  assert.deepEqual(tasksOf(twice).map((t) => t.id), ['p1', 't1', 'p2', 't2', 't3']);
  // Deleting the middle part takes its children with it (the server cascades the same way).
  assert.deepEqual(tasksOf(applyOps(once, [{ op: 'delete', taskId: 't1', wasDone: false }])).map((t) => t.id), ['t2', 't3']);
});

test('only an unfinished task of 25+ minutes that is not already split can be split', () => {
  const all = tasksOf(day());
  assert.equal(canSplit(all[0]!, all), true);
  assert.equal(canSplit(all[1]!, all), false); // 20 minutes
  assert.equal(canSplit({ ...all[0]!, done: true }, all), false);
  assert.equal(canSplit(all[0]!, [...all, task('c', { parentTaskId: 't1' })]), false);
});

test('priority cycles side → main → boss → side', () => {
  assert.deepEqual(['side', 'main', 'boss'].map((p) => nextPriority(p as 'side')), ['main', 'boss', 'side']);
});

test('the current block is the first unfinished work block that has not ended', () => {
  assert.equal(currentBlock(day(), 7 * 60)?.id, 'b1');
  assert.equal(currentBlock(day(), 8 * 60 + 55)?.id, 'b2'); // during the break, the next block
  assert.equal(currentBlock(day(), 20 * 60)?.id, 'b2'); // day over: the last block
});

// ── the outbox ─────────────────────────────────────────────────────────────────────────────────

const memory = (): OutboxStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v) };
};
const offline = () => Object.assign(new Error('TypeError: Failed to fetch'));

test('network errors retry, server rejections do not', () => {
  assert.equal(classify(new TypeError('Network request failed')), 'transient');
  assert.equal(classify({ message: 'TypeError: fetch failed' }), 'transient');
  assert.equal(classify({ message: 'task not found' }), 'permanent');
});

test('offline: writes stay queued in order, survive a restart, and replay in order once', async () => {
  const storage = memory();
  const seen: string[] = [];
  let online = false;
  const timers: (() => void)[] = [];
  const make = () =>
    createOutbox<DayOp>({
      storage,
      execute: async (p) => {
        if (!online) throw offline();
        seen.push(p.op === 'complete' ? `complete:${p.taskId}` : p.op);
      },
      schedule: (fn) => timers.push(fn),
      cancel: () => {},
    });

  const box = make();
  box.use('stickler.outbox.u1');
  box.enqueue('rpc', { op: 'complete', taskId: 't1' });
  box.enqueue('update', { op: 'priority', taskId: 't2', priority: 'boss' });
  await box.flush();
  assert.equal(box.items().length, 2, 'nothing is lost while offline');
  assert.equal(timers.length > 0, true, 'a retry is scheduled');

  // The app is killed and reopened: the queue is still there.
  const reopened = make();
  reopened.use('stickler.outbox.u1');
  assert.deepEqual(reopened.payloads().map((p) => p.op), ['complete', 'priority']);

  online = true;
  await reopened.flush();
  await reopened.flush();
  assert.deepEqual(seen, ['complete:t1', 'priority']);
  assert.equal(reopened.items().length, 0);
});

test('a rejected write is dropped and reported, and the rest still go', async () => {
  const rejected: string[] = [];
  const landed: string[] = [];
  const box = createOutbox<DayOp>({
    storage: memory(),
    execute: async (p) => {
      if (p.op === 'edit') throw new Error('permission denied');
    },
    onSynced: (p) => landed.push(p.op),
    onRejected: (p) => rejected.push(p.op),
  });
  box.use('k');
  box.enqueue('update', { op: 'edit', taskId: 'x', title: 'y' });
  box.enqueue('rpc', { op: 'complete', taskId: 't1' });
  await box.flush();
  await box.flush();
  assert.deepEqual(rejected, ['edit']);
  assert.deepEqual(landed, ['complete']);
  assert.equal(box.items().length, 0);
});

test('each user has their own queue', () => {
  const storage = memory();
  const box = createOutbox<DayOp>({ storage, execute: async () => { throw offline(); }, schedule: () => 0, cancel: () => {} });
  box.use('a');
  box.enqueue('rpc', { op: 'complete', taskId: 't1' });
  box.use('b');
  assert.equal(box.items().length, 0);
  box.use('a');
  assert.equal(box.items().length, 1);
});
