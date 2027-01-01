/**
 * Build command for Vercel, which runs `vercel-build` in place of `build`.
 *
 * Production builds apply migrations first, so a release never serves code ahead
 * of its schema. A failed migration fails the build and leaves the previous
 * deployment live. Preview builds never change a database.
 */
import { spawnSync } from 'node:child_process';

function run(script) {
  const { status } = spawnSync('npm', ['run', script], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

if (process.env.VERCEL_ENV === 'production') run('db:migrate');
run('build');
