// The background worker: builds the street network and finds routes, so the map never freezes.
import type { LonLat } from './core/geo.ts';
import { PlanError, Planner, openFreeMapSource, type Plan, type PlanProblem } from './core/planner.ts';

export type Request = { id: number; kind: 'plan' | 'fits'; drawing: LonLat[] };
export type Reply =
  | { id: number; kind: 'done'; plans: Plan[] }
  | { id: number; kind: 'progress'; done: number; total: number }
  | { id: number; kind: 'failed'; problem: PlanProblem | 'unknown'; message: string };

const planner = new Planner(openFreeMapSource());
const reply = (message: Reply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<Request>) => {
  const { id, kind, drawing } = event.data;
  try {
    const plans =
      kind === 'plan'
        ? [await planner.plan(drawing)]
        : await planner.betterFits(drawing, (done, total) => reply({ id, kind: 'progress', done, total }));
    reply({ id, kind: 'done', plans });
  } catch (error) {
    reply({
      id,
      kind: 'failed',
      problem: error instanceof PlanError ? error.problem : 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
