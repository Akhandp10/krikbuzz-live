import { ASK_MAX, suggestQuestions } from '@krikbuzz/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { HttpError, postQuestion, type AskAnswer } from '../api.js';
import { useAuth } from '../auth/context.js';
import type { LiveSnapshot } from '../live/feed.js';
import { Button } from './Button.js';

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

export function AskPanel({ matchId, live }: { matchId: string; live: LiveSnapshot }) {
  const { session } = useAuth();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState('');
  const newest = entries.at(-1);
  const busy = newest?.reply === null;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [entries]);

  async function ask(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    const id = Date.now();
    setDraft('');
    setEntries((all) => [...all, { id, question, reply: null }].slice(-20));
    let reply: Entry['reply'];
    try {
      reply = await postQuestion(matchId, question, session?.token);
    } catch (err) {
      reply = { error: err instanceof HttpError ? err.message : 'Something went wrong. Please try again.' };
    }
    setEntries((all) => all.map((e) => (e.id === id ? { ...e, reply } : e)));
  }

  return (
    <section aria-labelledby="ask-title" className="flex h-[max(26rem,calc(100dvh-9rem))] flex-col desk:h-full">
      <h2 id="ask-title" className="px-4 pt-3 font-score text-2xl font-semibold lg:px-6 desk:sr-only">
        Ask the match
      </h2>
      <p className="px-4 pb-3 text-sm text-muted lg:px-6 desk:pt-3 low:py-2">In English or Hinglish. Answers come only from this match’s data.</p>
      <div
        ref={list}
        tabIndex={0}
        role="region"
        aria-label="Questions and answers"
        className="min-h-0 flex-1 overflow-y-auto border-y border-line px-4 py-3 [scrollbar-width:thin] focus-visible:-outline-offset-3 lg:px-6"
      >
        {entries.length === 0 && (
          <p className="py-6 text-center text-muted">
            Ask about runs, wickets, overs or players, or pick a question below.
          </p>
        )}
        <ol data-testid="answers" aria-live="polite" className="grid gap-4">
          {entries.map(({ id, question, reply }) => (
            <li key={id} className="grid animate-enter gap-1.5">
              <p className="ml-auto max-w-[85%] rounded-lg rounded-br-sm bg-marigold px-3.5 py-2 [overflow-wrap:anywhere] text-marigold-ink">
                <span className="sr-only">You asked: </span>
                {question}
              </p>
              <div className="mr-auto max-w-[92%] rounded-lg rounded-bl-sm bg-raised px-3.5 py-2">
                {reply === null ? (
                  <p className="text-muted">Looking it up…</p>
                ) : 'error' in reply ? (
                  <p className="font-semibold text-danger">{reply.error}</p>
                ) : (
                  <>
                    <p>{reply.answer}</p>
                    {reply.facts && <Facts facts={reply.facts} />}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div
        role="group"
        aria-label="Suggested questions"
        className="flex gap-2 overflow-x-auto px-4 pt-3 [scrollbar-width:none] lg:px-6 low:pt-2"
      >
        {suggestQuestions(live.score).map((q) => (
          <button
            key={q}
            type="button"
            disabled={busy}
            onClick={() => void ask(q)}
            className="min-h-11 shrink-0 cursor-pointer rounded-md bg-raised px-3.5 text-sm whitespace-nowrap focus-visible:-outline-offset-2 desk:min-h-9 disabled:opacity-60"
          >
            {q}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2 p-4 lg:px-6 low:py-2.5"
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
            placeholder="Your question"
            autoComplete="off"
            className="min-h-11 w-full rounded-md border border-muted bg-page px-3 placeholder:text-muted"
          />
        </label>
        <Button type="submit" disabled={busy || !draft.trim()}>
          Ask
        </Button>
      </form>
    </section>
  );
}
