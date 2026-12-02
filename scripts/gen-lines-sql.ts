// Generates the newest lines migration (LINES_MIGRATION) from the line library (src/content/lines.ts),
// so character_lines holds exactly the lines the app speaks, under the same ids.
// tests/unit/lines.test.ts fails if the two drift apart.
//
//   node --experimental-strip-types scripts/gen-lines-sql.ts
//
// When the library changes after its migration has been applied, point LINES_MIGRATION at a new
// file: the SQL is a full, idempotent replace (upsert every line, delete the ones that left), so the
// newest migration alone brings any database to the current library. Older ones stay as history.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { LIBRARY } from '../src/content/lines.ts';
import { DEFAULT_COOLDOWN_MINUTES, lineKey, lineUuid } from '../src/lib/lines/engine.ts';

/** WP7 wrote 15_mascot_lines.sql, WP7.1 17_lines_comedy.sql; WP9 (commitments and feasibility) writes this one. */
export const LINES_MIGRATION = '22_lines_commitments.sql';

const q = (s: string | null | undefined) => (s == null ? 'null' : `'${s.replace(/'/g, "''")}'`);

export function librarySql(): string {
  const rows = LIBRARY.map((l) => {
    const key = lineKey(l);
    return `  (${q(lineUuid(key))}, ${q(key)}, '${l.persona}', ${q(l.event)}, ${l.domain ? `'${l.domain}'` : 'null'}, ${q(l.body)}, ${l.weight ?? 1}, ${l.cooldownMinutes ?? DEFAULT_COOLDOWN_MINUTES}, ${l.tier}, 'library', true)`;
  });
  const ids = LIBRARY.map((l) => `'${lineUuid(lineKey(l))}'`);
  return `-- GENERATED from src/content/lines.ts by scripts/gen-lines-sql.ts. Do not edit by hand.
--
-- The mascot line library (WP7, rewritten to the comedy standard in WP7.1, commitments and feasibility in WP9). character_lines holds
-- exactly the lines the app speaks, each under an id derived from its key
-- (persona.event.domain.hash-of-words), so a pick recorded in line_history on one device cools the
-- line down on every device. A full, idempotent replace: every line is upserted and the lines that
-- left the library are deleted (their line_history rows go with them).
--
-- humour_level is the line's tier: 0 Plain (shown only at level 0), 1 Light, 2 Silly, 3 Unhinged
-- (shown from levels 1, 2 and 3 up).

alter table character_lines add column if not exists key text;
create unique index if not exists character_lines_key on character_lines (key) where key is not null;

delete from character_lines where user_id is null and source = 'seed';

insert into character_lines (id, key, persona, event, domain, body, weight, cooldown_minutes, humour_level, source, approved) values
${rows.join(',\n')}
on conflict (id) do update set
  key = excluded.key, persona = excluded.persona, event = excluded.event, domain = excluded.domain, body = excluded.body,
  weight = excluded.weight, cooldown_minutes = excluded.cooldown_minutes, humour_level = excluded.humour_level,
  source = excluded.source, approved = true;

-- Lines that have left the library.
delete from character_lines where user_id is null and source = 'library'
  and not (id = any(array[
${ids.map((id) => `    ${id}`).join(',\n')}
  ]::uuid[]));
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = new URL(`../supabase/migrations/${LINES_MIGRATION}`, import.meta.url);
  writeFileSync(out, librarySql());
  console.log(`wrote ${LIBRARY.length} lines to ${out.pathname}`);
}
