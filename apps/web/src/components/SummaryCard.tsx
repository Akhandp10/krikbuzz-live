import type { InningsSummary } from '@krikbuzz/shared';

export function SummaryCard({ summary, team }: { summary: InningsSummary; team: string }) {
  return (
    <li className="bg-board px-4 py-4 text-board-ink">
      <h3 className="font-score text-xl font-bold">{team} innings summary</h3>
      <p className="mt-1">{summary.summary}</p>
      <ul className="mt-2 list-disc pl-5 marker:text-marigold">
        {summary.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
      {summary.source === 'ai' && (
        <p className="mt-2 text-sm text-board-muted">Written by AI. Every number comes from the scorecard.</p>
      )}
    </li>
  );
}
