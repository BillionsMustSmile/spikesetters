import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { RANK_INDEX } from '../../functions/api/deck';
import { ORIGIN, profile, startApp } from './harness';

let app: Awaited<ReturnType<typeof startApp>>;
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app.stop());

const HOUR = 3_600_000;
/** Lifts the limit of one link per minute. */
const forgetLinks = (email: string) => app.db.prepare('DELETE FROM email_tokens WHERE email = ?').bind(email).run();

describe('session and profile', () => {
  test.each([
    ['GET', '/api/me'], ['GET', '/api/deck'], ['GET', '/api/matches'], ['POST', '/api/swipe'],
    ['POST', '/api/battle-pass/checkout'], ['PUT', '/api/profile'],
  ])('%s %s needs a session', async (method, path) => {
    const reply = await app.call(method, path, method === 'GET' ? undefined : {});
    expect(reply.status).toBe(401);
    expect(reply.body).toEqual({ error: expect.any(String), next_step: expect.any(String) });
  });

  test('a link signs up a new address, then signs in the same account', async () => {
    const user = await app.signUp();
    const me = await user.call('GET', '/api/me');
    expect(me.body).toMatchObject({
      riot_id: user.me.riot_id, email: user.email, battle_pass_active: false, swipes_used_24h: 0, swipes_remaining: 20, reset_at: null,
      main_agents: ['Jett', 'Omen'], avatar_url: null, checkout_mode: 'stub',
    });
    await forgetLinks(user.email);
    const again = await app.openLink(` ${user.email.toUpperCase()} `);
    expect(again.body.me.id).toBe(user.id);
    expect(again.cookie).toMatch(/HttpOnly; SameSite=Lax/);
    expect((await user.call('DELETE', '/api/session')).status).toBe(200);
    expect((await user.call('GET', '/api/me')).status).toBe(401);
    const cookie = { Cookie: again.cookie!.split(';')[0] };
    expect((await app.call('GET', '/api/me', undefined, cookie)).status).toBe(200);
  });

  test('a link for a new address ends the session this browser had', async () => {
    const user = await app.signUp();
    const link = (await app.call('POST', '/api/sign-in-link', { email: 'second@example.com' })).body.test_link;
    const opened = await user.call('POST', '/api/session', { token: link.split('#')[1] });
    expect(opened.body.sign_up_token).toBeTruthy();
    expect((await user.call('GET', '/api/me')).status).toBe(401);
  });

  test('a preview names the account and does not use the link', async () => {
    const token = (await app.call('POST', '/api/sign-in-link', { email: 'peek@example.com' })).body.test_link.split('#')[1];
    for (let i = 0; i < 2; i++) expect((await app.call('POST', '/api/session', { token, preview: true })).body).toEqual({ email: 'peek@example.com' });
    expect((await app.call('POST', '/api/session', { token })).status).toBe(200);
    expect((await app.call('POST', '/api/session', { token, preview: true })).status).toBe(401);
  });

  test('signing out revokes the sign-up token', async () => {
    const { sign_up_token } = (await app.openLink('revoke@example.com')).body;
    const data = { ...profile(802), age_confirmed: true, sign_up_token };
    const cookie = { Cookie: (await app.call('POST', '/api/profile', data)).cookie!.split(';')[0] };
    await app.call('DELETE', '/api/session', undefined, cookie);
    expect((await app.call('POST', '/api/profile', data)).status).toBe(401);
  });

  test('signing out on all devices ends every session', async () => {
    const user = await app.signUp();
    await forgetLinks(user.email);
    const other = { Cookie: (await app.openLink(user.email)).cookie!.split(';')[0] };
    await user.call('DELETE', '/api/session?everywhere=1');
    expect((await app.call('GET', '/api/me', undefined, other)).status).toBe(401);
  });

  test('a link works once and expires', async () => {
    const link = async (email: string) => (await app.call('POST', '/api/sign-in-link', { email })).body.test_link.split('#')[1];
    const once = await link('once@example.com');
    const uses = await Promise.all([1, 2, 3].map(() => app.call('POST', '/api/session', { token: once })));
    expect(uses.map((r) => r.status).sort()).toEqual([200, 401, 401]);
    const late = await link('late@example.com');
    await app.db.prepare(`UPDATE email_tokens SET expires_at = datetime('now', '-1 second') WHERE email = 'late@example.com'`).run();
    expect((await app.call('POST', '/api/session', { token: late })).status).toBe(401);
    for (const token of [undefined, '', 'x', {}, null]) expect((await app.call('POST', '/api/session', { token })).status).toBe(401);
  });

  test('a sign-up token is not a sign-in token, and the reverse', async () => {
    const { body } = await app.openLink('purpose@example.com');
    expect((await app.call('POST', '/api/session', { token: body.sign_up_token })).status).toBe(401);
    const signIn = (await app.call('POST', '/api/sign-in-link', { email: 'purpose2@example.com' })).body.test_link.split('#')[1];
    expect((await app.call('POST', '/api/profile', { ...profile(800), age_confirmed: true, sign_up_token: signIn })).status).toBe(401);
    expect((await app.call('POST', '/api/profile', { ...profile(800), age_confirmed: true })).status).toBe(401);
  });

  test('a repeated sign-up after a lost response signs in to the same account', async () => {
    const { sign_up_token } = (await app.openLink('lost@example.com')).body;
    const data = { ...profile(801), age_confirmed: true, sign_up_token };
    const first = await app.call('POST', '/api/profile', data);
    const retry = await app.call('POST', '/api/profile', data);
    expect([first.status, retry.status]).toEqual([201, 201]);
    expect(retry.body.me.id).toBe(first.body.me.id);
  });

  test('links are limited per address, and known addresses get the same answer as new ones', async () => {
    const user = await app.signUp();
    await forgetLinks(user.email);
    const known = await app.call('POST', '/api/sign-in-link', { email: user.email });
    const unknown = await app.call('POST', '/api/sign-in-link', { email: 'unknown@example.com' });
    expect(Object.keys(known.body)).toEqual(Object.keys(unknown.body));
    expect((await app.call('POST', '/api/sign-in-link', { email: 'unknown@example.com' })).status).toBe(429);
    for (const email of ['', 'x', 'a@b', 'a b@example.com', 'a@example.com,b@example.com', '<a@example.com>', 5]) {
      expect((await app.call('POST', '/api/sign-in-link', { email })).body.fields?.email).toBeTruthy();
    }
  });

  test('an expired session is rejected', async () => {
    const user = await app.signUp();
    await app.db.prepare(`UPDATE sessions SET expires_at = datetime('now', '-1 second') WHERE user_id = ?`).bind(user.id).run();
    expect((await user.call('GET', '/api/me')).status).toBe(401);
  });

  test('sign up validates every field and the age confirmation', async () => {
    const { sign_up_token } = (await app.openLink('fields@example.com')).body;
    const bad = await app.call('POST', '/api/profile', { age_confirmed: true, sign_up_token });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.fields).sort()).toEqual(
      ['display_name', 'main_agents', 'peak_rank', 'rank', 'riot_id', 'role', 'server_region'],
    );
    const field = async (patch: object) =>
      Object.keys((await app.call('POST', '/api/profile', { ...profile(900), age_confirmed: true, sign_up_token, ...patch })).body.fields ?? {});
    expect(await field({ age_confirmed: 'yes' })).toEqual(['age_confirmed']);
    expect(await field({ rank: 'Radiant' })).toEqual(['peak_rank']);
    expect(await field({ main_agents: ['Jett', 'Omen', 'Sova', 'Sage'] })).toEqual(['main_agents']);
    expect(await field({ main_agents: ['Tracer'] })).toEqual(['main_agents']);
    expect(await field({ display_name: 'Name#Tag' })).toEqual(['display_name']);
    expect(await field({ bio: 'x'.repeat(161) })).toEqual(['bio']);
    expect(await field({ avatar_url: 'https://example.com/a.png' })).toEqual(['avatar_url']);
    expect(await field({ avatar_url: 'javascript:alert(1)' })).toEqual(['avatar_url']);
  });

  test('a Riot ID belongs to one profile, ignoring case', async () => {
    const user = await app.signUp({ riot_id: 'Unique Name#EUW' });
    const { sign_up_token } = (await app.openLink('taken@example.com')).body;
    const taken = await app.call('POST', '/api/profile', { ...profile(901), riot_id: 'unique name#euw', age_confirmed: true, sign_up_token });
    expect(taken.status).toBe(409);
    expect(taken.body.fields.riot_id).toBeTruthy();
    const other = await app.signUp();
    expect((await other.call('PUT', '/api/profile', { ...profile(902), riot_id: 'UNIQUE NAME#EUW' })).status).toBe(409);
    const own = await user.call('PUT', '/api/profile', { ...profile(903), riot_id: 'Unique name#EUW', bio: 'New' });
    expect(own.body).toMatchObject({ riot_id: 'Unique name#EUW', bio: 'New' });
  });
});

describe('requests', () => {
  test('cross-site writes are blocked', async () => {
    const user = await app.signUp();
    expect((await user.call('DELETE', '/api/session', undefined, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await user.call('GET', '/api/me', undefined, { Origin: ORIGIN })).status).toBe(200);
  });

  test('a body that is too large is rejected without a Content-Length', async () => {
    const body = new ReadableStream({
      start(controller) {
        for (let i = 0; i < 40; i++) controller.enqueue(new TextEncoder().encode('x'.repeat(1000)));
        controller.close();
      },
    });
    const response = await app.mf.dispatchFetch(`${ORIGIN}/api/session`, { method: 'POST', body, duplex: 'half' } as never);
    expect(response.status).toBe(413);
  });

  test('unknown paths, wrong methods and bad JSON get an error payload', async () => {
    const user = await app.signUp();
    for (const reply of [
      await user.call('GET', '/api/nope'), await user.call('GET', '/api/swipe'),
      await user.call('POST', '/api/swipe', '{oops'), await user.call('POST', '/api/swipe', '[]'),
    ]) {
      expect(reply.status).toBeGreaterThanOrEqual(400);
      expect(reply.body).toEqual({ error: expect.any(String), next_step: expect.any(String) });
    }
  });
});

describe('deck', () => {
  test('masks riot_id, excludes me and swiped players, and applies filters', async () => {
    const me = await app.signUp({ server_region: 'KR', role: 'Flex', rank: 'Iron 2', peak_rank: 'Iron 2' });
    const near = await app.signUp({ server_region: 'KR', role: 'Flex', rank: 'Iron 3', peak_rank: 'Iron 3' });
    const other = await app.signUp({ server_region: 'KR', role: 'Sentinel', rank: 'Bronze 1', peak_rank: 'Bronze 1' });

    const deck = async (query: string) => (await me.call('GET', `/api/deck?region=KR${query}`)).body.profiles as { id: string }[];
    const all = await deck('');
    expect(all.map((p) => p.id).sort()).toEqual([near.id, other.id].sort());
    expect(JSON.stringify(all)).not.toContain(near.me.riot_id);
    expect(all[0]).not.toHaveProperty('riot_id');

    expect((await deck('&rank=Iron')).map((p) => p.id)).toEqual([near.id]);
    expect((await deck('&rank=Iron%203')).map((p) => p.id)).toEqual([near.id]);
    expect(await deck('&rank=Iron%201')).toEqual([]);
    expect((await deck('&role=Sentinel')).map((p) => p.id)).toEqual([other.id]);
    expect(await deck('&limit=1')).toHaveLength(1);

    await me.swipe(near.id);
    expect((await deck('')).map((p) => p.id)).toEqual([other.id]);
    for (const query of ['&rank=Wood', '&role=Tank', '&limit=0', '&limit=x']) {
      expect((await me.call('GET', `/api/deck?region=KR${query}`)).status).toBe(400);
    }
    expect((await me.call('GET', '/api/deck?region=MOON')).status).toBe(400);
  });
});

test('the deck query uses the region and rank index', async () => {
  const { results } = await app.db
    .prepare(`EXPLAIN QUERY PLAN SELECT id FROM users u WHERE u.server_region = 'EU' AND ${RANK_INDEX} >= 5 ORDER BY ${RANK_INDEX} LIMIT 200`)
    .all<{ detail: string }>();
  expect(results.map((row) => row.detail).join()).toMatch(/idx_users_region_rank/);
  expect(results.map((row) => row.detail).join()).not.toMatch(/TEMP B-TREE/);
});

describe('swipe and match', () => {
  test('a mutual Like makes one Match with sorted IDs and reveals the Riot ID', async () => {
    const a = await app.signUp();
    const b = await app.signUp();
    expect((await a.swipe(b.id, 'like')).body).toMatchObject({ matched: false, match: null, swipes_remaining: 19 });
    expect((await a.call('GET', '/api/matches')).body.matches).toEqual([]);

    const second = await b.swipe(a.id, 'like');
    expect(second.body).toMatchObject({ matched: true, match: { riot_id: a.me.riot_id, display_name: a.me.display_name } });

    const { results } = await app.db.prepare('SELECT * FROM matches WHERE id = ?').bind(second.body.match.id).all();
    expect([results[0].user_a_id, results[0].user_b_id]).toEqual([a.id, b.id].sort());
    expect((await a.call('GET', '/api/matches')).body.matches).toEqual([
      expect.objectContaining({ riot_id: b.me.riot_id, rank: 'Gold 1', region: 'EU', matched_at: expect.stringMatching(/T.*Z$/) }),
    ]);
  });

  test('simultaneous Likes still make exactly one Match', async () => {
    const a = await app.signUp();
    const b = await app.signUp();
    const replies = await Promise.all([a.swipe(b.id, 'like'), b.swipe(a.id, 'like')]);
    expect(replies.filter((r) => r.body.matched)).toHaveLength(1);
    expect((await a.call('GET', '/api/matches')).body.matches).toHaveLength(1);
  });

  test('a Like after a Pass is not a Match', async () => {
    const a = await app.signUp();
    const b = await app.signUp();
    await a.swipe(b.id, 'pass');
    expect((await b.swipe(a.id, 'like')).body.matched).toBe(false);
  });

  test('a repeated Swipe returns the first result and costs nothing', async () => {
    const a = await app.signUp();
    const b = await app.signUp();
    await b.swipe(a.id, 'like');
    const first = await a.swipe(b.id, 'like');
    const retry = await a.swipe(b.id, 'like');
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(first.body);
    expect((await a.swipe(b.id, 'pass')).status).toBe(409);
  });

  test('invalid Swipes are rejected', async () => {
    const a = await app.signUp();
    expect((await a.swipe('missing')).status).toBe(404);
    expect((await a.swipe(a.id)).status).toBe(400);
    expect((await a.swipe('p0', 'superlike')).status).toBe(400);
    expect((await a.call('GET', '/api/me')).body.swipes_remaining).toBe(20);
  });
});

describe('Swipe limit', () => {
  test('Swipe 21 gets 429 with reset_at, and swipes free up after 24 hours', async () => {
    const me = await app.signUp();
    const ids = await app.addPlayers(24, 'limit-');
    for (let i = 0; i < 20; i++) expect((await me.swipe(ids[i])).body.swipes_remaining).toBe(19 - i);

    const blocked = await me.swipe(ids[20], 'like');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({ error: expect.any(String), next_step: expect.any(String), reset_at: expect.any(String) });
    expect(Date.parse(blocked.body.reset_at) - Date.now()).toBeGreaterThan(23.9 * HOUR);
    expect(Date.parse(blocked.body.reset_at) - Date.now()).toBeLessThan(24.1 * HOUR);
    expect((await me.call('GET', '/api/me')).body.reset_at).toBe(blocked.body.reset_at);

    // A retry of an accepted Swipe still works at the limit.
    expect((await me.swipe(ids[19])).status).toBe(200);

    // Age one Swipe to just inside the window, then just outside it.
    const age = (seconds: number) =>
      app.db.prepare(`UPDATE swipes SET created_at = datetime('now', ?) WHERE swiper_id = ? AND target_id = ?`)
        .bind(`-${seconds} seconds`, me.id, ids[0]).run();
    await age(86_400 - 60);
    const soon = await me.swipe(ids[20]);
    expect(soon.status).toBe(429);
    expect(Date.parse(soon.body.reset_at) - Date.now()).toBeLessThan(62_000);
    await age(86_400 + 2);
    expect((await me.swipe(ids[20])).body).toMatchObject({ swipes_remaining: 0 });
    expect((await me.swipe(ids[21])).status).toBe(429);
  });

  test('parallel requests cannot pass the limit', async () => {
    const me = await app.signUp();
    const ids = await app.addPlayers(30, 'race-');
    const replies = await Promise.all(ids.map((id) => me.swipe(id)));
    expect(replies.filter((r) => r.status === 200)).toHaveLength(20);
    expect(replies.filter((r) => r.status === 429)).toHaveLength(10);
  });
});

describe('Battle Pass (stub)', () => {
  test('checkout unlocks unlimited Swipes, and an expired Battle Pass restores the limit', async () => {
    const me = await app.signUp();
    const ids = await app.addPlayers(26, 'pass-');
    for (let i = 0; i < 20; i++) await me.swipe(ids[i]);
    expect((await me.swipe(ids[20])).status).toBe(429);

    const checkout = await me.call('POST', '/api/battle-pass/checkout');
    expect(checkout.body).toMatchObject({ battle_pass_active: true, checkout_url: null });
    const days = (Date.parse(checkout.body.battle_pass_expires_at) - Date.now()) / (24 * HOUR);
    expect(days).toBeCloseTo(30, 2);
    // A second checkout does not extend it.
    expect((await me.call('POST', '/api/battle-pass/checkout')).body).toEqual(checkout.body);

    for (let i = 20; i < 25; i++) expect((await me.swipe(ids[i])).body).toMatchObject({ swipes_remaining: null, reset_at: null });
    expect((await me.call('GET', '/api/me')).body).toMatchObject({ battle_pass_active: true, swipes_remaining: null, swipes_used_24h: 25 });

    await app.db.prepare('UPDATE users SET battle_pass_expires_at = ? WHERE id = ?').bind(new Date(Date.now() - 1000).toISOString(), me.id).run();
    // 25 used: six must expire. Make the sixth-oldest the only one that matters.
    await app.db.prepare(`UPDATE swipes SET created_at = datetime('now', '-20 hours') WHERE swiper_id = ? AND target_id IN (${ids.slice(0, 6).map(() => '?').join()})`)
      .bind(me.id, ...ids.slice(0, 6)).run();
    const expired = (await me.call('GET', '/api/me')).body;
    expect(expired).toMatchObject({ battle_pass_active: false, battle_pass_expires_at: null, swipes_remaining: 0, swipes_used_24h: 25 });
    expect((Date.parse(expired.reset_at) - Date.now()) / HOUR).toBeCloseTo(4, 1);
    expect((await me.swipe(ids[25])).status).toBe(429);
    expect((await app.db.prepare('SELECT battle_pass_active AS a FROM users WHERE id = ?').bind(me.id).first<{ a: number }>())?.a).toBe(0);
  });
});
