import { ASK_MAX } from '@krikbuzz/shared';
import { useState, type FormEvent } from 'react';
import { HttpError, postQuestion, type AskAnswer } from '../api.js';
import { useAuth } from '../auth/context.js';
import { Button } from './Button.js';

const EXAMPLES = ['Who is the top scorer?', 'Kitne run chahiye?', 'Which over had the most runs?', 'What happened in the last 6 balls?'];

interface Entry {
  id: number;
  question: string;
  reply: AskAnswer | { error: string } | null;
}

/** "ballsLeft" becomes "balls left". */
const label = (key: string) => key.replace(/([A-Z])/g, ' $1').toLowerCase();

/** The simple values behind an answer. Lists are already spelled out in the sentence. */
function Facts({ facts }: { facts: Record<string, unknown> }) {
  const shown = Object.entries(facts).filter(
    ([key, value]) => key !== 'function' && (typeof value === 'string' || typeof value === 'number'),
  );
  if (shown.length === 0) return null;
  return (
    <details className="mt-1 text-sm text-muted">
      <summary className="min-h-8 cursor-pointer content-center">Where this comes from</summary>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 pb-1">
        {shown.map(([key, value]) => (
          <div key={key} className="contents">
            <dt>{label(key)}</dt>
            <dd className="font-semibold text-ink">{String(value)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function AskPanel({ matchId }: { matchId: string }) {
  const { session } = useAuth();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const busy = entries[0]?.reply === null;

  async function ask(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    const id = Date.now();
    setDraft('');
    setEntries((list) => [{ id, question, reply: null }, ...list].slice(0, 20));
    let reply: Entry['reply'];
    try {
      reply = await postQuestion(matchId, question, session?.token);
    } catch (err) {
      reply = { error: err instanceof HttpError ? err.message : 'Something went wrong. Please try again.' };
    }
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, reply } : e)));
  }

  return (
    <section aria-labelledby="ask-title" className="pb-4">
      <h2 id="ask-title" className="px-4 pt-4 font-score text-2xl font-bold">
        Ask the match
      </h2>
      <p className="px-4 text-sm text-muted">In English or Hinglish. Answers come only from this match’s data.</p>
      <form
        className="flex gap-2 px-4 pt-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void ask(draft);
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">Your question</span>
          <input
            value={draft}
            maxLength={ASK_MAX}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask about runs, wickets, overs"
            autoComplete="off"
            className="min-h-11 w-full rounded-md border border-muted bg-page px-3 placeholder:text-muted"
          />
        </label>
        <Button type="submit" disabled={busy || !draft.trim()}>
          Ask
        </Button>
      </form>
      <div className="flex flex-wrap gap-2 px-4 pt-3">
        {EXAMPLES.map((q) => (
          <button
            key={q}
            type="button"
            disabled={busy}
            onClick={() => void ask(q)}
            className="min-h-11 cursor-pointer rounded-full border border-muted px-4 text-sm disabled:opacity-60"
          >
            {q}
          </button>
        ))}
      </div>
      <ol className="mt-4 divide-y divide-line border-t border-line" data-testid="answers" aria-live="polite">
        {entries.map(({ id, question, reply }) => (
          <li key={id} className="px-4 py-3">
            <p className="text-sm text-muted [overflow-wrap:anywhere]">{question}</p>
            {reply === null ? (
              <p className="skeleton mt-2 h-5 w-3/5">
                <span className="sr-only">Looking it up</span>
              </p>
            ) : 'error' in reply ? (
              <p className="mt-0.5 font-semibold text-danger">{reply.error}</p>
            ) : (
              <>
                <p className="mt-0.5 font-semibold">{reply.answer}</p>
                {reply.facts && <Facts facts={reply.facts} />}
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
