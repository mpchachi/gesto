// Measures the CPU cost of Gesto's tracking pipeline (CameraTracker + MediaPipe) inside WebKit
// on a real Mac. The camera is replaced by a canvas stream: a blank scene (idle mode) and then a
// real hand photo (active mode). CPU is the delta of cumulative CPU time of every WebKit process.
import { execSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { webkit } from 'playwright';

const URL = process.env.GESTO_URL ?? 'http://localhost:1420/scripts/e2e/bench.html';
const IDLE_S = Number(process.env.IDLE_S ?? 60);
const ACTIVE_S = Number(process.env.ACTIVE_S ?? 30);

function parseTime(t) {
  // ps TIME: [[dd-]hh:]mm:ss.ss
  const parts = t.trim().split(':').map(Number);
  return parts.reduce((acc, v) => acc * 60 + v, 0);
}

function webkitCpuSeconds() {
  const out = execSync('ps -A -o pid=,time=,comm=', { encoding: 'utf8' });
  let total = 0;
  for (const line of out.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const comm = m[3];
    if (/node/i.test(comm)) continue;
    if (/webkit|playwright|minibrowser/i.test(comm)) total += parseTime(m[2]);
  }
  return total;
}

async function measure(seconds) {
  const a = webkitCpuSeconds();
  const t0 = Date.now();
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const b = webkitCpuSeconds();
  return ((b - a) / ((Date.now() - t0) / 1000)) * 100; // % of one core
}

const browser = await webkit.launch();
const page = await browser.newPage({ viewport: { width: 760, height: 540 } });
await page.addInitScript(() => {
  window.__scene = 'blank';
  const fake = async () => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 360;
    const g = c.getContext('2d');
    const img = new Image();
    let ready = false;
    img.onload = () => (ready = true);
    img.src = '/__hand.jpg';
    const draw = () => {
      g.fillStyle = '#8a7a6a';
      g.fillRect(0, 0, 640, 360);
      if (window.__scene === 'hand' && ready) g.drawImage(img, 150, 0, 340, 360);
      setTimeout(draw, 33);
    };
    draw();
    return c.captureStream(30);
  };
  // WebKit has no fake-camera flag: replace getUserMedia on the prototype and the instance.
  MediaDevices.prototype.getUserMedia = fake;
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: fake, configurable: true });
});
await page.goto(URL);
await page.waitForTimeout(4000);

const baseline = await measure(20);

page.on('console', (m) => console.log('[page]', m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.evaluate(async () => {
  const { CameraTracker, assets } = await import('/src/tracker/tracker.ts');
  assets.base = location.origin + '/';
  const t = new CameraTracker();
  const counts = { frames: 0, hands: 0 };
  t.onFrame = (f) => {
    counts.frames++;
    if (f.hand) counts.hands++;
  };
  window.__t = t;
  window.__counts = counts;
  await t.start();
});
// let the model warm up and the tracker settle into idle mode
await page.waitForTimeout(6000);
const s0 = await page.evaluate(() => ({ ...window.__counts, stats: window.__t.stats() }));
const idle = await measure(IDLE_S);
const s1 = await page.evaluate(() => ({ ...window.__counts, stats: window.__t.stats() }));

await page.evaluate(() => (window.__scene = 'hand'));
await page.waitForTimeout(3000);
const s2 = await page.evaluate(() => ({ ...window.__counts, stats: window.__t.stats() }));
const active = await measure(ACTIVE_S);
const s3 = await page.evaluate(() => ({ ...window.__counts, stats: window.__t.stats() }));

await browser.close();

const result = {
  machine: execSync('sysctl -n machdep.cpu.brand_string', { encoding: 'utf8' }).trim(),
  cores: Number(execSync('sysctl -n hw.ncpu', { encoding: 'utf8' }).trim()),
  baselinePct: +baseline.toFixed(2),
  idle: {
    totalPct: +idle.toFixed(2),
    trackerPct: +(idle - baseline).toFixed(2),
    framesPerSecond: +((s1.frames - s0.frames) / IDLE_S).toFixed(2),
    handsDetected: s1.hands - s0.hands,
    mode: s1.stats.mode,
    delegate: s1.stats.delegate,
  },
  active: {
    totalPct: +active.toFixed(2),
    trackerPct: +(active - baseline).toFixed(2),
    framesPerSecond: +((s3.frames - s2.frames) / ACTIVE_S).toFixed(2),
    handRatio: +((s3.hands - s2.hands) / Math.max(1, s3.frames - s2.frames)).toFixed(2),
    inferenceMs: +s3.stats.inferenceMs.toFixed(1),
    mode: s3.stats.mode,
    delegate: s3.stats.delegate,
  },
};
console.log(JSON.stringify(result, null, 2));
writeFileSync('bench-cpu.json', JSON.stringify(result, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### CPU del seguimiento (WebKit, ${result.machine})\n\n` +
      `| | CPU (% de un núcleo) | fps procesados | detalles |\n|---|---|---|---|\n` +
      `| Navegador sin Gesto | ${result.baselinePct} | — | — |\n` +
      `| **Reposo (sin mano)** | **${result.idle.trackerPct}** | ${result.idle.framesPerSecond} | modo ${result.idle.mode}, ${result.idle.delegate} |\n` +
      `| Activo (mano) | ${result.active.trackerPct} | ${result.active.framesPerSecond} | inferencia ${result.active.inferenceMs} ms, mano en ${result.active.handRatio * 100}% |\n`,
  );
}
if (result.idle.mode !== 'idle') throw new Error('tracker did not drop to idle mode');
if (result.active.handRatio < 0.8) throw new Error('hand photo not detected in active mode');
if (result.idle.trackerPct >= 5) throw new Error(`idle CPU ${result.idle.trackerPct}% >= 5%`);
