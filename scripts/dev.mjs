// Starts the API server (with file watching) and the Vite dev server together.
// Ctrl+C stops both.
import { spawn } from 'node:child_process';

const procs = [
  ['api', ['run', 'dev', '-w', '@nightweaver/server']],
  ['web', ['run', 'dev', '-w', '@nightweaver/web']],
].map(([name, args]) => {
  const p = spawn('npm', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = (buf) => buf.toString().replace(/^(?=.)/gm, `[${name}] `);
  p.stdout.on('data', (b) => process.stdout.write(prefix(b)));
  p.stderr.on('data', (b) => process.stderr.write(prefix(b)));
  p.on('exit', (code) => {
    console.log(`[${name}] exited (${code})`);
    shutdown();
  });
  return p;
});

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  for (const p of procs) p.kill('SIGTERM');
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
