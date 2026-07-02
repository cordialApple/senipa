#!/usr/bin/env node
/**
 * Offline demo orchestration script.
 *
 * Usage (via npm scripts — never invoke directly):
 *   node scripts/demo.mjs up      — docker compose up -d + wait for healthy
 *   node scripts/demo.mjs setup   — db:migrate + db:seed against demo env
 *   node scripts/demo.mjs all     — up + setup + next dev
 *   node scripts/demo.mjs down    — docker compose down
 *
 * Reads .env.demo and merges it into the environment before spawning any
 * child processes so that DATABASE_URL, DB_DRIVER, and JWT_SECRET are all
 * visible to drizzle-kit, tsx, and next dev without needing dotenv-cli.
 */

import { readFileSync } from 'fs';
import { spawnSync, spawn } from 'child_process';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// Parse .env.demo (no deps — plain key=value, ignores comments and blanks)
// ---------------------------------------------------------------------------
function loadEnvFile(filePath) {
  const content = readFileSync(filePath, 'utf-8');
  const env = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    env[key] = val;
  }
  return env;
}

const demoEnv = loadEnvFile(resolve(ROOT, '.env.demo'));
// Merge: demo values override whatever the shell already has. This ensures
// dotenv calls inside child processes (drizzle.config.ts, seed.ts) do NOT
// clobber them — dotenv.config() never overwrites pre-existing env vars.
const env = { ...process.env, ...demoEnv };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Run a command synchronously; exit the process on failure. */
function run(cmd, args) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, {
    stdio: 'inherit',
    env,
    shell: true, // required on Windows for npm, docker, etc.
    cwd: ROOT,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

/** Poll until `docker compose exec db pg_isready` succeeds or we time out. */
async function waitForHealthy(timeoutMs = 60_000) {
  console.log('\nWaiting for Postgres to become ready...');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = spawnSync(
      'docker',
      ['compose', 'exec', '-T', 'db', 'pg_isready', '-U', 'postgres', '-d', 'senipa'],
      { cwd: ROOT, shell: true, stdio: 'pipe' },
    );
    if (result.status === 0) {
      console.log('Postgres is ready.\n');
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Timed out waiting for Postgres to become healthy (60 s).');
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

const cmd = process.argv[2];

if (cmd === 'up') {
  run('docker', ['compose', 'up', '-d']);
  await waitForHealthy();

} else if (cmd === 'setup') {
  run('npm', ['run', 'db:migrate']);
  run('npm', ['run', 'db:seed']);

} else if (cmd === 'down') {
  run('docker', ['compose', 'down']);

} else if (cmd === 'all') {
  // Start the compose stack
  run('docker', ['compose', 'up', '-d']);
  await waitForHealthy();

  // Migrate and seed
  run('npm', ['run', 'db:migrate']);
  run('npm', ['run', 'db:seed']);

  // Start Next.js dev server (keep alive — do NOT use spawnSync here)
  console.log('\n> npm run dev');
  const dev = spawn('npm', ['run', 'dev'], {
    stdio: 'inherit',
    env,
    shell: true,
    cwd: ROOT,
  });
  dev.on('exit', (code) => process.exit(code ?? 0));

} else {
  console.error('Usage: node scripts/demo.mjs [up|setup|down|all]');
  process.exit(1);
}
