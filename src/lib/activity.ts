// When the user last touched the app. Nimbus falls asleep after ten idle minutes and wakes on the
// next touch. The root view reports every touch; nothing is stored.
import { useEffect, useState } from 'react';

let last = Date.now();
const wakers = new Set<() => void>();

let moment = 0;
/** An ever-increasing number: which of two things happened later (a tick, a tap on Nimbus). */
export const nextMoment = (): number => ++moment;

/** Any touch, anywhere in the app (the root view's onTouchStart / onPointerDown). */
export function markActive(): void {
  last = Date.now();
  wakers.forEach((w) => w());
}

/** True once nothing has touched the app for `ms`; false again on the next touch. */
export function useIdleFor(ms: number): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const check = () => setIdle(Date.now() - last >= ms);
    const id = setInterval(check, Math.min(30_000, Math.max(1000, ms / 10)));
    const wake = () => setIdle(false);
    wakers.add(wake);
    return () => {
      clearInterval(id);
      wakers.delete(wake);
    };
  }, [ms]);
  return idle;
}
