import type { InningsSummary } from '@krikbuzz/shared';
import { AiTag } from './AiTag.js';

export function SummaryCard({ summary, team }: { summary: InningsSummary; team: string }) {
  return (
    <li className="border-y border-line bg-raised px-4 py-4">
      <h3 className="font-score text-xl font-bold">{team} innings summary</h3>
      <p className="mt-1">{summary.summary}</p>
      <ul className="mt-2 list-disc pl-5 marker:text-marigold">
        {summary.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
      {summary.source === 'ai' && (
        <p className="mt-2 text-sm text-muted">
          <AiTag title="This summary was written by AI" /> Every number comes from the scorecard.
        </p>
      )}
    </li>
  );
}
