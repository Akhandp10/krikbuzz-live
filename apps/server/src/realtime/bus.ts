import type { Ball, SideMessage } from '@krikbuzz/shared';

export type BusEvent =
  | { kind: 'ball'; matchId: string; ball: Ball }
  | { kind: 'message'; matchId: string; message: SideMessage };

/**
 * Carries committed events to every hub. Delivery is best effort: the hub finds
 * and repairs missing balls itself, which is what makes Redis pub/sub usable later.
 */
export interface Bus {
  /** Shown in /api/health/details. */
  readonly kind: 'in-process' | 'redis';
  publish(event: BusEvent): void;
  /** Returns an unsubscribe function. */
  subscribe(handler: (event: BusEvent) => void): () => void;
}

export class InProcessBus implements Bus {
  readonly kind = 'in-process';
  private readonly handlers = new Set<(event: BusEvent) => void>();

  publish(event: BusEvent): void {
    for (const handler of this.handlers) handler(event);
  }

  subscribe(handler: (event: BusEvent) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
}
