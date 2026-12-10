import { spawn } from 'node:child_process';

/** Run a program with arguments (no shell). Rejects with stderr on a non-zero exit. */
export function run(cmd, args, { timeoutMs = 10 * 60_000, input = null } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd} timed out`)); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; if (err.length > 200_000) err = err.slice(-100_000); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${cmd} exited with ${code}: ${err.split('\n').filter(Boolean).slice(-6).join(' | ')}`));
    });
    if (input !== null) p.stdin.end(input); else p.stdin.end();
  });
}

export const ffmpeg = (args, opts) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], opts);

export async function probe(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  return JSON.parse(out);
}

export async function durationOf(file) {
  const p = await probe(file);
  return Number(p.format.duration);
}
