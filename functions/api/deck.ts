import type { DeckProfile } from '../../shared/api';
import { AMERICAS, aura, skillRank } from '../../shared/aura';
import { DECK_LIMIT_MAX, RANKS, REGIONS, ROLES, TIERS } from '../../shared/game';
import type { Handler } from '../../server/env';
import { ApiError, json } from '../../server/http';
import { parseAgents, requireUser } from '../../server/users';

type Row = Omit<DeckProfile, 'main_agents' | 'aura'> & { main_agents: string; liked_me: number };

/** SQL picks about this many nearest candidates by region and rank. Aura then orders them. */
const CANDIDATES = 200;

// RANKS holds constants only, so building SQL from it is safe. idx_users_region_rank indexes this expression.
export const RANK_INDEX = `CASE (CASE u.rank WHEN 'Unranked' THEN u.peak_rank ELSE u.rank END)
  ${RANKS.map((rank, index) => `WHEN '${rank}' THEN ${index}`).join(' ')} ELSE 0 END`;

/** The user's own region, then regions that can party with it, then the rest. */
const regionGroups = (own: string): string[][] => {
  const near = AMERICAS.includes(own) ? AMERICAS.filter((region) => region !== own) : [];
  return [[own], near, REGIONS.filter((region) => region !== own && !near.includes(region))];
};

/** Players in one region, walking the index up or down from the user's own rank. It stops after CANDIDATES rows. */
const nearestSql = (direction: 'up' | 'down') =>
  `SELECT u.id, u.display_name, u.rank, u.peak_rank, u.main_agents, u.server_region, u.role, u.bio, u.avatar_url,
          EXISTS (SELECT 1 FROM swipes l WHERE l.swiper_id = u.id AND l.target_id = ?1 AND l.direction = 'like') AS liked_me
   FROM users u
   WHERE u.server_region = ?2
     AND ${RANK_INDEX} ${direction === 'up' ? '>=' : '<'} ?3
     AND u.id <> ?1
     AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id = ?1 AND s.target_id = u.id)
     AND (?4 IS NULL OR u.rank = ?4 OR u.rank LIKE ?4 || ' %')
     AND (?5 IS NULL OR u.role = ?5)
   ORDER BY ${RANK_INDEX} ${direction === 'up' ? 'ASC' : 'DESC'}
   LIMIT ${CANDIDATES}`;

export const onRequestGet: Handler = async ({ request, env, data }) => {
  const user = requireUser(data.user);
  const params = new URL(request.url).searchParams;

  const filter = (name: string, allowed: readonly string[]) => {
    const value = params.get(name);
    if (value && !allowed.includes(value)) {
      throw new ApiError(400, `The ${name} filter is not valid.`, `Use one of: ${allowed.join(', ')}.`);
    }
    return value || null;
  };
  const region = filter('region', REGIONS);
  const role = filter('role', ROLES);
  const rank = filter('rank', [...new Set([...TIERS, ...RANKS])]); // "Gold" covers Gold 1 to Gold 3.

  const limit = Number(params.get('limit') || 10);
  if (!Number.isInteger(limit) || limit < 1) {
    throw new ApiError(400, 'The limit is not valid.', `Use a whole number from 1 to ${DECK_LIMIT_MAX}.`);
  }

  // riot_id is not selected, so it cannot leak before a Match.
  const results: Row[] = [];
  const myRank = RANKS.indexOf(skillRank(user));
  for (const group of regionGroups(user.server_region)) {
    const regions = group.filter((name) => !region || name === region);
    if (regions.length === 0 || results.length >= CANDIDATES) continue;
    const pages = await env.DB.batch<Row>(
      regions.flatMap((name) =>
        (['up', 'down'] as const).map((direction) => env.DB.prepare(nearestSql(direction)).bind(user.id, name, myRank, rank, role)),
      ),
    );
    results.push(...pages.flatMap((page) => page.results));
  }

  const me = { ...user, main_agents: parseAgents(user.main_agents) };
  const profiles = results
    .map(({ liked_me, ...row }) => {
      const player = { ...row, main_agents: parseAgents(row.main_agents) };
      return { liked_me, profile: { ...player, aura: aura(me, player) } satisfies DeckProfile };
    })
    // liked_me only breaks ties. A larger effect would put cards out of Aura order and reveal who Liked you.
    .sort((a, b) => b.profile.aura.score - a.profile.aura.score || b.liked_me - a.liked_me)
    .slice(0, Math.min(limit, DECK_LIMIT_MAX))
    .map(({ profile }) => profile);
  return json({ profiles });
};
