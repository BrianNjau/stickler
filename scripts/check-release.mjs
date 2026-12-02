#!/usr/bin/env node
// Fails (exit 1) if a preview, a demo or a design-kit surface can reach a release build.
//
//   node scripts/check-release.mjs          the source that ships (app/, src/)
//   node scripts/check-release.mjs dist     also the built web bundle (after `pnpm build:web`)
//
// Release builds contain the user's own data and nothing else. The app once carried ?state= design
// previews, ?mascots= stages and a /kit screen, "dev-only by convention"; this check is what keeps
// them from coming back. A rule here is deliberately blunt: if a new route, search param or string
// trips it for a legitimate reason, add it to the allowlist below with the reason, in the PR.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const failures = [];
const fail = (where, why) => failures.push(`${where}: ${why}`);

/** Route or file names that only ever mean a preview, a demo or a design kit. */
const PREVIEW_NAME = /(^|[\\/()._-])(kit|previews?|demos?|playground|sandbox|storybook|stories|showcase|gallery|fixtures?|design-?system|mascot-?stage)([\\/()._-]|$)/i;

/**
 * Search params a screen may read, and why. Anything else is treated as a state switch: a URL that
 * makes a screen show something other than the user's own data.
 */
const ALLOWED_PARAMS = {
  email: 'the address a sign-in code was sent to (verify, confirm-email)',
  fallback: 'goal intake: the AI draft failed and the template picker opens instead',
  replan: 'goal intake: re-planning an existing goal',
};

/** Copy that means "this isn't finished". */
const PLACEHOLDER = /coming soon|not yet implemented|not implemented yet|lorem ipsum|placeholder (text|copy|content)|\bTODO\b|\bFIXME\b|under construction/i;

/** Strings that only preview, demo or kit code contains. Checked in the built bundle. */
const BUNDLE_MARKERS = [/\?state=/, /mascots=/, /roundSeconds/, /\(dev\)/, /Every mood at once/, /Polish pass/, /design state/i, /Replay intro/];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === 'node_modules' || name.startsWith('.')) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const rel = (p) => relative(ROOT, p).split(sep).join('/');
const code = (p) => /\.(tsx?|jsx?|mjs)$/.test(p);

// ── 1. the source that ships ──────────────────────────────────────────────────────────────────
const shipped = [...walk(join(ROOT, 'app')), ...walk(join(ROOT, 'src'))].filter(code);

for (const p of shipped) {
  const r = rel(p);
  const text = readFileSync(p, 'utf8');

  // A route or a source file whose name says preview, demo or kit.
  if (PREVIEW_NAME.test(r.replace(/^(app|src)\//, ''))) fail(r, 'a preview, demo or design-kit file ships in the app');

  // Dev-only routes and screens: "only in development" is a convention, not a guarantee.
  if (/\b__DEV__\b/.test(text) && (r.startsWith('app/') || r.startsWith('src/features/') || r.startsWith('src/ui/')))
    fail(r, '__DEV__ in a route or screen (a dev-only surface); delete it rather than hide it');

  // Search-param state switches.
  for (const m of text.matchAll(/use(?:Local|Global)SearchParams\s*<\s*\{([^}]*)\}\s*>/g)) {
    for (const k of m[1].matchAll(/(\w+)\??\s*:/g)) if (!(k[1] in ALLOWED_PARAMS)) fail(r, `reads the search param "${k[1]}" (a URL state switch). Allowed: ${Object.keys(ALLOWED_PARAMS).join(', ')}`);
  }
  for (const m of text.matchAll(/const\s*\{([^}]*)\}\s*=\s*use(?:Local|Global)SearchParams\s*\(/g)) {
    for (const k of m[1].split(',').map((x) => x.split(':')[0].trim()).filter(Boolean)) if (!(k in ALLOWED_PARAMS)) fail(r, `reads the search param "${k}" (a URL state switch)`);
  }
  if (/\brouter\.setParams\s*\(/.test(text)) fail(r, 'router.setParams (switching a screen by URL)');

  if (PLACEHOLDER.test(text)) fail(r, `placeholder copy: "${text.match(PLACEHOLDER)[0]}"`);
}

// ── 2. the built bundle ───────────────────────────────────────────────────────────────────────
const dist = process.argv[2];
if (dist) {
  const files = walk(join(ROOT, dist));
  const js = files.filter((p) => p.endsWith('.js'));
  if (js.length === 0) fail(dist, 'no JavaScript found: build first (pnpm build:web)');
  for (const p of files) {
    const name = rel(p).split('/').pop();
    // expo-router emits one chunk per route, named after it: kit-<hash>.js
    if (/\.js$/.test(name) && PREVIEW_NAME.test(name.replace(/-[0-9a-f]{16,}\.js$/, ''))) fail(rel(p), 'a preview, demo or kit route chunk is in the bundle');
  }
  for (const p of js) {
    const text = readFileSync(p, 'utf8');
    // expo-router's route table: "./(tabs)/kit.tsx"
    for (const m of text.matchAll(/["']\.\/([^"'\s]+?\.[jt]sx?)["']/g)) if (PREVIEW_NAME.test(m[1])) fail(rel(p), `routes to "${m[1]}"`);
    for (const rx of BUNDLE_MARKERS) if (rx.test(text)) fail(rel(p), `contains preview-only text ${rx}`);
    if (PLACEHOLDER.test(text.replace(/placeholder(TextColor)?[=:]/g, ''))) {
      // Library code mentions TODO too; only flag our own copy, which is in the app's chunks.
      const hit = text.match(PLACEHOLDER)[0];
      if (!/\bTODO\b|\bFIXME\b/.test(hit)) fail(rel(p), `contains placeholder copy "${hit}"`);
    }
  }
}

if (failures.length) {
  console.error(`check-release: ${failures.length} problem${failures.length === 1 ? '' : 's'}. Release builds must hold the user's own data and nothing else:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`check-release: ok (${shipped.length} source files${dist ? `, and the bundle in ${dist}` : ''}): no preview routes, no URL state switches, no design kit, no placeholder copy.`);
