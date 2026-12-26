import { CHAT_MAX, type ChatEntry } from '@krikbuzz/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { getChat, HttpError, postChat } from '../api.js';
import { useAuth } from '../auth/context.js';
import { refetchWhilePolling, useMessages, type Live } from '../live/useLiveFeed.js';
import { Button } from './Button.js';
import { Notice } from './Notice.js';

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** Close enough to the bottom to keep following new messages. */
const NEAR_BOTTOM_PX = 60;

export function ChatPanel({ matchId, live }: { matchId: string; live: Live }) {
  const { session, withLogin } = useAuth();
  const query = useQuery({
    queryKey: ['chat', matchId],
    queryFn: ({ signal }) => getChat(matchId, signal),
    refetchOnMount: 'always',
    refetchInterval: refetchWhilePolling(live, 5_000),
  });
  // Kept apart from the REST list and merged below. Writing them into the query's
  // cache would lose any message that arrives while a request is on its way.
  const [arrived, setArrived] = useState<ChatEntry[]>([]);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const add = (entry: ChatEntry) =>
    setArrived((list) => (list.some((m) => m.id === entry.id) ? list : [...list, entry].slice(-200)));
  useMessages(live.feed, (m) => {
    if (m.type === 'chat') add(m);
    if (m.type === 'chat_removed') setRemoved((ids) => new Set(ids).add(m.id));
  });

  // Chat is not replayed on the socket, so ask again after a connection loss.
  const wasLive = useRef(true);
  const { refetch } = query;
  useEffect(() => {
    if (live.status === 'live' && !wasLive.current) void refetch();
    if (live.status === 'reconnecting') wasLive.current = false;
    if (live.status === 'live') wasLive.current = true;
  }, [live.status, refetch]);

  const messages = [...new Map([...(query.data ?? []), ...arrived].map((m) => [m.id, m])).values()]
    .filter((m) => !removed.has(m.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const newest = messages.at(-1)?.id;

  const list = useRef<HTMLOListElement>(null);
  const [following, setFollowing] = useState(true);
  useLayoutEffect(() => {
    if (following) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [newest, following]);

  // On a phone the match list pushes the message box below the screen, so show it.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Braces matter: new browsers return a Promise here, and React would call it as a cleanup.
    form.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const left = CHAT_MAX - [...draft.trim()].length;

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || left < 0 || sending) return;
    withLogin(async (token) => {
      setSending(true);
      setError(null);
      try {
        add(await postChat(matchId, token, text));
        setDraft(''); // Only now, so a failed message can be corrected or sent again.
        setFollowing(true);
      } catch (err) {
        if (err instanceof HttpError && err.status === 401) throw err; // Reopens the login dialog.
        setError((err as Error).message);
      } finally {
        setSending(false);
      }
    });
  }

  return (
    <section aria-labelledby="chat-title" className="flex h-[max(24rem,calc(100dvh-9rem))] flex-col desk:h-full">
      <h2 id="chat-title" className="px-4 pt-3 pb-2 font-score text-2xl font-semibold lg:px-6 desk:sr-only">
        Fan chat
      </h2>
      <div className="relative min-h-0 flex-1 border-y border-line desk:border-t-0">
        {messages.length > 0 ? (
          <ol
            ref={list}
            data-testid="chat"
            tabIndex={0}
            aria-label="Messages"
            onScroll={(e) => {
              const el = e.currentTarget;
              setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX);
            }}
            className="h-full overflow-y-auto px-4 py-2 [scrollbar-width:thin] focus-visible:-outline-offset-3 lg:px-6"
          >
            {messages.map((m) => (
              <li key={m.id} className="py-1.5">
                <p className="flex items-baseline gap-2 text-sm">
                  <span className={`truncate font-semibold ${m.userId === session?.user.id ? 'underline' : ''}`}>
                    {m.userId === session?.user.id ? 'You' : m.name}
                  </span>
                  <time dateTime={m.createdAt} className="shrink-0 text-muted">
                    {time(m.createdAt)}
                  </time>
                </p>
                {/* React escapes this, so a message can never become markup. */}
                <p className="[overflow-wrap:anywhere]">{m.text}</p>
              </li>
            ))}
          </ol>
        ) : query.isError ? (
          <Notice title="The chat did not load" action="Try again" onAction={() => void query.refetch()} />
        ) : query.isPending ? (
          <div className="grid gap-3 p-4" role="status" aria-label="Loading chat">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="skeleton h-9" />
            ))}
          </div>
        ) : (
          <Notice title="Nobody has said anything yet">Start the conversation.</Notice>
        )}
        {!following && (
          <Button
            onClick={() => setFollowing(true)}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-lg shadow-black/30"
          >
            Latest messages
          </Button>
        )}
      </div>
      <form ref={form} onSubmit={submit} className="p-4 lg:px-6 low:py-2.5">
        {error && (
          <p role="alert" className="pb-2 font-semibold text-danger">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Your message</span>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Say something about the match"
              autoComplete="off"
              aria-describedby="chat-left"
              className="min-h-11 w-full rounded-md border border-muted bg-page px-3 placeholder:text-muted"
            />
          </label>
          <Button type="submit" disabled={sending || left < 0 || !draft.trim()}>
            Send
          </Button>
        </div>
        <p id="chat-left" className={`pt-1 text-sm empty:hidden ${left < 0 ? 'font-semibold text-danger' : 'text-muted'}`}>
          {left > 40 ? '' : left < 0 ? `${-left} characters too long` : `${left} characters left`}
        </p>
      </form>
    </section>
  );
}
