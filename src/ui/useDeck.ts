import { useEffect, useRef, useState } from 'preact/hooks';
import type { ApiErrorBody, DeckProfile } from '../../shared/api';
import { api, toErrorBody, type Filters } from '../api';

const PAGE = 10;
const REFILL_AT = 3;

export interface Deck {
  cards: DeckProfile[];
  status: 'loading' | 'ready' | 'empty' | 'error';
  error: ApiErrorBody | null;
  remove: (id: string) => void;
  reload: () => void;
}

/** Loads the deck for the filters and refills it before it runs out. `key` changes force a reload. */
export function useDeck(filters: Filters, key: string | null): Deck {
  const [cards, setCards] = useState<DeckProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState<ApiErrorBody | null>(null);
  const request = useRef(0); // Only the newest request may change the deck.
  const swiped = useRef(new Set<string>());

  async function load(reset: boolean) {
    const id = ++request.current;
    if (reset) {
      swiped.current.clear(); // The server already leaves out saved swipes, and the account may have changed.
      setCards([]);
      setExhausted(false);
    }
    setLoading(true);
    setError(null);
    try {
      const { profiles } = await api.deck(filters, PAGE);
      if (id !== request.current) return;
      setCards((current) => {
        const known = new Set([...swiped.current, ...current.map((card) => card.id)]);
        return [...current, ...profiles.filter((profile) => !known.has(profile.id))];
      });
      setExhausted(profiles.length < PAGE);
    } catch (reason) {
      if (id === request.current) setError(toErrorBody(reason));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (key === null) {
      request.current++; // Signed out: drop any response still on its way.
      setCards([]);
      return;
    }
    void load(true);
  }, [key, filters.region, filters.rank, filters.role]);

  useEffect(() => {
    if (key !== null && cards.length <= REFILL_AT && !loading && !exhausted && !error) void load(false);
  }, [cards.length, loading, exhausted, error]);

  return {
    cards,
    status: cards.length > 0 ? 'ready' : loading || (!exhausted && !error) ? 'loading' : error ? 'error' : 'empty',
    error,
    remove: (id) => {
      swiped.current.add(id);
      setCards((current) => current.filter((card) => card.id !== id));
    },
    reload: () => void load(true),
  };
}
