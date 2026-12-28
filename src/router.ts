import { useEffect, useState } from 'preact/hooks';

export const PATHS = { '/': 'Swipe', '/matches': 'Matches', '/profile': 'Profile', '/battle-pass': 'Battle Pass' } as const;
export type Path = keyof typeof PATHS;

const listeners = new Set<() => void>();
export interface Route {
  path: Path;
  /** Set on /matches/<id>, where the chat with that match is open. */
  matchId: string | null;
  /** Set on /sign-in#<token>, the address in the sign-in email. */
  signInToken: string | null;
}

function currentRoute(): Route {
  const [, first = '', matchId = null] = location.pathname.split('/');
  const path = `/${first}`;
  return {
    path: path in PATHS ? (path as Path) : '/',
    matchId: path === '/matches' ? matchId || null : null,
    signInToken: path === '/sign-in' ? location.hash.slice(1) || null : null,
  };
}

export function navigate(to: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  listeners.forEach((listener) => listener());
}

export function useRoute(): Route {
  const [route, setRoute] = useState(currentRoute);
  const { path } = route;
  useEffect(() => {
    const update = () => setRoute(currentRoute());
    listeners.add(update);
    addEventListener('popstate', update);
    addEventListener('hashchange', update);
    return () => {
      listeners.delete(update);
      removeEventListener('popstate', update);
      removeEventListener('hashchange', update);
    };
  }, []);
  useEffect(() => {
    document.title = `${PATHS[path]} | SpikeSetters`;
    scrollTo(0, 0);
  }, [path]);
  return route;
}
