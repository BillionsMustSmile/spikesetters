import { useEffect, useRef, useState } from 'preact/hooks';
import type { ApiErrorBody, Match } from '../../shared/api';
import { formatRecent } from '../format';
import { Chat } from '../ui/Chat';
import { AuraTag, Portrait } from '../ui/player';
import { Button, EmptyState, ErrorNotice, Link, Panel } from '../ui/primitives';

function preview({ last_message: last, is_new }: Match): string {
  if (!last) return is_new ? 'New match' : 'No messages yet';
  return `${last.mine ? 'You: ' : ''}${last.body || (last.has_media ? 'Image' : '')}`;
}

export function MatchesView({ matches, error, matchId, onRefresh, onSignedOut }: {
  matches: Match[] | null;
  error: ApiErrorBody | null;
  matchId: string | null;
  onRefresh: () => Promise<boolean>;
  onSignedOut: () => void;
}) {
  const open = matches?.find((match) => match.id === matchId);
  // Leaving a chat puts keyboard focus back on its row.
  const lastOpen = useRef(matchId);
  useEffect(() => {
    if (!matchId && lastOpen.current) document.querySelector<HTMLElement>(`[data-match="${CSS.escape(lastOpen.current)}"]`)?.focus();
    lastOpen.current = matchId;
  }, [matchId]);
  // A new match can be missing from the list on screen. Only a fresh list proves that a match is gone.
  const [missing, setMissing] = useState<string | null>(null);
  useEffect(() => {
    if (!matchId || !matches || open || missing === matchId) return;
    void onRefresh().then((fresh) => fresh && setMissing(matchId));
  }, [matchId, matches]);
  const retry = <Button onClick={() => void onRefresh()}>Try again</Button>;

  return (
    <div class={`matches ${matchId && matches ? 'has-chat' : ''}`}>
      <h1 class="sr-only">Matches</h1>
      <div class="match-list">
        <Panel title="Matches" aside={matches && matches.length > 0 && <span class="rux-body-2 secondary">{matches.length}</span>}>
          {error && <ErrorNotice error={error} action={retry} />}
          {!matches && !error && <p class="loading rux-body-2 secondary" role="status">Loading matches</p>}
          {matches?.length === 0 && (
            <EmptyState title="No matches yet" action={<Link to="/" button="primary">Swipe</Link>}>
              Like a player who likes you to match.
            </EmptyState>
          )}
          {matches && matches.length > 0 && (
            <ul>
              {matches.map((match) => (
                <li key={match.id}>
                  <Link to={`/matches/${match.id}`} class="match-row" data-match={match.id} aria-current={match.id === matchId ? 'page' : undefined}>
                    <Portrait player={match} />
                    <span class="match-text">
                      <span class="match-name">
                        <strong class="rux-body-1-bold">{match.display_name}</strong>
                        <time class="rux-body-3 secondary" dateTime={match.last_message?.created_at ?? match.matched_at}>
                          {formatRecent(match.last_message?.created_at ?? match.matched_at)}
                        </time>
                      </span>
                      <span class="rux-body-3 secondary ellipsis">{match.riot_id} · {match.rank} · {match.region}</span>
                      <span class="match-preview rux-body-2">
                        <span class="ellipsis">{preview(match)}</span>
                        {match.unread > 0 && <span class="badge rux-body-3-bold">{match.unread}<span class="sr-only"> unread</span></span>}
                        {match.unread === 0 && match.is_new && <span class="badge rux-body-3-bold">New</span>}
                      </span>
                    </span>
                    <AuraTag aura={match.aura} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      {matches && (matches.length > 0 || matchId) && (
        <div class="match-chat">
          {open ? (
            <Chat key={open.id} match={open} onRefresh={onRefresh} onSignedOut={onSignedOut} />
          ) : (
            <div class="panel chat chat-placeholder">
              {!matchId ? (
                <EmptyState title="No chat open">Select a match to open its chat.</EmptyState>
              ) : missing === matchId ? (
                <EmptyState title="This match no longer exists" action={<Link to="/matches" button="secondary">View matches</Link>}>
                  Select another match.
                </EmptyState>
              ) : error ? (
                <ErrorNotice error={error} action={retry} />
              ) : (
                <p class="loading rux-body-2 secondary" role="status">Loading the chat</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
