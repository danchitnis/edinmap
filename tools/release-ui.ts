import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Progress } from './release-plan.ts';

type Output = {
  write(text: string): void;
  isTTY?: boolean;
  columns?: number;
  hasColors?(count: number): boolean;
};
export function size(bytes: number) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log2(Math.max(1, bytes)) / 10));
  return (bytes / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + units[i];
}

export function bar(done: number, total: number, width: number) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const n = Math.floor(ratio * width);
  return (
    '[' +
    '='.repeat(n) +
    ' '.repeat(width - n) +
    '] ' +
    String(Math.floor(ratio * 100)).padStart(3) +
    '%'
  );
}

// One replaceable line, no cursor hiding, terminal resizing or Unicode/font requirements.
export class ReleaseUI {
  private out: Output;
  private live: boolean;
  private colour: boolean;
  private last = -Infinity;
  private active = false;
  private current = '';
  private started = Date.now();

  constructor(flags: string[], out: Output = process.stdout, env = process.env) {
    this.out = out;
    this.live = !!out.isTTY && !flags.includes('--plain') && env.TERM !== 'dumb' && !env.CI;
    this.colour =
      this.live &&
      !flags.includes('--no-color') &&
      env.NO_COLOR === undefined &&
      env.FORCE_COLOR !== '0' &&
      out.hasColors?.(16) === true;
  }

  paint(text: string, code = '36') {
    return this.colour ? '\x1b[' + code + 'm' + text + '\x1b[0m' : text;
  }

  clear() {
    if (this.active) this.out.write('\r' + ' '.repeat(this.width()) + '\r');
    this.active = false;
  }

  private width() {
    return Math.max(1, Math.min(100, (this.out.columns || 80) - 1));
  }

  line(text = '') {
    this.clear();
    this.out.write(text + '\n');
  }

  title(text: string) {
    this.line('\n' + this.paint('EDINMAP', '1;36') + '  /  ' + this.paint(text, '1'));
  }

  field(key: string, value: string) {
    this.line('  ' + this.paint(key.padEnd(12)) + '  ' + value);
  }

  step(label: string) {
    this.current = label;
    this.last = -Infinity;
    this.line('\n' + this.paint('> ', '1;36') + this.paint(label, '1'));
  }

  success(label: string) {
    this.current = '';
    this.line(this.paint('  OK  ', '1;32') + label);
  }

  completed(done: number, total: number, unit: string) {
    const meter = this.live && this.width() > 52 ? bar(done, total, 18) + '  ' : '';
    this.success(meter + done + '/' + total + ' ' + unit + ' complete');
  }

  finish(label: string) {
    this.line();
    this.success(
      label + '  ' + this.paint(((Date.now() - this.started) / 1000).toFixed(1) + 's', '90'),
    );
  }

  fail(error: unknown) {
    this.clear();
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      this.paint('ERROR', '1;31') + (this.current ? '  ' + this.current : '') + '\n' + message,
    );
  }

  private frame(text: string) {
    if (!this.live) return;
    const width = this.width();
    const clipped = text.length > width ? text.slice(0, width - 1) + '~' : text;
    this.out.write('\r' + this.paint(clipped.padEnd(width)));
    this.active = true;
  }

  progress: Progress = (done, total, file) => {
    if (!this.live || (done !== total && Date.now() - this.last < 80)) return;
    this.last = Date.now();
    const width = this.width();
    const meter = bar(done, total, Math.max(4, Math.min(28, width - 54)));
    const count = width >= 54 ? '  ' + size(done) + ' / ' + size(total) : '';
    this.frame('  ' + meter + count + '  ' + file);
  };

  // Preserve the real command's exit status and diagnostics. Keep chatty build output
  // out of the progress line, and never use a shell to interpret filenames.
  async run(
    command: string,
    args: string[],
    options: {
      cwd?: string;
      env?: NodeJS.ProcessEnv;
      status?: (seconds: number) => string;
    } = {},
  ) {
    const start = Date.now();
    const tick = () => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      this.frame('  ' + (options.status?.(elapsed) ?? 'Working  ' + elapsed + 's'));
    };
    tick();
    const timer = this.live ? setInterval(tick, 500) : undefined;
    const log: string[] = [];
    try {
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      for (const input of [child.stdout, child.stderr]) {
        createInterface({ input }).on('line', (line) => {
          if (log.length >= 24) log.shift();
          log.push(line.slice(0, 500));
        });
      }
      await new Promise<void>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => {
          if (code === 0) resolve();
          else reject(Error(command + ' exited with ' + (signal ?? code) + '\n' + log.join('\n')));
        });
      });
    } finally {
      clearInterval(timer);
      this.clear();
    }
  }
}
