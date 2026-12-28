import type { Handler } from '../../../server/env';
import { json } from '../../../server/http';
import { requireMatch } from '../../../server/messages';
import { requireUser } from '../../../server/users';

/** Unmatches. The chat is deleted, and my Like becomes a Pass so the match cannot come back. */
export const onRequestDelete: Handler = async ({ env, data, params }) => {
  const user = requireUser(data.user);
  const matchId = await requireMatch(env.DB, params.id, user.id);
  await env.DB.batch([
    env.DB
      .prepare(
        `UPDATE swipes SET direction = 'pass'
         WHERE swiper_id = ?1
           AND target_id = (SELECT CASE WHEN user_a_id = ?1 THEN user_b_id ELSE user_a_id END FROM matches WHERE id = ?2)`,
      )
      .bind(user.id, matchId),
    env.DB.prepare('DELETE FROM matches WHERE id = ?').bind(matchId),
  ]);
  return json({ unmatched: true });
};
