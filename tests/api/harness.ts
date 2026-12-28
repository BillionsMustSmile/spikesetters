// Runs the compiled Pages Functions in workerd with an in-memory D1 database.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { convertV4MiniflareOptions, Miniflare, Response as MfResponse, type Request as MfRequest } from 'miniflare';

export const ORIGIN = 'http://localhost';
export const WEBHOOK_SECRET = 'whsec_test';

export type Reply = { status: number; body: any; cookie: string | null };

export async function startApp(
  bindings: Record<string, string> = { BATTLE_PASS_MODE: 'stub', EMAIL_MODE: 'stub' },
  onOutbound: (request: MfRequest) => Promise<MfResponse> = async () => new MfResponse('blocked', { status: 500 }),
) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: '.test-build/index.js',
    compatibilityDate: '2026-12-01',
    d1Databases: { DB: 'test' },
    bindings,
    outboundService: onOutbound as never,
  }));
  const db = await mf.getD1Database('DB');
  for (const file of ['0001_init.sql', '0002_accounts.sql', '0003_messages.sql']) {
    const sql = readFileSync(`migrations/${file}`, 'utf8').replace(/--.*$/gm, '');
    for (const statement of sql.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  }

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const response = await mf.dispatchFetch(ORIGIN + path, {
      method,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('Set-Cookie') };
  }

  /** Opens a sign-in link for an address, through the API. */
  async function openLink(email: string) {
    const link = await call('POST', '/api/sign-in-link', { email });
    if (link.status !== 200) throw new Error(JSON.stringify(link.body));
    return call('POST', '/api/session', { token: link.body.test_link.split('#')[1] });
  }

  let count = 0;
  /** Signs up through the API and returns a client that sends the session cookie. */
  async function signUp(overrides: Record<string, unknown> = {}) {
    count += 1;
    const email = `player${count}@example.com`;
    const { sign_up_token } = (await openLink(email)).body;
    const reply = await call('POST', '/api/profile', { ...profile(count), age_confirmed: true, sign_up_token, ...overrides });
    if (reply.status !== 201) throw new Error(JSON.stringify(reply.body));
    const cookie = reply.cookie!.split(';')[0];
    return {
      id: reply.body.me.id as string,
      me: reply.body.me,
      email,
      cookie,
      call: (method: string, path: string, body?: unknown, headers = {}) => call(method, path, body, { Cookie: cookie, ...headers }),
      swipe: (target: string, direction = 'pass') =>
        call('POST', '/api/swipe', { target_id: target, direction }, { Cookie: cookie }),
    };
  }

  /** Adds targets straight to the database. */
  async function addPlayers(number: number, prefix = 'p') {
    const ids = Array.from({ length: number }, (_, i) => `${prefix}${i}`);
    await db.batch(
      ids.map((id) =>
        db
          .prepare(
            `INSERT INTO users (id, riot_id, display_name, rank, peak_rank, main_agents, server_region, role)
             VALUES (?, ?, ?, 'Gold 2', 'Gold 3', '["Sova"]', 'EU', 'Initiator')`,
          )
          .bind(id, `Player ${id}#TAG`, id),
      ),
    );
    return ids;
  }

  return { mf, db, call, openLink, signUp, addPlayers, stop: () => mf.dispose() };
}

export const profile = (n = 1) => ({
  riot_id: `Tester ${n}#T${n + 100}`,
  display_name: `Tester ${n}`,
  rank: 'Gold 1',
  peak_rank: 'Platinum 1',
  main_agents: ['Jett', 'Omen'],
  server_region: 'EU',
  role: 'Duelist',
  bio: 'Hello',
  avatar_url: '',
});

export function signStripe(payload: string, secret = WEBHOOK_SECRET, timestamp = Math.floor(Date.now() / 1000)) {
  const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return { 'Stripe-Signature': `t=${timestamp},v1=${signature}` };
}
