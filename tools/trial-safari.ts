// Safari WebDriver runs in an isolated automation window. Only close the
// session this process created, never the user's Safari windows or app.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

async function driverPort() {
  if (process.env.TEST_PORT_BASE) return Number(process.env.TEST_PORT_BASE) + 1;
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  reservation.close();
  await once(reservation, 'close');
  if (!address || typeof address === 'string') throw Error('No WebDriver port');
  return address.port;
}

export async function runSafari(url: string, completed: Promise<void>, idleMs: () => number) {
  const port = await driverPort();
  const origin = 'http://127.0.0.1:' + port;
  const driver = spawn('/usr/bin/safaridriver', ['-p', String(port)], { stdio: 'inherit' });
  const exited = once(driver, 'exit');
  const stop = Promise.withResolvers<void>();
  const interrupt = () => {
    process.exitCode = 130;
    stop.resolve();
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  async function command<T = unknown>(method: string, path: string, body?: object) {
    const response = await fetch(origin + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30000),
    });
    const { value } = (await response.json()) as {
      value: (T & { message?: string }) | null;
    };
    if (!response.ok) throw Error(value?.message ?? 'Safari WebDriver error ' + response.status);
    return value;
  }
  let session: string | undefined;
  const watchdog = new AbortController();
  try {
    const stopped = exited.then(() => {
      throw Error('Safari WebDriver exited early');
    });
    await Promise.race([
      stopped,
      (async () => {
        for (let attempt = 0; attempt < 50; attempt++) {
          if (driver.exitCode !== null || driver.signalCode) break;
          await delay(100);
          if (
            await fetch(origin + '/status', { signal: AbortSignal.timeout(1000) })
              .then((r) => r.ok)
              .catch(() => false)
          )
            return;
        }
        throw Error('Safari WebDriver did not start');
      })(),
    ]);
    const result = await command<{ sessionId: string; capabilities?: { browserVersion?: string } }>(
      'POST',
      '/session',
      {
        capabilities: { alwaysMatch: { browserName: 'safari' } },
      },
    );
    if (!result?.sessionId) throw Error('No Safari automation session');
    session = '/session/' + encodeURIComponent(result.sessionId);
    console.log('Safari', result.capabilities?.browserVersion, 'WebDriver port', port);
    // Inspect only a stalled automation page, outside normal timing windows.
    async function diagnose() {
      while (!watchdog.signal.aborted) {
        await delay(5000, undefined, { signal: watchdog.signal });
        if (idleMs() < 35000) continue;
        const state = await command<[string, boolean, string, string]>(
          'POST',
          session + '/execute/sync',
          {
            script: `return [document.visibilityState,document.hasFocus(),document.getElementById("label")?.textContent,document.getElementById("status")?.textContent]`,
            args: [],
          },
        );
        console.warn('Safari replay stalled', state);
        if (state?.[0] === 'hidden')
          throw Error(
            'Safari is hidden. Keep the Mac unlocked with the automation window visible.',
          );
        if (idleMs() >= 60000) throw Error('Safari replay stalled for one minute');
      }
    }
    await Promise.race([
      completed,
      stop.promise,
      stopped,
      diagnose(),
      command('POST', session + '/url', { url }).then(() => completed),
    ]);
  } finally {
    watchdog.abort();
    try {
      if (session) {
        await command('DELETE', session);
        console.log('Safari automation session closed');
      }
    } finally {
      if (driver.pid && driver.exitCode === null && !driver.signalCode) {
        driver.kill('SIGTERM');
        await exited;
      }
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
      console.log('Safari driver stopped');
    }
  }
}

// Use only with a running local Safari and macOS Automation permission.
// Match the current run by its unguessable token, even after location.replace.
export async function runSafariTab(url: string, completed: Promise<void>) {
  const runScript = (source: string, ...args: string[]) =>
    execFileSync('/usr/bin/osascript', ['-e', source, ...args], {
      encoding: 'utf8',
      timeout: 15000,
    }).trim();
  const windows = runScript(`if application "Safari" is not running then return "absent"
    tell application "Safari" to count of windows`);
  if (windows === 'absent') throw Error('Open Safari first or use the WebDriver runner.');
  const entry = new URL(url);
  const suffix = '/?token=' + entry.searchParams.get('token') + '&job=';
  const stop = Promise.withResolvers<void>();
  const interrupt = () => {
    process.exitCode = 130;
    stop.resolve();
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    execFileSync('/usr/bin/open', ['-a', 'Safari', url]);
    await Promise.race([completed, stop.promise]);
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    const result = runScript(
      `on run argv
      if application "Safari" is not running then return "already closed"
      set gpuPrefix to item 1 of argv
      tell application "Safari"
        repeat with w in windows
          repeat with t in tabs of w
            set u to URL of t
            if u starts with gpuPrefix then
              close t
              return "closed"
            end if
          end repeat
        end repeat
      end tell
      return "absent"
    end run`,
      entry.origin + '/webgpu' + suffix,
    );
    console.log('Safari trial tab', result);
  }
}
