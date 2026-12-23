// Talks to the background worker and hands back promises.
import type { LonLat } from '../core/geo.ts';
import type { Plan, PlanProblem } from '../core/planner.ts';
import type { Reply, Request } from '../worker.ts';

export class PlanFailure extends Error {
  readonly problem: PlanProblem | 'unknown';

  constructor(problem: PlanProblem | 'unknown', message: string) {
    super(message);
    this.problem = problem;
  }
}

interface Waiting {
  resolve: (plans: Plan[]) => void;
  reject: (error: PlanFailure) => void;
  onProgress?: (done: number, total: number) => void;
}

export class PlanClient {
  private readonly worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, Waiting>();
  private nextId = 1;

  constructor() {
    this.worker.onmessage = (event: MessageEvent<Reply>) => {
      const message = event.data;
      const waiting = this.waiting.get(message.id);
      if (!waiting) return;
      if (message.kind === 'progress') {
        waiting.onProgress?.(message.done, message.total);
        return;
      }
      this.waiting.delete(message.id);
      if (message.kind === 'done') waiting.resolve(message.plans);
      else waiting.reject(new PlanFailure(message.problem, message.message));
    };
    this.worker.onerror = (event) => {
      for (const waiting of this.waiting.values()) waiting.reject(new PlanFailure('unknown', event.message || 'The route finder stopped.'));
      this.waiting.clear();
    };
  }

  /** The route for the drawing, where it was drawn. */
  async plan(drawing: LonLat[]): Promise<Plan> {
    return (await this.ask({ kind: 'plan', drawing }))[0];
  }

  /** The best few placements near where it was drawn, best first. */
  betterFits(drawing: LonLat[], onProgress: (done: number, total: number) => void): Promise<Plan[]> {
    return this.ask({ kind: 'fits', drawing }, onProgress);
  }

  private ask(request: Omit<Request, 'id'>, onProgress?: (done: number, total: number) => void): Promise<Plan[]> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject, onProgress });
      this.worker.postMessage({ id, ...request } satisfies Request);
    });
  }
}
