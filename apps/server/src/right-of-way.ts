/**
 * Gives the live match right of way over heavy work (password hashing, long ball lists).
 *
 * On a free host the whole process has a tenth of a CPU. One password hash then takes
 * about half a second in which little else runs, and a ball that falls due meanwhile
 * comes late. So a piece of heavy work first asks for its turn: it waits while a ball is
 * being bowled, and also if a ball falls due before the work would be done.
 *
 * On a fast machine the work takes milliseconds, and so do these waits.
 */
export class RightOfWay {
  private readonly dueAt = new Map<string, number>();
  private readonly bowling = new Set<string>();
  /** How long a piece of each kind of work took lately. */
  private readonly usual = new Map<string, number>();

  constructor(private readonly maxWaitMs = 1_500) {}

  nextBall(matchId: string, dueAt: number): void {
    this.bowling.delete(matchId);
    this.dueAt.set(matchId, dueAt);
  }
  ballStarts(matchId: string): void {
    this.bowling.add(matchId);
  }
  matchStops(matchId: string): void {
    this.bowling.delete(matchId);
    this.dueAt.delete(matchId);
  }

  /** Runs one piece of heavy work when it does not get in the way of a ball. */
  async run<T>(kind: string, work: () => Promise<T>): Promise<T> {
    const giveUpAt = Date.now() + this.maxWaitMs; // Work must never starve, whatever the match does.
    while (Date.now() < giveUpAt && this.inTheWay(this.usual.get(kind) ?? 0)) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const startedAt = Date.now();
    try {
      return await work();
    } finally {
      this.usual.set(kind, (this.usual.get(kind) ?? 0) * 0.5 + (Date.now() - startedAt) * 0.5);
    }
  }

  private inTheWay(takesMs: number): boolean {
    if (this.bowling.size > 0) return true;
    const end = Date.now() + takesMs;
    return [...this.dueAt.values()].some((due) => due <= end);
  }
}

/** One per process: the CPU they share is the process's. */
export const rightOfWay = new RightOfWay();
