// Every generated file in the repo must be exactly what its generator produces now, line for line.
// WP11 merged an empty shared/database.types.ts; this is the check that makes that impossible.
//
//   node --experimental-strip-types scripts/check-generated.ts            check every artifact (CI)
//   node --experimental-strip-types scripts/check-generated.ts --write    regenerate every artifact
//   node --experimental-strip-types scripts/check-generated.ts --write types    just one
//
// The types come from the linked Supabase project, the database the app actually talks to:
//   - in CI, SUPABASE_PROJECT_ID plus SUPABASE_ACCESS_TOKEN (repository variable and secret);
//   - locally, the project `supabase link` recorded.
// If they can't be generated, the check FAILS. A check that skips itself when its inputs are missing
// is how a broken file gets merged.
//
// Not checked, on purpose: the PNG icons in assets/ (scripts/brand/render-icons.mjs). They are
// rasterised by a browser, so a fresh render is not byte-identical across machines; they change a
// few times a year, by hand, and are reviewed as images.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { LINES_MIGRATION, librarySql } from './gen-lines-sql.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const at = (path: string) => `${ROOT}${path}`;
const read = (path: string) => readFileSync(at(path), 'utf8');

interface Artifact {
  name: string;
  file: string;
  source: string;
  generate: () => string;
}

function supabaseTypes(): string {
  const project = process.env.SUPABASE_PROJECT_ID;
  const args = ['gen', 'types', 'typescript', ...(project ? ['--project-id', project] : ['--linked'])];
  // The CLI on PATH (CI installs it); otherwise the project's own copy through npx.
  for (const [cmd, pre] of [['supabase', []], ['npx', ['supabase']]] as const) {
    const r = spawnSync(cmd, [...pre, ...args], { encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024 });
    if (r.error && (r.error as NodeJS.ErrnoException).code === 'ENOENT') continue;
    if (r.status !== 0 || !r.stdout.trim()) {
      throw new Error(
        `supabase ${args.join(' ')} failed (${r.status ?? r.error?.message}). ${project ? 'Is SUPABASE_ACCESS_TOKEN set?' : 'Run `supabase link`, or set SUPABASE_PROJECT_ID and SUPABASE_ACCESS_TOKEN.'}\n${(r.stderr ?? '').trim()}`,
      );
    }
    return r.stdout;
  }
  throw new Error('The Supabase CLI is not installed.');
}

export const ARTIFACTS: Artifact[] = [
  { name: 'types', file: 'shared/database.types.ts', source: 'the linked Supabase project (supabase gen types typescript)', generate: supabaseTypes },
  { name: 'lines', file: `supabase/migrations/${LINES_MIGRATION}`, source: 'src/content/lines.ts (scripts/gen-lines-sql.ts)', generate: librarySql },
  { name: 'tasks-mirror', file: 'AGENT_TASKS.md', source: 'docs/AGENT_TASKS.md (the root copy mirrors it)', generate: () => read('docs/AGENT_TASKS.md') },
  { name: 'brief-mirror', file: 'PROJECT_BRIEF.md', source: 'docs/PROJECT_BRIEF.md (the root copy mirrors it)', generate: () => read('docs/PROJECT_BRIEF.md') },
];

/** Line endings are git's business (autocrlf); every other byte counts. */
const lf = (s: string) => s.replace(/\r\n/g, '\n');

/** The lines that differ, as "line N: committed | generated", at most `max` of them. */
export function differences(committed: string, generated: string, max = 8): { count: number; shown: string[] } {
  const a = lf(committed).split('\n');
  const b = lf(generated).split('\n');
  const shown: string[] = [];
  let count = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    count++;
    if (shown.length < max) shown.push(`  line ${i + 1}:\n    committed: ${a[i] === undefined ? '(missing)' : JSON.stringify(a[i])}\n    generated: ${b[i] === undefined ? '(missing)' : JSON.stringify(b[i])}`);
  }
  return { count, shown };
}

function main() {
  const write = process.argv.includes('--write');
  const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const chosen = ARTIFACTS.filter((a) => only.length === 0 || only.includes(a.name));
  let failed = 0;
  for (const a of chosen) {
    let generated: string;
    try {
      generated = a.generate();
    } catch (e) {
      console.error(`✗ ${a.file}: could not be generated from ${a.source}.\n  ${(e as Error).message}`);
      failed++;
      continue;
    }
    if (write) {
      writeFileSync(at(a.file), generated);
      console.log(`wrote ${a.file} from ${a.source}`);
      continue;
    }
    let committed = '';
    try {
      committed = read(a.file);
    } catch {
      committed = '';
    }
    const d = differences(committed, generated);
    if (d.count === 0) {
      console.log(`✓ ${a.file} matches ${a.source}`);
    } else {
      failed++;
      console.error(`✗ ${a.file} is stale: ${d.count === 1 ? '1 line differs' : `${d.count} lines differ`} from ${a.source}.`);
      for (const s of d.shown) console.error(s);
      console.error(`  Regenerate it: node --experimental-strip-types scripts/check-generated.ts --write ${a.name}`);
    }
  }
  if (failed) {
    console.error(`\ncheck-generated: ${failed} of ${chosen.length} generated file${chosen.length === 1 ? '' : 's'} ${write ? 'could not be written' : 'failed: stale, or not generated'}.`);
    process.exit(1);
  }
  if (!write) console.log(`\ncheck-generated: all ${chosen.length} generated files match their sources.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
