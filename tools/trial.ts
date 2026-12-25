import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join, extname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { runSafari, runSafariTab } from './trial-safari.ts';
import { build } from 'vite';
import { extras, presets, routes, type Job, type Extra } from '../apps/web/trial/scenarios.ts';

const root = resolve('apps/web/trial');
const out = resolve('build/checks/webgpu');
const api = 'webgpu';
type Entry = Job & { api: typeof api };
export function matrix(smoke = false) {
  const list: Entry[] = [];
  for (let repeat = 0; repeat < (smoke ? 1 : 3); repeat++) {
    for (const profile of presets)
      for (const route of routes) {
        if (smoke && (route !== 'mile' || profile !== 'Ultra')) continue;
        list.push({
          route,
          profile,
          api,
          seconds: smoke ? 1 : route === 'sustained' ? 20 : 4,
          repeat,
        });
      }
    if (!smoke)
      for (const extra of Object.keys(extras) as Extra[]) {
        for (const route of (extra === 'foliage'
          ? ['dean']
          : extra === 'range' || extra === 'detail'
            ? ['seat10000', 'mile']
            : extra === 'combined' || extra === 'maximum'
              ? ['sustained', 'dean', 'seat10000']
              : ['mile']) as Job['route'][]) {
          list.push({
            route,
            profile: 'Ultra',
            api: 'webgpu',
            extra,
            seconds: route === 'sustained' ? 20 : 4,
            repeat,
          });
        }
      }
  }
  return list;
}

export async function compile() {
  if (!existsSync('tests/trial-terrain/mile.bin'))
    throw Error('Run tools/trial-terrain.py with rasterio first');

  await build({
    configFile: false,
    root,
    base: '/' + api + '/',
    publicDir: false,
    logLevel: 'warn',
    plugins: [
      {
        name: 'trial-entry',
        generateBundle(_, bundle) {
          const chunks = Object.values(bundle).filter((item) => item.type === 'chunk');
          if (!chunks.some((item) => item.code.includes('fn facade(')))
            throw Error('Shared WGSL absent from WebGPU build');
          for (const item of chunks)
            if (/gl_FragColor|gl_Position|WebGLRenderer|ShaderMaterial/.test(item.code))
              throw Error('WebGL dependency in WebGPU bundle');
        },
      },
    ],
    worker: { format: 'es' },
    build: { target: 'esnext', outDir: join(out, api), emptyOutDir: true },
  });
}
export async function serve(folder: string, jobs: Entry[], port = 0) {
  mkdirSync(folder, { recursive: true });
  const token = randomUUID();
  let i = 0;
  let lastProgress = Date.now();
  const url = () =>
    jobs[i]
      ? '/' +
        jobs[i]!.api +
        '/?token=' +
        token +
        '&job=' +
        encodeURIComponent(JSON.stringify(jobs[i]))
      : '';
  const { promise, resolve: done, reject: fail } = Promise.withResolvers<void>();
  let timeout: ReturnType<typeof setTimeout>;
  function arm() {
    clearTimeout(timeout);
    lastProgress = Date.now();
    timeout = setTimeout(() => fail(Error('No result for job ' + (i + 1))), 150000);
  }
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url!, 'http://localhost'),
        p = u.pathname;
      if (req.method === 'POST') {
        if (
          u.searchParams.get('token') !== token ||
          !jobs[i] ||
          u.searchParams.get('job') !== JSON.stringify(jobs[i])
        ) {
          res.writeHead(403).end();
          return;
        }
        const parts: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          if (!Buffer.isBuffer(chunk)) throw Error('Expected bytes');
          size += chunk.length;
          if (size > 5e6) throw Error('Oversize result');
          parts.push(chunk);
        }
        const body = Buffer.concat(parts);
        const current = jobs[i]!;
        const name = [
          current.profile,
          current.route,
          current.extra ?? 'base',
          current.api,
          current.repeat,
        ].join('-');
        if (p === '/error') {
          fail(Error(name + ' ' + body.toString()));
          res.end();
          return;
        }
        if (p === '/image') {
          arm();
          writeFileSync(join(folder, name + '.jpg'), body);
          res.end();
          return;
        }
        if (p !== '/result') throw Error('Unknown report');
        const data = JSON.parse(body.toString()) as {
          api: string;
          adapter: string;
          intervals: number[];
        };
        if (data.api !== current.api || !data.intervals.length)
          throw Error('Invalid replay output');
        writeFileSync(join(folder, name + '.json'), body);
        i++;
        console.log(i + '/' + jobs.length, name, data.adapter, data.intervals.length, 'frames');
        res.end(url());
        if (i === jobs.length) done();
        else arm();
        return;
      }
      if (p === '/') {
        res.writeHead(302, { location: '/webgpu/' }).end();
        return;
      }
      const file = /^\/webgpu\/(assets\/[\w.-]+)?$/.test(p)
        ? join(out, p, p.endsWith('/') ? 'index.html' : '')
        : /^\/terrain\/(mile|seat|dean|region)\.bin$/.test(p)
          ? join('tests/trial-terrain', p.slice(9))
          : /^\/(city\/v1\/[\w.-]+|lamps\.bin)$/.test(p)
            ? join('public', p)
            : '';
      if (!file || !existsSync(file)) {
        res.writeHead(404).end();
        return;
      }
      const mime: Record<string, string> = {
        '.js': 'text/javascript',
        '.html': 'text/html',
        '.json': 'application/json',
      };
      res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch (e) {
      res.writeHead(500).end();
      fail(e);
    }
  });
  await new Promise<void>((ok, reject) =>
    server.once('error', reject).listen(port, '127.0.0.1', ok),
  );
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No loopback port');
  const origin = 'http://127.0.0.1:' + address.port;
  writeFileSync(
    join(folder, 'manifest.json'),
    JSON.stringify({
      jobs,
      city: createHash('sha256').update(readFileSync('public/city/v1/manifest.json')).digest('hex'),
    }),
  );
  if (jobs.length) arm();
  return {
    url: origin + url(),
    promise,
    idleMs: () => Date.now() - lastProgress,
    close() {
      clearTimeout(timeout);
      server.close();
      server.closeAllConnections();
    },
  };
}

export async function cli() {
  const [target = 'preview', option] = process.argv.slice(2);
  const mode = target === 'safari-tab' ? 'safari' : target;
  if (!['preview', 'chrome', 'safari'].includes(mode))
    throw Error('Expected preview, chrome, safari or safari-tab');
  if (option && (mode === 'preview' || option !== 'smoke')) throw Error('Unknown trial option');
  await compile();
  const runner = await serve(
    join(process.env.TEST_ARTIFACT_DIR ?? out, 'replay-' + mode + (option ? '-' + option : '')),
    mode === 'preview' ? [] : matrix(option === 'smoke'),
    Number(process.env.TEST_PORT_BASE ?? 0),
  );
  console.log(new URL(runner.url).origin);
  if (mode === 'preview') return;
  try {
    if (mode === 'safari') {
      if (target === 'safari-tab') await runSafariTab(runner.url, runner.promise);
      else await runSafari(runner.url, runner.promise, runner.idleMs);
      return;
    }
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ channel: 'chrome', headless: false });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.on('pageerror', console.error);
      page.on('console', (m) => {
        if (m.type() === 'error') console.error(m.text());
      });
      await page.goto(runner.url);
      await runner.promise;
    } finally {
      await browser.close();
    }
  } finally {
    runner.close();
  }
}
