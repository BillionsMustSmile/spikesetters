import type { LinkPreview, SignInResult } from '../../shared/api';
import { randomToken, sha256 } from '../../server/crypto';
import type { Handler } from '../../server/env';
import { ApiError, json, readJson } from '../../server/http';
import { newSession, readSessionToken, sessionCookie } from '../../server/sessions';
import { inboxOf } from '../../shared/email';
import { readMe, readUser } from '../../server/users';

/** Exchanges the token of an opened sign-in link. A new address gets a token to create its profile. */
export const onRequestPost: Handler = async ({ request, env }) => {
  const { token, preview } = await readJson(request);
  const db = env.DB;
  const tokenHash = await sha256(typeof token === 'string' ? token : '');
  const invalid = new ApiError(401, 'This sign-in link has expired or was already used.', 'Request a new link.');

  if (preview === true) {
    // Lets the page name the account first. Otherwise someone could send their own link to sign a victim in to their account.
    const found = await db
      .prepare(
        `SELECT email FROM email_tokens
         WHERE token_hash = ? AND purpose = 'sign-in' AND used_at IS NULL AND expires_at > datetime('now')`,
      )
      .bind(tokenHash)
      .first<LinkPreview>();
    if (!found) throw invalid;
    return json(found);
  }

  // One statement checks and uses the token, so two requests cannot both use it.
  const link = await db
    .prepare(
      `UPDATE email_tokens SET used_at = datetime('now')
       WHERE token_hash = ? AND purpose = 'sign-in' AND used_at IS NULL AND expires_at > datetime('now')
       RETURNING email`,
    )
    .bind(tokenHash)
    .first<{ email: string }>();
  if (!link) throw invalid;

  // The link replaces the session this browser had, which can belong to another account.
  const oldSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(readSessionToken(request) ?? ''));
  const account = await db.prepare('SELECT user_id FROM accounts WHERE email = ?').bind(link.email).first<{ user_id: string }>();
  if (!account) {
    const signUpToken = randomToken();
    await db.batch([
      oldSession,
      db
        .prepare(`INSERT INTO email_tokens (token_hash, email, inbox, purpose, expires_at) VALUES (?, ?, ?, 'sign-up', datetime('now', '+1 day'))`)
        .bind(await sha256(signUpToken), link.email, inboxOf(link.email)),
    ]);
    const result: SignInResult = { me: null, email: link.email, sign_up_token: signUpToken };
    return json(result, 200, { 'Set-Cookie': sessionCookie(request, null) });
  }

  const session = await newSession(db, account.user_id);
  await db.batch([oldSession, db.prepare(`DELETE FROM sessions WHERE expires_at <= datetime('now')`), session.insert]);
  const me = await readMe(env, await readUser(db, account.user_id));
  return json({ me } satisfies SignInResult, 200, { 'Set-Cookie': sessionCookie(request, session.token) });
};

/** Signs out this browser, or every browser with ?everywhere=1. */
export const onRequestDelete: Handler = async ({ request, env, data }) => {
  const db = env.DB;
  const { user } = data;
  if (user) {
    const everywhere = new URL(request.url).searchParams.get('everywhere') === '1';
    await db.batch([
      everywhere
        ? db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id)
        : db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(readSessionToken(request) ?? '')),
      // A sign-up token can reopen the account it created, and another tab may still hold one.
      db.prepare(`DELETE FROM email_tokens WHERE email = ? AND purpose = 'sign-up'`).bind(user.email),
    ]);
  }
  return json({ signed_out: true }, 200, { 'Set-Cookie': sessionCookie(request, null) });
};
