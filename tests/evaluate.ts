import { GestureEngine } from '../src/engine/engine';
import type { Label } from '../src/engine/synth';
import type { EngineConfig, Frame, GestureEvent } from '../src/engine/types';

export interface Metrics {
  events: number;
  truePositives: number;
  falsePositives: number;
  missed: number;
  labels: number;
  latencies: number[];
  /** latencies per gesture kind */
  byType: Record<string, number[]>;
  /** ms of engine CPU per frame */
  msPerFrame: number;
  details: string[];
}

const describeEvent = (e: GestureEvent) =>
  e.type === 'swipe' ? `swipe:${e.kind}:${e.dir}` : e.type;
const describeLabel = (l: Label) =>
  l.type === 'swipe' ? `swipe:${l.kind}:${l.dir}` : l.type === 'pinch' ? 'pinch-start' : l.type;

/** Replays frames through the engine and scores the emitted events against ground truth labels. */
export function evaluate(frames: Frame[], labels: Label[], config: Partial<EngineConfig> = {}): Metrics {
  const engine = new GestureEngine({ mirror: false, ...config });
  const events: GestureEvent[] = [];
  const t0 = performance.now();
  for (const f of frames) events.push(...engine.push(f));
  const elapsed = performance.now() - t0;

  const actionable = events.filter((e) => e.type === 'pinch-start' || e.type === 'thumbs-up' || e.type === 'swipe' || e.type === 'three');
  const used = new Set<Label>();
  const latencies: number[] = [];
  const byType: Record<string, number[]> = {};
  const details: string[] = [];
  let tp = 0;
  let fp = 0;
  for (const e of actionable) {
    const match = labels.find(
      (l) => !used.has(l) && describeLabel(l) === describeEvent(e) && e.t >= l.tStart - 50 && e.t <= l.tEnd + 250,
    );
    if (match) {
      used.add(match);
      tp++;
      const lat = Math.max(0, e.t - match.tDone);
      latencies.push(lat);
      const key = match.type === 'swipe' ? `swipe:${match.kind}` : match.type;
      (byType[key] ??= []).push(lat);
    } else {
      fp++;
      const near = labels.find((l) => e.t >= l.tStart - 300 && e.t <= l.tEnd + 600);
      details.push(`FP ${describeEvent(e)} @${e.t.toFixed(0)}${near ? ` (near ${describeLabel(near)})` : ''}`);
    }
  }
  for (const l of labels) if (!used.has(l)) details.push(`MISS ${describeLabel(l)} @${l.tStart.toFixed(0)}`);
  return {
    events: actionable.length,
    truePositives: tp,
    falsePositives: fp,
    missed: labels.length - used.size,
    labels: labels.length,
    latencies,
    byType,
    msPerFrame: elapsed / frames.length,
    details,
  };
}

export function merge(ms: Metrics[]): Metrics {
  return ms.reduce(
    (a, b) => ({
      events: a.events + b.events,
      truePositives: a.truePositives + b.truePositives,
      falsePositives: a.falsePositives + b.falsePositives,
      missed: a.missed + b.missed,
      labels: a.labels + b.labels,
      latencies: [...a.latencies, ...b.latencies],
      byType: Object.fromEntries(
        [...new Set([...Object.keys(a.byType), ...Object.keys(b.byType)])].map((k) => [k, [...(a.byType[k] ?? []), ...(b.byType[k] ?? [])]]),
      ),
      msPerFrame: Math.max(a.msPerFrame, b.msPerFrame),
      details: [...a.details, ...b.details],
    }),
    { events: 0, truePositives: 0, falsePositives: 0, missed: 0, labels: 0, latencies: [], byType: {}, msPerFrame: 0, details: [] },
  );
}

export const percentile = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
