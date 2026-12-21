import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: node scripts/run-no-hash.mjs <bin> [...args]');
  process.exit(1);
}

const [bin, ...binArgs] = args;
const originalCwd = process.cwd();
let effectiveCwd = originalCwd;

if (originalCwd.includes('#')) {
  const linkPath = path.join(os.tmpdir(), 'surveyor-v2-link');
  let valid = false;
  if (fs.existsSync(linkPath)) {
    try {
      valid = fs.realpathSync(linkPath).toLowerCase() === fs.realpathSync(originalCwd).toLowerCase();
    } catch {
      valid = false;
    }
  }
  if (!valid) {
    try {
      fs.rmSync(linkPath, { recursive: true, force: true });
    } catch {
      // ignore stale link cleanup errors
    }
    fs.symlinkSync(originalCwd, linkPath, 'junction');
  }
  effectiveCwd = linkPath;
}

const isWin = process.platform === 'win32';
const binPath = path.join(effectiveCwd, 'node_modules', '.bin', isWin ? `${bin}.cmd` : bin);
const command = fs.existsSync(binPath) ? `"${binPath}"` : bin;

const child = spawn(command, binArgs, {
  cwd: effectiveCwd,
  stdio: 'inherit',
  shell: isWin,
  env: process.env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  }
  process.exit(code ?? 1);
});

child.on('error', (err) => {
  console.error(`Failed to launch ${bin}:`, err);
  process.exit(1);
});
