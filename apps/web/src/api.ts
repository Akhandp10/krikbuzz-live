import type { Ball, MatchSummary, Score, Scorecard } from '@krikbuzz/shared';

export interface MatchDetails {
  match: Omit<MatchSummary, 'score'>;
  scoreboard: Score | null;
  scorecard: Scorecard;
  latestSeq: number;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  // A phone on a bad network can leave a request hanging forever.
  const timeout = AbortSignal.timeout(15_000);
  const res = await fetch(path, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) throw new HttpError(res.status, body?.error?.message ?? 'The server could not answer.');
  return body as T;
}

const matchPath = (id: string) => `/api/matches/${encodeURIComponent(id)}`;

export const getMatches = (signal?: AbortSignal) =>
  get<{ matches: MatchSummary[] }>('/api/matches', signal).then((r) => r.matches);
export const getMatchDetails = (id: string, signal?: AbortSignal) => get<MatchDetails>(matchPath(id), signal);
export const getBalls = (id: string, since: number, signal?: AbortSignal) =>
  get<{ balls: Ball[] }>(`${matchPath(id)}/balls?since=${since}`, signal).then((r) => r.balls);
