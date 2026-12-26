import type { InningsSummary } from '@krikbuzz/shared';
import { AiTag } from './AiTag.js';

export function SummaryCard({ summary, team }: { summary: InningsSummary; team: string }) {
  return (
    <article className="my-2 rounded-lg bg-raised px-4 py-3">
      <h3 className="flex items-center justify-between gap-3 font-score text-xl font-semibold">
        {team} innings summary
        {summary.source === 'ai' && <AiTag title="This summary was written by AI. Every number comes from the scorecard." />}
      </h3>
      <p className="mt-1 text-[0.9375rem]">{summary.summary}</p>
      <ul className="mt-1.5 list-disc pl-5 text-[0.9375rem] marker:text-picked">
        {summary.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ul>
    </article>
  );
}
