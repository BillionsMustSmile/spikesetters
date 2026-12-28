import { parseProfile, type ProfileInput } from '../../shared/profile';
import { sha256 } from '../../server/crypto';
import type { Handler } from '../../server/env';
import { ApiError, json, readJson } from '../../server/http';
import { newSession, sessionCookie } from '../../server/sessions';
import { readMe, readUser, requireUser } from '../../server/users';

function validProfile(body: Record<string, unknown>): ProfileInput {
  const { profile, errors } = parseProfile(body);
  if (Object.keys(errors).length > 0) {
    throw new ApiError(400, 'The profile is not complete.', 'Correct the marked fields.', { fields: errors });
  }
  return profile;
}

const values = (p: ProfileInput) => [
  p.riot_id, p.display_name, p.rank, p.peak_rank, JSON.stringify(p.main_agents), p.server_region, p.role, p.bio, p.avatar_url,
];

function rethrowTakenRiotId(error: unknown): never {
  const message = error instanceof Error ? error.message : '';
  if (/UNIQUE constraint failed/.test(message) && /riot_id/.test(message)) {
    throw new ApiError(409, 'This Riot ID already has a profile.', 'Sign in with the email of that profile, or use another Riot ID.', {
      fields: { riot_id: 'This Riot ID already has a profile.' },
    });
  }
  throw error;
}

/** Creates a profile for the email address that the sign-up token proves, and signs the user in. */
export const onRequestPost: Handler = async ({ request, env, data }) => {
  if (data.user) throw new ApiError(409, 'You already have a profile.', 'Edit it on the Profile page.');
  const db = env.DB;
  const body = await readJson(request);
  const signUp = await db
    .prepare(`SELECT email FROM email_tokens WHERE token_hash = ? AND purpose = 'sign-up' AND expires_at > datetime('now')`)
    .bind(await sha256(typeof body.sign_up_token === 'string' ? body.sign_up_token : ''))
    .first<{ email: string }>();
  if (!signUp) throw new ApiError(401, 'Your email address is not confirmed.', 'Request a new sign-in link.');

  // The profile exists when an earlier response was lost. The token proves the owner, so sign them in.
  const existing = await db.prepare('SELECT user_id FROM accounts WHERE email = ?').bind(signUp.email).first<{ user_id: string }>();
  const id = existing?.user_id ?? crypto.randomUUID();
  const session = await newSession(db, id);
  if (existing) {
    await session.insert.run();
  } else {
    const profile = validProfile(body);
    if (body.age_confirmed !== true) {
      throw new ApiError(400, 'You did not confirm your age.', 'Confirm that you are 18 or older.', {
        fields: { age_confirmed: 'Confirm that you are 18 or older.' },
      });
    }
    await db
      .batch([
        db
          .prepare(
            `INSERT INTO users (id, riot_id, display_name, rank, peak_rank, main_agents, server_region, role, bio, avatar_url)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(id, ...values(profile)),
        db.prepare(`INSERT INTO accounts (user_id, email, age_confirmed_at) VALUES (?, ?, datetime('now'))`).bind(id, signUp.email),
        session.insert,
      ])
      .catch(rethrowTakenRiotId);
  }

  const me = await readMe(env, await readUser(db, id));
  return json({ me }, 201, { 'Set-Cookie': sessionCookie(request, session.token) });
};

export const onRequestPut: Handler = async ({ request, env, data }) => {
  const user = requireUser(data.user);
  const profile = validProfile(await readJson(request));
  await env.DB.prepare(
    `UPDATE users
     SET riot_id = ?, display_name = ?, rank = ?, peak_rank = ?, main_agents = ?, server_region = ?, role = ?, bio = ?, avatar_url = ?
     WHERE id = ?`,
  )
    .bind(...values(profile), user.id)
    .run()
    .catch(rethrowTakenRiotId);
  return json(await readMe(env, await readUser(env.DB, user.id)));
};
