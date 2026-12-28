import type { LinkPreview, ApiErrorBody, CheckoutResult, DeckProfile, Match, Me, Message, MessagePage, NewMessage, SignInLinkResult, SignInResult, SwipeResult } from '../shared/api';
import type { ProfileInput } from '../shared/profile';

export class RequestError extends Error {
  readonly status: number;
  readonly body: ApiErrorBody;

  constructor(status: number, body: ApiErrorBody) {
    super(body.error);
    this.status = status;
    this.body = body;
  }
}

const UNREACHABLE: ApiErrorBody = { error: 'The connection failed.', next_step: 'Check your connection, then try again.' };

export const toErrorBody = (error: unknown): ApiErrorBody => (error instanceof RequestError ? error.body : UNREACHABLE);

async function request<T>(method: string, path: string, body?: unknown, timeout = 15_000): Promise<T> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    data = await response.json();
  } catch {
    throw new RequestError(0, UNREACHABLE);
  }
  if (!response.ok) throw new RequestError(response.status, { ...UNREACHABLE, ...(data as Partial<ApiErrorBody>) });
  return data as T;
}

export interface Filters {
  region: string;
  rank: string;
  role: string;
}

export type Direction = 'pass' | 'like';

export const api = {
  me: () => request<Me>('GET', '/me'),
  deck: (filters: Filters, limit: number) =>
    request<{ profiles: DeckProfile[] }>('GET', `/deck?${new URLSearchParams({ ...filters, limit: String(limit) })}`),
  swipe: (target_id: string, direction: Direction) => request<SwipeResult>('POST', '/swipe', { target_id, direction }),
  matches: () => request<{ matches: Match[] }>('GET', '/matches'),
  unmatch: (matchId: string) => request<unknown>('DELETE', `/matches/${matchId}`),
  messages: (match_id: string, cursor: { after?: number; before?: number } = {}) => {
    const query = new URLSearchParams({ match_id });
    for (const [name, id] of Object.entries(cursor)) query.set(name, String(id));
    return request<MessagePage>('GET', `/messages?${query}`);
  },
  sendMessage: (message: NewMessage) => request<Message>('POST', '/messages', message, 60_000),
  markRead: (match_id: string, last_id: number) => request<unknown>('POST', '/messages/read', { match_id, last_id }),
  createProfile: (profile: ProfileInput, age_confirmed: boolean, sign_up_token: string) =>
    request<{ me: Me }>('POST', '/profile', { ...profile, age_confirmed, sign_up_token }),
  updateProfile: (profile: ProfileInput) => request<Me>('PUT', '/profile', profile),
  sendSignInLink: (email: string) => request<SignInLinkResult>('POST', '/sign-in-link', { email }),
  previewLink: (token: string) => request<LinkPreview>('POST', '/session', { token, preview: true }),
  signIn: (token: string) => request<SignInResult>('POST', '/session', { token }),
  signOut: (everywhere: boolean) => request<unknown>('DELETE', `/session${everywhere ? '?everywhere=1' : ''}`),
  checkout: () => request<CheckoutResult>('POST', '/battle-pass/checkout', {}),
  billing: () => request<{ url: string }>('POST', '/battle-pass/portal', {}),
};
