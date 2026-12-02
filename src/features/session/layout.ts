// The session screen's layout contract. Pure (no imports), so it is unit-tested under Node at every
// text size with the longest line in the library (tests/unit/sessionLayout.test.ts).
//
// The rule: the ring, the Pause control and the exit (×) have fixed sizes that depend only on the
// phone's screen, never on the text size or on what a mascot is saying. The mascot's line is what
// yields: it is clamped to the lines its box allows and expands on a tap.
//
// The numbers mirror src/ui/tokens.ts (size.gutter, size.hit, size.button, text.small, text.mono);
// the test checks they still agree.

/** The ring's diameter on a roomy phone, and the least it may ever be. */
export const RING = 268;
export const RING_MIN = 180;
/** The Pause / Resume button's height (size.button), and the exit's square (size.hit). */
export const PAUSE_HEIGHT = 52;
export const CLOSE_SIZE = 44;
const GUTTER = 20;
const MAX_COLUMN = 480;
/**
 * Everything on the screen that is not the ring, at the default text size: the top bar, the title,
 * both rows of controls, the next task, the footer and the gaps between them. The ring takes what is
 * left of the screen's height, so on most phones Pause is on screen without scrolling.
 */
const CHROME = 436;

/** The most height a mascot line may take before it truncates (at any text size). */
export const LINE_BOX = 96;
/** The bubbles' text: the Snitch's mono and Nimbus's small, size and line height in points. */
export const LINE_TYPE = { snitch: { size: 12, line: 16, charWidth: 0.6 }, nimbus: { size: 13, line: 19, charWidth: 0.52 } } as const;
/** What sits beside the text in a bubble: the 64 pt avatar or tile, a 12 pt gap, 14 pt padding each side. */
const BUBBLE_CHROME = 64 + 12 + 14 * 2;

export interface Screen {
  width: number;
  height: number;
  /** useWindowDimensions().fontScale: 1 by default; about 3.1 at the largest Dynamic Type setting. */
  fontScale: number;
  insets: { top: number; bottom: number };
}

export interface LineFit {
  /** Lines the bubble shows before "tap to read it all". */
  maxLines: number;
  /** Lines the whole line needs at this text size (an estimate from the font's average width). */
  needed: number;
  truncated: boolean;
  /** The text's height while collapsed. */
  height: number;
}

export interface SessionLayout {
  ring: number;
  stroke: number;
  pauseHeight: number;
  closeSize: number;
  line: LineFit;
}

/** The ring's diameter: from the screen alone. */
export function ringFor(s: Pick<Screen, 'width' | 'height' | 'insets'>): number {
  const byWidth = Math.min(s.width, MAX_COLUMN) - GUTTER * 2;
  const byHeight = s.height - s.insets.top - s.insets.bottom - CHROME;
  return Math.round(Math.max(RING_MIN, Math.min(RING, byWidth, byHeight)));
}

/** How a mascot line sits in its bubble at this text size. */
export function lineFit(text: string, persona: 'nimbus' | 'snitch', s: Pick<Screen, 'width' | 'fontScale'>): LineFit {
  const t = LINE_TYPE[persona];
  const scale = Math.max(1, s.fontScale);
  const lineHeight = t.line * scale;
  const boxWidth = Math.max(40, Math.min(s.width, MAX_COLUMN) - GUTTER * 2 - BUBBLE_CHROME);
  const perLine = Math.max(1, Math.floor(boxWidth / (t.size * scale * t.charWidth)));
  const needed = Math.max(1, Math.ceil(text.length / perLine));
  const maxLines = Math.max(2, Math.floor(LINE_BOX / lineHeight));
  const shown = Math.min(needed, maxLines);
  return { maxLines, needed, truncated: needed > maxLines, height: shown * lineHeight };
}

export function sessionLayout(s: Screen, line: { text: string; persona: 'nimbus' | 'snitch' } | null): SessionLayout {
  const ring = ringFor(s);
  return {
    ring,
    stroke: ring >= 220 ? 14 : 11,
    pauseHeight: PAUSE_HEIGHT,
    closeSize: CLOSE_SIZE,
    line: line ? lineFit(line.text, line.persona, s) : { maxLines: 0, needed: 0, truncated: false, height: 0 },
  };
}
