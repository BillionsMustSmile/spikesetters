import { useState } from 'preact/hooks';
import type { ApiErrorBody, DeckProfile, Me } from '../../shared/api';
import { REGIONS, ROLES, SWIPE_LIMIT, TIERS } from '../../shared/game';
import { RequestError, toErrorBody, type Direction, type Filters } from '../api';
import { count, formatReset } from '../format';
import { Button, EmptyState, ErrorNotice, Link, Notice, SelectField, StatusSymbol } from '../ui/primitives';
import { SwipeDeck } from '../ui/SwipeDeck';
import type { Deck } from '../ui/useDeck';

const LOW = 5;

/** The swipe allowance, shown beside the buttons that spend it. */
function Allowance({ me }: { me: Me }) {
  if (me.swipes_remaining === null) {
    return (
      <p class="allowance rux-body-2">
        <StatusSymbol status="normal" />Battle Pass active. Swipes are unlimited.
      </p>
    );
  }
  const left = me.swipes_remaining;
  if (left === 0) {
    return (
      <Notice status="critical" title="Daily limit reached." action={<Link to="/battle-pass" button="primary">Upgrade</Link>}>
        Your next swipe unlocks {me.reset_at ? formatReset(me.reset_at) : 'within 24 hours'}. Wait until then, or upgrade to the Battle Pass.
      </Notice>
    );
  }
  return (
    <div class="allowance rux-body-2">
      <StatusSymbol status={left <= LOW ? 'caution' : 'normal'} />
      <span>{left} of {count(SWIPE_LIMIT, 'swipe')} left</span>
      <span class={`meter ${left <= LOW ? 'is-low' : ''}`} aria-hidden="true">
        {Array.from({ length: SWIPE_LIMIT }, (_, i) => <i key={i} class={i < left ? 'is-on' : ''} />)}
      </span>
    </div>
  );
}

export function SwipeView({ me, deck, filters, onFilters, onSwipe, onSwiped }: {
  me: Me;
  deck: Deck;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  onSwipe: (card: DeckProfile, direction: Direction) => Promise<void>;
  onSwiped: (card: DeckProfile) => void;
}) {
  const [error, setError] = useState<ApiErrorBody | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const filtered = Boolean(filters.region || filters.rank || filters.role);
  const reset = () => {
    onFilters({ region: '', rank: '', role: '' });
    document.querySelector<HTMLElement>('.filters select')?.focus(); // The pressed button is about to disappear.
  };
  const set = (patch: Partial<Filters>) => onFilters({ ...filters, ...patch });

  async function save(card: DeckProfile, direction: Direction) {
    setError(null);
    try {
      await onSwipe(card, direction);
      const next = deck.cards[1];
      setAnnouncement(
        `${direction === 'like' ? 'Liked' : 'Passed'} ${card.display_name}.${next ? ` Next player: ${next.display_name}, ${next.rank}.` : ''}`,
      );
    } catch (reason) {
      const status = reason instanceof RequestError ? reason.status : 0;
      if (status === 429) throw reason; // The limit notice explains it.
      setError(toErrorBody(reason));
      if (status !== 404 && status !== 409) throw reason;
      // The player is gone or already swiped, so the card leaves the deck.
    }
  }

  return (
    <>
      <h1 class="sr-only">Swipe</h1>
      <section class="filters" aria-label="Filters">
        <SelectField label="Region" empty="Any" options={REGIONS} value={filters.region} onValue={(region) => set({ region })} />
        <SelectField label="Rank" empty="Any" options={TIERS} value={filters.rank} onValue={(rank) => set({ rank })} />
        <SelectField label="Role" empty="Any" options={ROLES} value={filters.role} onValue={(role) => set({ role })} />
        {filtered && <Button variant="borderless" class="reset-filters" onClick={reset}>Reset filters</Button>}
      </section>

      {deck.status === 'ready' && (
        <SwipeDeck cards={deck.cards} locked={me.swipes_remaining === 0} onSwipe={save} onSwiped={onSwiped} />
      )}
      {deck.status === 'loading' && <div class="stage stage-message" role="status"><p class="loading rux-body-2 secondary">Loading players</p></div>}
      {deck.status === 'error' && deck.error && (
        <div class="stage stage-message">
          <ErrorNotice error={deck.error} action={<Button onClick={deck.reload}>Try again</Button>} />
        </div>
      )}
      {deck.status === 'empty' && (
        <div class="stage stage-message">
          {filtered ? (
            <EmptyState title="No players fit these filters" action={<Button variant="primary" onClick={reset}>Reset filters</Button>}>
              Reset the filters to see more players.
            </EmptyState>
          ) : (
            <EmptyState title="No new players" action={<Button variant="primary" onClick={deck.reload}>Check again</Button>}>
              Check again later for new players.
            </EmptyState>
          )}
        </div>
      )}

      {error && <ErrorNotice error={error} />}
      <Allowance me={me} />
      <p class="sr-only" aria-live="polite">{announcement}</p>
    </>
  );
}
