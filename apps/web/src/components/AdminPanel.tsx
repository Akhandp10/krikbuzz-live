import type { MatchSummary } from '@krikbuzz/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { postSimulate, type SimulateAction } from '../api.js';
import { useAuth } from '../auth/context.js';

const DONE = { running: 'The match is running.', paused: 'The match is paused.' };

/** Only shown to admins. That is a convenience: the server checks the role on every request. */
export function AdminPanel({ matchId, match }: { matchId: string; match: Pick<MatchSummary, 'status'> | undefined }) {
  const { session, withLogin } = useAuth();
  const client = useQueryClient();
  const control = useMutation({
    mutationFn: ({ action, token }: { action: SimulateAction; token: string }) => postSimulate(matchId, token, action),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: ['match', matchId] }), client.invalidateQueries({ queryKey: ['matches'] })]),
  });
  if (session?.user.role !== 'admin') return null;

  const run = (action: SimulateAction) =>
    withLogin(async (token) => {
      await control.mutateAsync({ action, token }).catch((err: { status?: number }) => {
        if (err.status === 401) throw err; // Reopens the login dialog. Anything else is shown below.
      });
    });
  const demo = matchId === 'demo';
  const buttons: [SimulateAction, string][] = [
    ['start', match?.status === 'completed' ? 'Play again' : 'Start'],
    ['pause', 'Pause'],
    ['resume', 'Resume'],
  ];
  return (
    <section aria-labelledby="admin-title" className="mb-3 shrink-0 rounded-[10px] bg-card px-4 py-2 low:mb-2.5 low:py-0.5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="admin-title" className="mr-auto w-full font-semibold sm:w-auto">
          Simulator
        </h2>
        {demo ? (
          <p className="text-sm text-muted">The demo always runs and cannot be paused.</p>
        ) : (
          buttons.map(([action, label]) => (
            <button
              key={action}
              type="button"
              disabled={control.isPending}
              onClick={() => run(action)}
              className="min-h-11 flex-1 cursor-pointer rounded-md border border-muted px-3 font-semibold disabled:opacity-60 sm:flex-none"
            >
              {label}
            </button>
          ))
        )}
      </div>
      <p role="status" className={`text-sm ${control.isError ? 'text-danger' : 'text-muted'}`}>
        {control.isError ? control.error.message : control.data ? DONE[control.data.status] : ''}
      </p>
    </section>
  );
}
