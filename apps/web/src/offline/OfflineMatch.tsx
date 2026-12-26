import { Button } from '../components/Button.js';
import { InningsCard } from '../components/ScorecardPanel.js';
import { savedTime, type SavedMatch } from './saved.js';

/** The last known scorecard. It must never look like the live scoreboard. */
export function OfflineMatch({ saved, onRetry }: { saved: SavedMatch; onRetry: () => void }) {
  const { scoreboard, scorecard } = saved.details;
  return (
    <section aria-labelledby="offline-title" className="rounded-2xl border border-line bg-card" data-testid="offline">
      <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 id="offline-title" className="font-score text-2xl font-bold">
            Saved scorecard
          </h2>
          <p>
            {navigator.onLine ? 'The server cannot be reached.' : 'You are offline.'}{' '}
            <strong>Last updated {savedTime(saved.savedAt)}</strong>
          </p>
        </div>
        <Button onClick={onRetry}>Try again</Button>
      </div>
      {scoreboard && (
        <p className="px-4 py-3 text-muted">
          {scoreboard.result ??
            `At that time: ${scoreboard.battingTeam} ${scoreboard.runs}/${scoreboard.wickets} after ${scoreboard.overs} overs.`}
        </p>
      )}
      {[...scorecard].reverse().map((i) => (
        <InningsCard key={i.innings} innings={i} finished={scoreboard?.result != null} />
      ))}
    </section>
  );
}
