// "What time is it on the server?" — pure, with the clocks injected, so it is unit-tested.
//
// The device's wall clock can be wrong, and the user can change it mid-round. The monotonic clock
// (performance.now) can't be changed, but resets when the app is killed. So: each sync records the
// server's time against the monotonic clock, and "now" is that anchor plus monotonic time since.
// A device clock changed while the app runs moves nothing. After a kill, until the next sync, "now"
// is the wall clock corrected by the last skew we measured (persisted).

export interface ClockSources {
  wall: () => number;
  mono: () => number;
}

export interface ServerClock {
  /** Server epoch ms, as best we know it. */
  now(): number;
  /**
   * Record one round trip: the server said `serverMs`; the request left at monotonic `sentMono` and
   * the answer arrived at `recvMono`. The server's moment is taken as the midpoint.
   */
  sync(serverMs: number, sentMono: number, recvMono: number): void;
  /** server − wall, as last measured (persist this; feed it back with `restore`). */
  skew(): number;
  restore(skewMs: number): void;
  synced(): boolean;
}

export function createServerClock(src: ClockSources): ServerClock {
  let anchor: { server: number; mono: number; rtt: number } | null = null;
  let skew = 0;
  return {
    now: () => (anchor ? anchor.server + (src.mono() - anchor.mono) : src.wall() + skew),
    sync(serverMs, sentMono, recvMono) {
      const rtt = Math.max(0, recvMono - sentMono);
      const mid = sentMono + rtt / 2;
      // Keep the tighter measurement unless the old one has drifted for over a minute.
      if (anchor && rtt > anchor.rtt * 2 && src.mono() - anchor.mono < 60_000) return;
      anchor = { server: serverMs, mono: mid, rtt };
      skew = serverMs + (src.mono() - mid) - src.wall();
    },
    skew: () => (anchor ? anchor.server + (src.mono() - anchor.mono) - src.wall() : skew),
    restore(skewMs) {
      if (!anchor && Number.isFinite(skewMs)) skew = skewMs;
    },
    synced: () => !!anchor,
  };
}
