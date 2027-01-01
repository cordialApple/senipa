/**
 * Build command for Vercel, which runs `vercel-build` in place of `build`.
 *
 * Production builds apply migrations first, so a release never serves code ahead
 * of its schema. A failed migration fails the build and leaves the previous
 * deployment live. Preview builds report pending migrations and never change a
 * database. Without DATABASE_URL there is nothing to migrate, and the build
 * continues because `/demo` needs no database.
 */
import { spawnSync } from 'node:child_process';

function run(script) {
  const { status } = spawnSync('npm', ['run', script], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

if (process.env.VERCEL_ENV === 'production') {
  if (process.env.DATABASE_URL) run('db:migrate');
  else console.warn('DATABASE_URL is not set. Skipping migrations: only the landing page and /demo will work.');
} else if (process.env.DATABASE_URL) {
  spawnSync('node', ['scripts/migrate.mjs', '--check'], { stdio: 'inherit' });
}
run('build');
