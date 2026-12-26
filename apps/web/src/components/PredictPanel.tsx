import { BUCKETS, type Bucket, type Prediction, type Slot } from '@krikbuzz/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getMyPredictions, HttpError, postPrediction, type MyPredictions } from '../api.js';
import { useAuth } from '../auth/context.js';
import { refetchWhilePolling, useMessages, type Live } from '../live/useLiveFeed.js';
import { Leaderboard } from './Leaderboard.js';

const LABEL: Record<Bucket, string> = { '0-5': '0–5', '6-10': '6–10', '11+': '11+' };
const same = (a: Slot, b: Slot) => a.runNo === b.runNo && a.innings === b.innings && a.over === b.over;

/** When this over locks, in the reader's terms. Only a hint: the server decides. */
function lockHint(slot: Slot, live: Live): string {
  const last = live.balls.at(-1);
  if (!last) return 'Locks with the first ball';
  if (slot.innings !== last.innings || slot.runNo !== last.runNo) {
    return last.score.inningsEnded ? 'Locks with the next ball' : 'Open until this innings ends';
  }
  // An over "3.0" or a finished one has no balls left before the next begins.
  const bowled = Number(last.score.overs.split('.')[1]);
  const left = bowled === 0 && last.legal ? 0 : 6 - bowled;
  return left === 0 ? 'Locks with the next ball' : `Locks in ${left} ${left === 1 ? 'ball' : 'balls'}`;
}

function OpenOver(props: { slot: Slot; live: Live; mine: Prediction | undefined; onPick: (b: Bucket) => void; busy: boolean }) {
  const { slot, mine } = props;
  const nextInnings = slot.over === 1 && slot.innings !== props.live.score?.innings;
  return (
    <fieldset className="px-4 pt-3 pb-4 lg:px-0 low:pt-2 low:pb-2.5" disabled={props.busy || mine !== undefined}>
      <legend className="float-left w-full font-score text-xl font-semibold">
        {nextInnings ? 'Next innings, over 1' : `Over ${slot.over}`}
      </legend>
      <p className="clear-both text-sm text-muted">
        {mine ? `Your pick is in: ${LABEL[mine.bucket]} runs` : `How many runs? ${lockHint(slot, props.live)}`}
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {BUCKETS.map((b) => (
          <button
            key={b}
            type="button"
            aria-pressed={mine?.bucket === b}
            aria-label={`${LABEL[b]} runs in ${nextInnings ? 'over 1 of the next innings' : `over ${slot.over}`}`}
            onClick={() => props.onPick(b)}
            className="min-h-16 cursor-pointer rounded-md border-2 border-muted font-score text-2xl font-semibold hover:border-ink low:min-h-12 disabled:cursor-default disabled:border-line disabled:text-muted aria-pressed:border-marigold aria-pressed:bg-marigold aria-pressed:text-marigold-ink"
          >
            {LABEL[b]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function PastPick({ p, playing }: { p: Prediction; playing: boolean }) {
  const result =
    p.status === 'void' ? 'Never bowled' : p.status === 'open' ? (playing ? 'Being bowled, locked' : 'Waiting') : `${p.overRuns} runs`;
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2 lg:px-0 low:py-1">
      <p>
        <span className="font-semibold">Over {p.over}</span>
        <span className="text-muted">, innings {p.innings}</span>
        <span className="block text-sm text-muted">
          You said {LABEL[p.bucket]} · {result}
        </span>
      </p>
      <p className="font-semibold">{p.points === null ? '–' : `+${p.points}`}</p>
    </li>
  );
}

export function PredictPanel({ matchId, live }: { matchId: string; live: Live }) {
  const { session, withLogin } = useAuth();
  const client = useQueryClient();
  const key = ['predictions', matchId, session?.user.id];
  const mine = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getMyPredictions(matchId, session!.token, signal),
    enabled: session !== null,
    refetchInterval: refetchWhilePolling(live, 10_000),
  });
  useMessages(live.feed, (m) => {
    if (m.type === 'over_result' && session) void client.invalidateQueries({ queryKey: key });
  });

  const pick = useMutation({
    mutationFn: ({ slot, bucket, token }: { slot: Slot; bucket: Bucket; token: string }) =>
      postPrediction(matchId, token, { innings: slot.innings, over: slot.over, bucket }),
    // Also after a refusal: the server knows better than this screen what is locked or taken.
    onSettled: async () => {
      // Right after login the list may still be loading. Its answer can be older than this pick,
      // and invalidating alone would wait for it and keep it. So drop it first.
      await client.cancelQueries({ queryKey: ['predictions', matchId] });
      await client.invalidateQueries({ queryKey: ['predictions', matchId] });
    },
  });
  const onPick = (slot: Slot, bucket: Bucket) =>
    withLogin(async (token) => {
      try {
        await pick.mutateAsync({ slot, bucket, token });
      } catch (err) {
        // Shown below, except an expired login, which reopens the dialog.
        if (err instanceof HttpError && err.status === 401) throw err;
      }
    });

  const data: MyPredictions | undefined = session ? mine.data : undefined;
  const isOpen = (p: Prediction) => live.openOvers.some((s) => same(s, p));
  const settledOrLocked = data?.predictions.filter((p) => !isOpen(p)).slice(0, 8) ?? [];

  return (
    <section aria-labelledby="predict-title" className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-x-9 lg:px-6 lg:pb-4">
      <div>
      <h2 id="predict-title" className="px-4 pt-3 font-score text-2xl font-semibold lg:px-0 low:pt-2">
        Predict the over
      </h2>
      <p className="px-4 text-sm text-muted lg:px-0">10 points for the right range, 3 for the one next to it.</p>
      {pick.error && !(pick.error instanceof HttpError && pick.error.status === 401) && (
        <p role="alert" className="mx-4 mt-2 lg:mx-0 font-semibold text-danger">
          {pick.error.message}
        </p>
      )}
      {live.openOvers.length === 0 ? (
        <p className="px-4 py-6 text-muted lg:px-0">
          {live.status === 'connecting' ? 'Loading…' : 'No over is open right now. The next match opens after the result.'}
        </p>
      ) : (
        <div className="divide-y divide-line">
          {live.openOvers.map((slot) => (
            <OpenOver
              key={`${slot.runNo}.${slot.innings}.${slot.over}`}
              slot={slot}
              live={live}
              mine={data?.predictions.find((p) => same(p, slot))}
              busy={pick.isPending}
              onPick={(bucket) => onPick(slot, bucket)}
            />
          ))}
        </div>
      )}
      </div>
      <div className="min-w-0">
      {session && (
        <div className="border-line pb-2 max-lg:border-t">
          <h3 className="flex justify-between gap-3 px-4 pt-3 font-score text-xl font-semibold lg:px-0 low:pt-2">
            Your picks {data && <span>{data.totals.points} points</span>}
          </h3>
          {mine.isError ? (
            <button type="button" onClick={() => void mine.refetch()} className="min-h-11 cursor-pointer px-4 underline lg:px-0">
              Your picks did not load. Try again
            </button>
          ) : settledOrLocked.length > 0 ? (
            <ul className="divide-y divide-line/60">
              {settledOrLocked.map((p) => (
                <PastPick key={`${p.runNo}.${p.innings}.${p.over}`} p={p} playing={p.status === 'open'} />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-2 text-muted lg:px-0">Results appear here after each over.</p>
          )}
        </div>
      )}
      <Leaderboard matchId={matchId} live={live} />
      </div>
    </section>
  );
}
