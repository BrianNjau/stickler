// The app's one server clock (see serverClock.ts). Synced from fn_server_time on launch, on every
// return to the foreground and on reconnect; the measured skew is kept on the device so a cold start
// offline is still right unless the device clock was changed while the app was closed.
import { RPC } from '@shared/types';

import { kv } from '../kv';
import { supabase } from '../supabase';
import { createServerClock } from './serverClock';

const SKEW_KEY = 'stickler.clock.skew';
const mono = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());

export const serverClock = createServerClock({ wall: () => Date.now(), mono });
serverClock.restore(Number(kv.get(SKEW_KEY) ?? 0));

/** Server epoch ms. Every countdown in the app uses this, never Date.now(). */
export const serverNow = () => serverClock.now();

let inflight: Promise<boolean> | null = null;

/** Measure the server's clock once. Resolves false when offline (the previous estimate stands). */
export function syncServerTime(): Promise<boolean> {
  if (!supabase) return Promise.resolve(false);
  const client = supabase;
  inflight ??= (async () => {
    try {
      const sent = mono();
      const { data, error } = await client.rpc(RPC.serverTime);
      const recv = mono();
      if (error || typeof data !== 'string') return false;
      serverClock.sync(Date.parse(data), sent, recv);
      kv.set(SKEW_KEY, String(Math.round(serverClock.skew())));
      return true;
    } catch {
      return false;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
