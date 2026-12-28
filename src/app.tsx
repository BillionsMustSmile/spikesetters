import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { ApiErrorBody, DeckProfile, Match, Me, SwipeResult } from '../shared/api';
import { api, RequestError, toErrorBody, type Direction, type Filters } from './api';
import { navigate, PATHS, useRoute, type Path } from './router';
import { Button, CopyButton, Dialog, ErrorNotice, Link, Logo, StatusSymbol } from './ui/primitives';
import { useDeck } from './ui/useDeck';
import { BattlePassView, type CheckoutState } from './views/BattlePass';
import { MatchesView } from './views/Matches';
import { ProfileView } from './views/Profile';
import { OpenLinkView, WelcomeView } from './views/Welcome';
import { SwipeView } from './views/Swipe';

const MATCHES_POLL_MS = 30_000;
const UNLOCK_RETRY_MS = 10_000;
const CONFIRM_POLL_MS = 2000;
const CONFIRM_TRIES = 15;
const PAID_KEY = 'payment-unconfirmed'; // Survives a reload, so the page does not offer the Battle Pass again.
const NO_FILTERS: Filters = { region: '', rank: '', role: '' };

export function App() {
  const { path, matchId, signInToken } = useRoute();
  const [me, setMe] = useState<Me | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'signed-out' | 'error'>('loading');
  const [error, setError] = useState<ApiErrorBody | null>(null);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [matchesError, setMatchesError] = useState<ApiErrorBody | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [newMatch, setNewMatch] = useState<SwipeResult['match']>(null);
  const pendingMatch = useRef<SwipeResult['match']>(null); // Shown once the card has left the screen.
  // Set from the address Stripe sends the user back to. It lives here so that it survives a change of page.
  const [checkout, setCheckout] = useState<CheckoutState>(() => {
    const result = new URLSearchParams(location.search).get('checkout');
    if (result === 'cancelled') return 'cancelled';
    return result === 'success' || sessionStorage.getItem(PAID_KEY) ? 'confirming' : null;
  });
  const matchesRequest = useRef(0); // Only the newest request may change the list.
  const changes = useRef(0); // Counts local changes to `me`, so a slower refresh cannot undo them.

  // Aura depends on these fields, so a change to any of them reloads the deck.
  const deckKey = me && [me.id, me.rank, me.peak_rank, me.server_region, me.role, ...me.main_agents].join('|');
  const deck = useDeck(filters, deckKey);

  const updateMe = useCallback((next: Me) => {
    changes.current++;
    setMe(next);
    setStatus('ready');
  }, []);

  const signedOut = useCallback(() => {
    changes.current++;
    matchesRequest.current++;
    setMe(null);
    setMatches(null);
    setNewMatch(null);
    setFilters(NO_FILTERS);
    setCheckout(null);
    setStatus('signed-out');
  }, []);

  const refreshMe = useCallback(async () => {
    const started = changes.current;
    try {
      const next = await api.me();
      if (started === changes.current) updateMe(next);
      return next;
    } catch (reason) {
      if (started !== changes.current) return null;
      if (reason instanceof RequestError && reason.status === 401) signedOut();
      else {
        setError(toErrorBody(reason));
        setStatus((current) => (current === 'loading' ? 'error' : current));
      }
      return null;
    }
  }, []);

  /** Resolves to true when the list on screen is this fresh one. */
  const refreshMatches = useCallback(async () => {
    const id = ++matchesRequest.current;
    try {
      const next = (await api.matches()).matches;
      if (id !== matchesRequest.current) return false;
      setMatches(next);
      setMatchesError(null);
      return true;
    } catch (reason) {
      if (id !== matchesRequest.current) return false;
      if (reason instanceof RequestError && reason.status === 401) signedOut();
      else setMatchesError(toErrorBody(reason));
      return false;
    }
  }, []);

  useEffect(() => void refreshMe(), []);

  // Other players create matches and messages, so the list refreshes while the page is visible.
  useEffect(() => {
    setMatches(null);
    if (!me) return;
    void refreshMatches();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      void refreshMatches();
    };
    const onVisible = () => {
      refresh();
      if (document.visibilityState === 'visible') void refreshMe();
    };
    const timer = setInterval(refresh, MATCHES_POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [me?.id]);

  // The sign-in link often opens in another tab. This tab notices when the user returns to it.
  useEffect(() => {
    if (status !== 'signed-out') return;
    const onVisible = () => document.visibilityState === 'visible' && void refreshMe();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [status]);

  // Unlock swiping as soon as a swipe comes back. The clock here can be fast, so it asks until the server agrees.
  useEffect(() => {
    if (me?.swipes_remaining !== 0 || !me.reset_at) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const check = async () => {
      await refreshMe();
      if (!stopped) timer = setTimeout(check, UNLOCK_RETRY_MS);
    };
    timer = setTimeout(check, Math.max(1000, Date.parse(me.reset_at) - Date.now() + 500));
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [me?.swipes_remaining, me?.reset_at]);

  // Stripe confirms a payment through the webhook, which can arrive after the user does.
  const active = me?.battle_pass_active ?? false;
  useEffect(() => {
    if (location.search) navigate(location.pathname, true); // A reload must not repeat the notice.
  }, []);
  useEffect(() => {
    if (checkout === 'confirming') sessionStorage.setItem(PAID_KEY, '1');
    if (checkout === null) sessionStorage.removeItem(PAID_KEY);
    if (!checkout || !me) return;
    if (active) return setCheckout(null);
    if (checkout !== 'confirming') return;
    let tries = 0;
    const timer = setInterval(() => {
      if (++tries > CONFIRM_TRIES) setCheckout('slow');
      else void refreshMe();
    }, CONFIRM_POLL_MS);
    return () => clearInterval(timer);
  }, [checkout, active, me?.id]);

  async function swipe(card: DeckProfile, direction: Direction) {
    try {
      const { matched, match, ...allowance } = await api.swipe(card.id, direction);
      changes.current++;
      setMe((current) => current && { ...current, ...allowance });
      if (matched) {
        pendingMatch.current = match;
        void refreshMatches();
      }
    } catch (reason) {
      if (reason instanceof RequestError && reason.status === 401) signedOut();
      if (reason instanceof RequestError && reason.status === 429) {
        const { reset_at = null } = reason.body;
        changes.current++;
        setMe((current) => current && { ...current, battle_pass_active: false, battle_pass_expires_at: null, swipes_remaining: 0, reset_at });
      }
      throw reason;
    }
  }

  function swiped(card: DeckProfile) {
    deck.remove(card.id);
    setNewMatch(pendingMatch.current);
    pendingMatch.current = null;
  }

  if (signInToken) {
    return (
      <main class="page page-narrow">
        <OpenLinkView
          key={signInToken}
          token={signInToken}
          currentEmail={me?.email}
          onSignedIn={(next) => {
            navigate('/', true);
            updateMe(next);
          }}
          onNewAddress={() => {
            navigate('/', true);
            signedOut();
          }}
        />
      </main>
    );
  }

  if (status !== 'ready' || !me) {
    return (
      <main class="page page-narrow">
        {status === 'loading' && <p class="loading rux-body-2 secondary" role="status">Loading your profile</p>}
        {status === 'error' && error && (
          <ErrorNotice error={error} action={<Button onClick={() => { setStatus('loading'); void refreshMe(); }}>Try again</Button>} />
        )}
        {status === 'signed-out' && (
          <WelcomeView
            onSignedIn={(next) => {
              navigate('/', true);
              updateMe(next);
            }}
          />
        )}
      </main>
    );
  }

  const attention = (matches ?? []).filter((match) => match.is_new || match.unread > 0).length;

  return (
    <>
      <header class="app-header">
        <span class="brand rux-heading-6"><Logo />SpikeSetters</span>
        <nav class="tabs" aria-label="Main">
          {(Object.keys(PATHS) as Path[]).map((to) => (
            <Link key={to} to={to} class="tab rux-control-body-1" aria-current={path === to ? 'page' : undefined}>
              {PATHS[to]}
              {to === '/battle-pass' && active && (
                <span class="tab-status"><StatusSymbol status="normal" /><span class="sr-only"> active</span></span>
              )}
              {to === '/matches' && attention > 0 && (
                <span class="badge rux-body-3-bold">{attention}<span class="sr-only"> new</span></span>
              )}
            </Link>
          ))}
        </nav>
        <span class="header-status rux-body-2">
          <StatusSymbol status={me.battle_pass_active ? 'normal' : 'off'} />
          {me.battle_pass_active ? 'Battle Pass active' : 'Free account'}
        </span>
      </header>
      <main class={`page page-${path === '/' ? 'swipe' : path.slice(1)}`}>
        {path === '/' && <SwipeView me={me} deck={deck} filters={filters} onFilters={setFilters} onSwipe={swipe} onSwiped={swiped} />}
        {path === '/matches' && (
          <MatchesView matches={matches} error={matchesError} matchId={matchId} onRefresh={refreshMatches} onSignedOut={signedOut} />
        )}
        {path === '/profile' && <ProfileView me={me} onSaved={updateMe} onSignedOut={signedOut} />}
        {path === '/battle-pass' && (
          <BattlePassView
            me={me}
            checkout={checkout}
            onCheckout={setCheckout}
            onActivated={(battle_pass_expires_at) =>
              updateMe({ ...me, battle_pass_active: true, battle_pass_expires_at, swipes_remaining: null, reset_at: null })
            }
          />
        )}
      </main>
      {newMatch && (
        <Dialog
          title={`You matched with ${newMatch.display_name}`}
          onClose={() => setNewMatch(null)}
          actions={
            <>
              <Button onClick={() => setNewMatch(null)}>Keep swiping</Button>
              <Link to={`/matches/${newMatch.id}`} button="primary" onClick={() => setNewMatch(null)}>Send a message</Link>
            </>
          }
        >
          <p class="secondary">Riot ID</p>
          <div class="code-row">
            <strong class="rux-body-1-bold code">{newMatch.riot_id}</strong>
            <CopyButton value={newMatch.riot_id} label="Copy" />
          </div>
        </Dialog>
      )}
    </>
  );
}
