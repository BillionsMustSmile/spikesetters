import type { SwipeResult } from '../../shared/api';
import { SWIPE_LIMIT } from '../../shared/game';
import type { Handler } from '../../server/env';
import { ApiError, json, readJson } from '../../server/http';
import { allowanceStatement, requireUser, toAllowance, type AllowanceRow } from '../../server/users';

export const onRequestPost: Handler = async ({ request, env, data }) => {
  const user = requireUser(data.user);
  const { target_id: target, direction } = await readJson(request);
  if (typeof target !== 'string' || !target || (direction !== 'pass' && direction !== 'like')) {
    throw new ApiError(400, 'The swipe is not valid.', 'Send a target_id and a direction of "pass" or "like".');
  }
  if (target === user.id) throw new ApiError(400, 'You cannot swipe on yourself.', 'Select another player.');

  const db = env.DB;
  const [userA, userB] = [user.id, target].sort();

  // One batch is one transaction. The limit check and the insert cannot be split by a parallel request,
  // and of two simultaneous Likes the second always sees the first.
  const [, , swipes, matches, allowanceRows] = await db.batch([
    db
      .prepare(
        `INSERT INTO swipes (swiper_id, target_id, direction)
         SELECT ?1, ?2, ?3
         WHERE EXISTS (SELECT 1 FROM users WHERE id = ?2)
           AND (?4 = 1 OR (SELECT COUNT(*) FROM swipes
                           WHERE swiper_id = ?1 AND created_at >= datetime('now', '-24 hours')) < ${SWIPE_LIMIT})
         ON CONFLICT (swiper_id, target_id) DO NOTHING`,
      )
      .bind(user.id, target, direction, user.battle_pass_active),
    db
      .prepare(
        `INSERT INTO matches (id, user_a_id, user_b_id)
         SELECT ?1, ?2, ?3
         WHERE (SELECT COUNT(*) FROM swipes
                WHERE direction = 'like'
                  AND ((swiper_id = ?2 AND target_id = ?3) OR (swiper_id = ?3 AND target_id = ?2))) = 2
         ON CONFLICT (user_a_id, user_b_id) DO NOTHING`,
      )
      .bind(crypto.randomUUID(), userA, userB),
    db.prepare('SELECT direction FROM swipes WHERE swiper_id = ? AND target_id = ?').bind(user.id, target),
    db
      .prepare(
        `SELECT m.id, u.riot_id, u.display_name
         FROM matches m JOIN users u ON u.id = ?3
         WHERE m.user_a_id = ?1 AND m.user_b_id = ?2`,
      )
      .bind(userA, userB, target),
    allowanceStatement(db, user.id),
  ]);

  const allowance = toAllowance(user, allowanceRows.results as AllowanceRow[]);
  const saved = swipes.results[0] as { direction: string } | undefined;

  if (!saved) {
    const exists = await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(target).first();
    if (!exists) throw new ApiError(404, 'This player no longer exists.', 'Swipe on the next player.');
    throw new ApiError(
      429,
      `You reached the limit of ${SWIPE_LIMIT} swipes in 24 hours.`,
      'Wait for the reset or upgrade to the Battle Pass.',
      { reset_at: allowance.reset_at },
    );
  }
  // A repeat of the same Swipe is a retry after a lost response, so it gets the original result.
  if (saved.direction !== direction) {
    throw new ApiError(409, 'You already swiped on this player.', 'Swipe on the next player.');
  }

  const match = (matches.results[0] as SwipeResult['match'] | undefined) ?? null;
  const result: SwipeResult = { matched: match !== null, match, ...allowance };
  return json(result);
};
