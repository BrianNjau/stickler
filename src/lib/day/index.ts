// WP3a: the live day — loading, the outbox-backed writes, and the pure ops both share.
export { fetchDay, fetchToday, type DayData, type Tangent } from './load';
export {
  canSplit,
  currentBlock,
  isFocusBlock,
  nextPriority,
  tasksOf,
  type DayBlock,
  type DayLeg,
  type LegSource,
  type DayOp,
  type DayTask,
  type TaskPriority,
} from './ops';
export {
  clearRejected,
  dayActions,
  keys,
  queryClient,
  useDay,
  useOutboxUser,
  useTangents,
  useSync,
  xpOf,
  newId,
  outbox,
  type QueuedOp,
  type SyncState,
} from './sync';
