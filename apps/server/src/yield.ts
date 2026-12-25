const MAX_REST_MS = 400;

/**
 * Rests after a piece of heavy work for as long as the work took. A long download
 * then uses at most half of the processor, and the live match gets the other half.
 * On a host with a tenth of a CPU, one full ball list used to delay the next ball.
 */
export function restAfter(startedAt: number): Promise<void> {
  const worked = performance.now() - startedAt;
  return new Promise((resolve) => setTimeout(resolve, Math.min(worked, MAX_REST_MS)));
}
