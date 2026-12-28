import type { Allowance, Me } from '../shared/api';
import { SWIPE_LIMIT } from '../shared/game';
import type { ProfileInput } from '../shared/profile';
import { checkoutMode, type Env } from './env';
import { ApiError } from './http';

/** A users row joined with its account. */
export interface User extends Omit<ProfileInput, 'main_agents'> {
  id: string;
  main_agents: string; // JSON
  battle_pass_active: number;
  battle_pass_expires_at: string | null;
  email: string;
  stripe_customer_id: string | null;
  checkout_session_id: string | null;
}

export function requireUser(user: User | null): User {
  if (!user) throw new ApiError(401, 'You are not signed in.', 'Sign in with your email.');
  return user;
}

export function parseAgents(json: string): string[] {
  try {
    const agents: unknown = JSON.parse(json);
    return Array.isArray(agents) ? agents.map(String) : [];
  } catch {
    return [];
  }
}

export async function findSessionUser(db: D1Database, tokenHash: string): Promise<User | null> {
  const user = await db
    .prepare(
      `SELECT u.*, a.email, a.stripe_customer_id, a.checkout_session_id
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN accounts a ON a.user_id = u.id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
    )
    .bind(tokenHash)
    .first<User>();

  if (user?.battle_pass_active && user.battle_pass_expires_at && Date.parse(user.battle_pass_expires_at) <= Date.now()) {
    // Matching the old expiry keeps this from undoing a renewal that lands at the same time.
    await db
      .prepare('UPDATE users SET battle_pass_active = 0 WHERE id = ? AND battle_pass_expires_at = ?')
      .bind(user.id, user.battle_pass_expires_at)
      .run();
    user.battle_pass_active = 0;
  }
  return user;
}

export interface AllowanceRow {
  used: number;
  frees_at: string;
}

/**
 * The newest swipes of the last 24 hours, at most SWIPE_LIMIT of them. Each row carries the total count.
 * The limit is a rolling window, so the oldest returned row is the one whose expiry gives a swipe back.
 */
export function allowanceStatement(db: D1Database, userId: string): D1PreparedStatement {
  return db
    .prepare(
      `SELECT COUNT(*) OVER () AS used,
              strftime('%Y-%m-%dT%H:%M:%SZ', created_at, '+24 hours', '+1 second') AS frees_at
       FROM swipes
       WHERE swiper_id = ? AND created_at >= datetime('now', '-24 hours')
       ORDER BY created_at DESC
       LIMIT ${SWIPE_LIMIT}`,
    )
    .bind(userId);
}

export function toAllowance(user: User, rows: AllowanceRow[]): Allowance {
  const active = user.battle_pass_active === 1;
  const used = rows[0]?.used ?? 0;
  return {
    battle_pass_active: active,
    battle_pass_expires_at: active ? user.battle_pass_expires_at : null,
    swipes_used_24h: used,
    swipes_remaining: active ? null : Math.max(0, SWIPE_LIMIT - used),
    reset_at: active ? null : (rows.at(-1)?.frees_at ?? null),
  };
}

export async function readMe(env: Env, user: User): Promise<Me> {
  const { results } = await allowanceStatement(env.DB, user.id).all<AllowanceRow>();
  const mode = checkoutMode(env);
  return {
    id: user.id,
    email: user.email,
    riot_id: user.riot_id,
    display_name: user.display_name,
    rank: user.rank,
    peak_rank: user.peak_rank,
    main_agents: parseAgents(user.main_agents),
    server_region: user.server_region,
    role: user.role,
    bio: user.bio,
    avatar_url: user.avatar_url,
    ...toAllowance(user, results),
    checkout_mode: mode,
    can_manage_billing: mode === 'stripe' && Boolean(user.stripe_customer_id),
  };
}

export async function readUser(db: D1Database, id: string): Promise<User> {
  const user = await db
    .prepare('SELECT u.*, a.email, a.stripe_customer_id, a.checkout_session_id FROM users u JOIN accounts a ON a.user_id = u.id WHERE u.id = ?')
    .bind(id)
    .first<User>();
  return requireUser(user);
}
