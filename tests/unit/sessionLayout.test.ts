// WP11.1: a mascot line never squeezes the session screen. At the largest Dynamic Type setting, with
// the longest line in the library, the ring, the Pause control and the exit (×) keep exactly the size
// they have at the default text size with no line at all; the line clamps and expands on a tap.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { LIBRARY } from '../../src/content/lines.ts';
import { CLOSE_SIZE, LINE_BOX, LINE_TYPE, PAUSE_HEIGHT, RING, RING_MIN, lineFit, sessionLayout, type Screen } from '../../src/features/session/layout.ts';
import { size, text } from '../../src/ui/tokens.ts';

/** iOS: the largest accessibility text size (AX5) is about 3.12× the default body size. */
const LARGEST = 3.12;

const PHONES: Record<string, Omit<Screen, 'fontScale'>> = {
  'iPhone SE': { width: 375, height: 667, insets: { top: 20, bottom: 0 } },
  'iPhone 15': { width: 393, height: 852, insets: { top: 59, bottom: 34 } },
  'iPhone 15 Pro Max': { width: 430, height: 932, insets: { top: 59, bottom: 34 } },
};

/** The longest line each mascot can say, with its template variables filled at their widest. */
const longest = (persona: 'nimbus' | 'snitch') =>
  LIBRARY.filter((l) => l.persona === persona)
    .map((l) => l.body.replace('{skill}', 'Statistics and probability').replace('{xp}', '1,240').replace('{count}', '12').replace('{name}', 'Alexandra'))
    .reduce((a, b) => (b.length > a.length ? b : a), '');

describe('the session layout at the largest text size', () => {
  test('the layout constants are the design tokens', () => {
    assert.equal(PAUSE_HEIGHT, size.button);
    assert.equal(CLOSE_SIZE, size.hit);
    assert.equal(LINE_TYPE.nimbus.size, text.small.size);
    assert.equal(LINE_TYPE.nimbus.line, text.small.line);
  });

  for (const [phone, screen] of Object.entries(PHONES)) {
    for (const persona of ['snitch', 'nimbus'] as const) {
      test(`${phone}, ${persona}: the longest line leaves the ring, Pause and × at full size`, () => {
        const line = longest(persona);
        assert.ok(line.length > 150, `the longest ${persona} line (${line.length} chars) is a real stress test`);
        const calm = sessionLayout({ ...screen, fontScale: 1 }, null);
        const loud = sessionLayout({ ...screen, fontScale: LARGEST }, { text: line, persona });

        // Nothing compresses: identical to the default text size with nothing said.
        assert.equal(loud.ring, calm.ring, 'ring diameter');
        assert.equal(loud.stroke, calm.stroke, 'ring stroke');
        assert.equal(loud.pauseHeight, PAUSE_HEIGHT, 'Pause height');
        assert.equal(loud.closeSize, CLOSE_SIZE, '× size');
        assert.ok(loud.ring >= RING_MIN && loud.ring <= RING, `ring ${loud.ring} within ${RING_MIN}–${RING}`);

        // The line yields instead: clamped to its box, expandable.
        const lh = LINE_TYPE[persona].line * LARGEST;
        assert.equal(loud.line.truncated, true, 'the longest line is clamped at the largest size');
        assert.ok(loud.line.needed > loud.line.maxLines, `${loud.line.needed} lines needed, ${loud.line.maxLines} shown`);
        assert.ok(loud.line.height <= Math.max(LINE_BOX, 2 * lh) + 0.001, `collapsed height ${loud.line.height.toFixed(1)}`);
      });
    }
  }

  test('a ring never depends on the text size or the line, on any phone', () => {
    for (const screen of Object.values(PHONES)) {
      const sizes = new Set<number>();
      for (const fontScale of [0.82, 1, 1.35, 2, LARGEST])
        for (const l of [null, { text: 'Clean block.', persona: 'snitch' as const }, { text: longest('snitch'), persona: 'snitch' as const }])
          sizes.add(sessionLayout({ ...screen, fontScale }, l).ring);
      assert.equal(sizes.size, 1, `one ring size per phone, got ${[...sizes].join(', ')}`);
    }
  });

  test('at the default size, ordinary lines are not clamped', () => {
    const fit = lineFit('Infraction logged. Filed under “optimism”. That file is very thick.', 'snitch', { width: 393, fontScale: 1 });
    assert.equal(fit.truncated, false);
  });
});
