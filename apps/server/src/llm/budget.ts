/** Share of the per-minute budget that background work may not touch. */
const RESERVE = 0.4;
const DAY_MS = 24 * 3600_000;

/**
 * Keeps us inside a provider's free limits: a token bucket for requests per
 * minute and a counter for requests per day. Asking first is better than being
 * refused, as refused calls cost time and often count against the limit too.
 */
export class Budget {
  private tokens: number;
  private refilledAt: number;
  private day: number;
  private usedToday = 0;
  private blockedUntil = 0;

  constructor(
    private readonly limits: { perMinute: number; perDay: number },
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = limits.perMinute;
    this.refilledAt = now();
    this.day = Math.floor(now() / DAY_MS);
  }

  take(priority: 'interactive' | 'background'): boolean {
    const now = this.now();
    const { perMinute, perDay } = this.limits;
    const today = Math.floor(now / DAY_MS);
    if (today !== this.day) {
      this.day = today;
      this.usedToday = 0;
    }
    this.tokens = Math.min(perMinute, this.tokens + ((now - this.refilledAt) * perMinute) / 60_000);
    this.refilledAt = now;
    const reserve = priority === 'background' ? RESERVE : 0;
    if (now < this.blockedUntil) return false;
    if (this.tokens < 1 + reserve * perMinute || this.usedToday >= perDay * (1 - reserve)) return false;
    this.tokens -= 1;
    this.usedToday += 1;
    return true;
  }

  /** The provider said 429. Leave it alone for as long as it asked. */
  block(ms: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, this.now() + ms);
  }
}
