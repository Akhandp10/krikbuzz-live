import type {
  AuthResponse,
  Ball,
  Bucket,
  ChatEntry,
  InningsSummary,
  LeaderboardRow,
  MatchSummary,
  Prediction,
  Score,
  Scorecard,
  Slot,
} from '@krikbuzz/shared';

export interface MatchDetails {
  match: Omit<MatchSummary, 'score'>;
  scoreboard: Score | null;
  scorecard: Scorecard;
  predictionWindow: Slot[];
  summaries: InningsSummary[];
  latestSeq: number;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = 'UNKNOWN',
  ) {
    super(message);
  }
}

interface Options {
  signal?: AbortSignal;
  token?: string;
  /** Makes it a POST. */
  body?: unknown;
}

async function request<T>(path: string, { signal, token, body }: Options = {}): Promise<T> {
  // A phone on a bad network can leave a request hanging forever.
  const timeout = AbortSignal.timeout(15_000);
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new HttpError(0, 'No connection. Please try again.', 'NETWORK');
  }
  const json = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (!res.ok) throw new HttpError(res.status, json?.error?.message ?? 'The server could not answer.', json?.error?.code);
  return json as T;
}
const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });

const matchPath = (id: string) => `/api/matches/${encodeURIComponent(id)}`;

export const getMatches = (signal?: AbortSignal) =>
  get<{ matches: MatchSummary[] }>('/api/matches', signal).then((r) => r.matches);
export const getMatchDetails = (id: string, signal?: AbortSignal) => get<MatchDetails>(matchPath(id), signal);
export const getBalls = (id: string, since: number, signal?: AbortSignal) =>
  get<{ balls: Ball[] }>(`${matchPath(id)}/balls?since=${since}`, signal).then((r) => r.balls);

export const signup = (body: { name: string; email: string; password: string }) =>
  request<AuthResponse>('/api/auth/signup', { body });
export const login = (body: { email: string; password: string }) => request<AuthResponse>('/api/auth/login', { body });

export interface MyPredictions {
  predictions: Prediction[];
  totals: { points: number; correct: number; played: number };
}
export const getMyPredictions = (id: string, token: string, signal?: AbortSignal) =>
  request<MyPredictions>(`${matchPath(id)}/predictions/me`, { token, signal });
export const postPrediction = (id: string, token: string, body: { innings: number; over: number; bucket: Bucket }) =>
  request<{ prediction: Prediction }>(`${matchPath(id)}/predictions`, { token, body });
export const getLeaderboard = (id: string, scope: 'match' | 'run', signal?: AbortSignal) =>
  get<{ leaderboard: LeaderboardRow[] }>(`${matchPath(id)}/leaderboard?scope=${scope}`, signal).then((r) => r.leaderboard);

export const getChat = (id: string, signal?: AbortSignal) =>
  get<{ messages: ChatEntry[] }>(`${matchPath(id)}/chat`, signal).then((r) => r.messages);
export const postChat = (id: string, token: string, text: string) =>
  request<{ message: ChatEntry }>(`${matchPath(id)}/chat`, { token, body: { text } }).then((r) => r.message);

export interface AskAnswer {
  answer: string;
  /** The stored data the answer was made from. Null when it could not be answered. */
  facts: Record<string, unknown> | null;
}
export const postQuestion = (id: string, question: string, token?: string) =>
  request<AskAnswer>(`${matchPath(id)}/ask`, { token, body: { question } });

export type SimulateAction = 'start' | 'pause' | 'resume';
export const postSimulate = (id: string, token: string, action: SimulateAction) =>
  request<{ status: 'running' | 'paused' }>(`${matchPath(id)}/simulate`, { token, body: { action } });
