/** Share of the per-minute budget that background work may not touch. */
const RESERVE = 0.4;
/** How much of its daily share background work may save up and then use in one go. */
const BURST = 0.25;
const DAY_MS = 24 * 3600_000;
/** Google counts days in California. 08:00 UTC is midnight there in winter, 07:00 in summer. */
const DAY_STARTS_MS = 8 * 3600_000;
const dayOf = (now: number) => Math.floor((now - DAY_STARTS_MS) / DAY_MS);

/**
 * Keeps us inside a provider's free limits: a token bucket for requests per
 * minute and a counter for requests per day. Asking first is better than being
 * refused, as refused calls cost time and often count against the limit too.
 *
 * Background work (commentary) has a third limit. It could use up the whole day in one
 * hour, and whoever comes later would see no AI at all. So its daily share arrives
 * little by little, and only a quarter of it can be saved up for a busy moment.
 */
export class Budget {
  private tokens: number;
  private refilledAt: number;
  private day: number;
  private usedToday = 0;
  private blockedUntil = 0;
  private readonly backgroundPerDay: number;
  private savedUp: number;

  constructor(
    private readonly limits: { perMinute: number; perDay: number },
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = limits.perMinute;
    this.backgroundPerDay = limits.perDay * (1 - RESERVE);
    this.savedUp = this.backgroundPerDay * BURST;
    this.refilledAt = now();
    this.day = dayOf(now());
  }

  take(priority: 'interactive' | 'background'): boolean {
    const now = this.now();
    const { perMinute, perDay } = this.limits;
    const today = dayOf(now);
    if (today !== this.day) {
      this.day = today;
      this.usedToday = 0;
    }
    this.tokens = Math.min(perMinute, this.tokens + ((now - this.refilledAt) * perMinute) / 60_000);
    this.savedUp = Math.min(
      this.backgroundPerDay * BURST,
      // The saved part and this together make one day's share, so it lasts until the evening.
      this.savedUp + ((now - this.refilledAt) * this.backgroundPerDay * (1 - BURST)) / DAY_MS,
    );
    this.refilledAt = now;
    const reserve = priority === 'background' ? RESERVE : 0;
    if (now < this.blockedUntil) return false;
    if (this.tokens < 1 + reserve * perMinute || this.usedToday >= perDay * (1 - reserve)) return false;
    if (priority === 'background') {
      if (this.savedUp < 1) return false;
      this.savedUp -= 1;
    }
    this.tokens -= 1;
    this.usedToday += 1;
    return true;
  }

  /** The provider said 429. Leave it alone for as long as it asked. */
  block(ms: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, this.now() + ms);
  }
}
