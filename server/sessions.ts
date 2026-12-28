import { randomToken, sha256 } from './crypto';

const COOKIE = 'session';
const SESSION_DAYS = 90;

export function readSessionToken(request: Request): string | null {
  const match = /(?:^|;\s*)session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.get('Cookie') ?? '');
  return match?.[1] ?? null;
}

export function sessionCookie(request: Request, token: string | null): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''; // Safari rejects Secure on http://localhost.
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  return `${COOKIE}=${token ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function newSession(db: D1Database, userId: string): Promise<{ token: string; insert: D1PreparedStatement }> {
  const token = randomToken();
  const insert = db
    .prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`)
    .bind(await sha256(token), userId);
  return { token, insert };
}
