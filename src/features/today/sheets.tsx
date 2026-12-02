import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { TaskPriority } from '@/lib/day';
import { Button, Segmented, Sheet, space, Text, TextField } from '@/ui';
import { Trash } from '@/ui/icons';

import { todayCopy as copy } from './copy';

const PRIORITIES = (['side', 'main', 'boss'] as const).map((p) => ({ value: p, label: copy.priorities[p] }));

export interface SheetTask {
  id: string;
  title: string;
  priority: TaskPriority;
  done: boolean;
  canSplit: boolean;
}

/** Long-press on a task: rename it, change its priority, split it, or delete it. */
export function TaskSheet({
  task,
  onClose,
  onRename,
  onPriority,
  onSplit,
  onDelete,
}: {
  task: SheetTask | null;
  onClose: () => void;
  onRename: (title: string) => void;
  onPriority: (p: TaskPriority) => void;
  onSplit: () => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'side');
  // Reset only when a different task opens, so a half-typed rename survives a priority change.
  const [forId, setForId] = useState<string | null>(task?.id ?? null);
  if (task && task.id !== forId) {
    setForId(task.id);
    setTitle(task.title);
    setPriority(task.priority);
  }

  const save = () => {
    onRename(title);
    onClose();
  };

  return (
    <Sheet visible={!!task} title={copy.sheet.title} onClose={onClose}>
      <TextField label={copy.sheet.nameLabel} value={title} onChangeText={setTitle} onSubmitEditing={save} returnKeyType="done" />
      <View style={styles.field}>
        <Text variant="label" color="ink3">
          {copy.sheet.priorityLabel}
        </Text>
        <Segmented
          label={copy.sheet.priorityLabel}
          options={PRIORITIES}
          value={priority}
          onChange={(p) => {
            setPriority(p);
            onPriority(p);
          }}
        />
      </View>
      <Button label={copy.sheet.save} onPress={save} disabled={!title.trim()} />
      {task?.canSplit && (
        <View style={styles.field}>
          <Button
            label={copy.sheet.split}
            variant="secondary"
            onPress={() => {
              onSplit();
              onClose();
            }}
          />
          <Text variant="small" color="ink3">
            {copy.sheet.splitHint}
          </Text>
        </View>
      )}
      <Button
        label={task?.done ? copy.sheet.removeDone : copy.sheet.remove}
        variant="destructive"
        icon={Trash}
        onPress={() => {
          onDelete();
          onClose();
        }}
      />
    </Sheet>
  );
}

/** A task carries its estimate, so the day can say at once what it costs (WP9). */
export type Capture = { kind: 'task'; title: string; priority: TaskPriority; minutes: number } | { kind: 'tangent'; body: string };

const MINUTES = [10, 20, 30, 45, 60].map((m) => ({ value: m, label: `${m}` }));

/** The FAB: one sheet, two choices — a task into the current block, or a tangent into the parking lot. */
export function CaptureSheet({
  open,
  blockTitle,
  onClose,
  onCapture,
}: {
  open: boolean;
  /** Where a task would go; null when there is no block to put it in (tangents only). */
  blockTitle: string | null;
  onClose: () => void;
  onCapture: (c: Capture) => void;
}) {
  const [kind, setKind] = useState<'task' | 'tangent'>(blockTitle ? 'task' : 'tangent');
  const [text, setText] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('side');
  const [minutes, setMinutes] = useState(20);
  const asTask = kind === 'task' && !!blockTitle;

  const submit = () => {
    const v = text.trim();
    if (!v) return;
    onCapture(asTask ? { kind: 'task', title: v, priority, minutes } : { kind: 'tangent', body: v });
    setText('');
    setPriority('side');
    setMinutes(20);
    onClose();
  };

  return (
    <Sheet visible={open} title={copy.capture.title} onClose={onClose}>
      {blockTitle && (
        <Segmented
          label={copy.capture.kindLabel}
          options={[
            { value: 'task', label: copy.capture.kinds.task },
            { value: 'tangent', label: copy.capture.kinds.tangent },
          ]}
          value={kind}
          onChange={setKind}
        />
      )}
      <TextField
        label={asTask ? copy.capture.taskLabel : copy.capture.tangentLabel}
        hint={asTask ? copy.capture.taskInto(blockTitle) : copy.capture.tangentHint}
        value={text}
        onChangeText={setText}
        placeholder={asTask ? copy.capture.taskPlaceholder : copy.capture.tangentPlaceholder}
        onSubmitEditing={submit}
        returnKeyType="done"
        autoFocus
      />
      {asTask && (
        <View style={styles.field}>
          <Text variant="label" color="ink3">
            {copy.capture.priorityLabel}
          </Text>
          <Segmented label={copy.capture.priorityLabel} options={PRIORITIES} value={priority} onChange={setPriority} />
          <Text variant="label" color="ink3">
            {copy.capture.minutesLabel}
          </Text>
          <Segmented label={copy.capture.minutesLabel} options={MINUTES} value={minutes} onChange={setMinutes} />
        </View>
      )}
      <Button label={asTask ? copy.capture.taskCta : copy.capture.tangentCta} onPress={submit} disabled={!text.trim()} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.sm },
});
