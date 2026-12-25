/**
 * Allows `limit` hits per key in ANY window of `windowMs`, not per calendar slot:
 * a fixed slot would let through twice the limit around its edge.
 * Kept in memory, which is right for one instance.
 */
export class SlidingWindow {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns 0 if allowed, otherwise the seconds until the next hit is allowed. Refused hits do not count. */
  hit(key: string): number {
    const now = this.now();
    if (this.hits.size > 10_000) this.forgetOld(now);
    const recent = (this.hits.get(key) ?? []).filter((t) => t > now - this.windowMs);
    this.hits.set(key, recent);
    if (recent.length >= this.limit) return Math.ceil((recent[0]! + this.windowMs - now) / 1000);
    recent.push(now);
    return 0;
  }

  private forgetOld(now: number): void {
    for (const [key, times] of this.hits) if (times.at(-1)! <= now - this.windowMs) this.hits.delete(key);
  }
}
