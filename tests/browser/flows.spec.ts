import { expect, test as base, type APIRequestContext, type Browser, type Page } from '@playwright/test';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let serial = 0;
const player = (patch: object = {}) => {
  const tag = (Date.now() % 1e6).toString(36) + (serial++).toString(36);
  return {
    riot_id: `Tester ${test.info().workerIndex}${serial}#${tag.slice(-5).padStart(5, '0')}`, display_name: 'Robin', rank: 'Gold 1', peak_rank: 'Gold 1',
    main_agents: ['Jett'], server_region: 'EU', role: 'Duelist', bio: '', avatar_url: '', age_confirmed: true, ...patch,
  };
};
const newEmail = () => `t${test.info().workerIndex}-${Date.now()}-${serial++}@example.com`;
const create = async (request: APIRequestContext, patch?: object) => {
  const link = await request.post('/api/sign-in-link', { data: { email: newEmail() } });
  const token = (await link.json()).test_link.split('#')[1];
  const { sign_up_token } = await (await request.post('/api/session', { data: { token } })).json();
  const response = await request.post('/api/profile', { data: { ...player(patch), sign_up_token } });
  expect(response.status()).toBe(201);
  return (await response.json()).me as { id: string; riot_id: string };
};

/** Fails the test on page errors, console errors and Content-Security-Policy violations. */
const test = base.extend({
  page: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && !/status of (4\d\d|5\d\d)|Failed to load resource/.test(message.text())) problems.push(message.text());
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});

/** A second signed-in player who fits the first perfectly and already Liked them, so they top the deck. */
async function admirer(browser: Browser, targetId: string, name: string) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const me = await create(context.request, { display_name: name, role: 'Initiator', main_agents: ['Sova'] });
  expect((await context.request.post('/api/swipe', { data: { target_id: targetId, direction: 'like' } })).ok()).toBe(true);
  return { context, me };
}

const activeCard = (page: Page) => page.locator('.card-slot.is-active');
const activeId = (page: Page) => activeCard(page).getAttribute('data-player');

async function drag(page: Page, dx: number, { steps = 8, release = true } = {}) {
  const box = (await activeCard(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + 4, { steps });
  if (release) {
    await page.waitForTimeout(120); // Rest first, so distance decides and not speed.
    await page.mouse.up();
  }
}

async function expectNoOverflow(page: Page) {
  const { scroll, width, clipped } = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const clipped = [...document.querySelectorAll('button, a, input:not([type=file]), select, textarea, h1, h2, dialog')]
      .filter((element) => !element.closest('.sr-only, .is-next') && element.getClientRects().length > 0)
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.left < -0.5 || box.right > width + 0.5;
      })
      .map((element) => element.outerHTML.slice(0, 80));
    return { scroll: document.documentElement.scrollWidth, width, clipped };
  });
  expect(scroll).toBeLessThanOrEqual(width);
  expect(clipped).toEqual([]);
}

test('sign up by email link, sign out, sign in by email link', async ({ page }) => {
  const email = newEmail();
  const requestLink = async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send link' }).click();
  };
  await page.goto('/');
  await page.getByLabel('Email').fill('not an address');
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByText('This is not an email address.')).toBeVisible();
  await expectNoOverflow(page);
  await requestLink();
  await expect(page.getByText('Test mode is on. No email is sent.')).toBeVisible();
  await expectNoOverflow(page);
  const link = (await page.getByRole('link', { name: 'Open the sign-in link' }).getAttribute('href'))!;
  await page.getByRole('link', { name: 'Open the sign-in link' }).click();
  await expect(page.getByText(`This link signs you in as ${email}.`)).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Create a profile' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await page.reload(); // The confirmed address survives a reload.
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole('button', { name: 'Create profile' }).click();
  await expect(page.getByText('The profile is not complete.')).toBeVisible();
  await expect(page.getByLabel('Riot ID')).toBeFocused();
  await expect(page.locator('.field-error')).toHaveCount(8);

  const data = player();
  await page.getByLabel('Riot ID').fill(data.riot_id);
  await page.getByLabel('Display name').fill('Robin');
  await page.getByLabel('Rank', { exact: true }).selectOption('Gold 1');
  await page.getByLabel('Peak rank').selectOption('Platinum 2');
  await page.getByLabel('Region').selectOption('EU');
  await page.getByLabel('Role').selectOption('Duelist');
  for (const agent of ['Jett', 'Omen', 'KAY/O']) await page.getByLabel(agent, { exact: true }).check();
  await expect(page.getByLabel('Sage', { exact: true })).toBeDisabled();
  await page.getByLabel('I am 18 or older.').check();
  await expectNoOverflow(page);
  await page.getByRole('button', { name: 'Create profile' }).click();

  await expect(activeCard(page)).toBeVisible();

  await page.getByRole('link', { name: 'Profile' }).click();
  await page.getByLabel('Bio').fill('New bio');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  await expect(page.getByText(`You sign in with ${email}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();

  await page.goto(link); // Used already.
  await expect(page.getByText('This sign-in link has expired or was already used.')).toBeVisible();
  await page.getByRole('button', { name: 'Request a new link' }).click();
  await requestLink();
  await expect(page.getByText('Too many sign-in links were requested.')).toBeVisible();
  await page.route('**/api/sign-in-link', (route) => route.fulfill({ json: { sent: true, test_link: null } }));
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByText(`Open the link we sent to ${email}.`)).toBeVisible();
  await expectNoOverflow(page);
});

test('swipe with buttons, keys and drag; a short drag returns the card', async ({ page }) => {
  await create(page.request);
  await page.goto('/');
  await expect(page.getByText('20 of 20 swipes left')).toBeVisible();
  await expect(activeCard(page).getByText('Match to reveal')).toBeVisible();

  const swipe = async (action: () => Promise<unknown>, left: number, direction: string) => {
    const before = await activeId(page);
    const [request] = await Promise.all([page.waitForRequest('**/api/swipe'), action()]);
    expect(request.postDataJSON()).toEqual({ target_id: before, direction });
    await expect(page.getByText(`${left} of 20 swipes left`)).toBeVisible();
    await expect(activeCard(page)).not.toHaveAttribute('data-player', before!);
  };
  await swipe(() => page.getByRole('button', { name: 'Pass' }).click(), 19, 'pass');
  await swipe(() => page.getByRole('button', { name: 'Like' }).click(), 18, 'like');
  await swipe(() => page.keyboard.press('ArrowLeft'), 17, 'pass');
  await swipe(() => page.keyboard.press('ArrowRight'), 16, 'like');
  await swipe(() => drag(page, 150), 15, 'like');
  await swipe(() => drag(page, -150), 14, 'pass');

  const before = await activeId(page);
  await drag(page, 40);
  await page.waitForTimeout(500);
  expect(await activeId(page)).toBe(before);
  expect(await activeCard(page).evaluate((element) => [getComputedStyle(element).transform, getComputedStyle(element).willChange])).toEqual(['none', 'auto']);
  await expect(page.getByText('14 of 20 swipes left')).toBeVisible();
});

test('a drag moves only transform and opacity, and will-change ends with it', async ({ page }) => {
  await create(page.request);
  await page.goto('/');
  await expect(activeCard(page)).toBeVisible();
  const read = () =>
    activeCard(page).evaluate((element) => {
      const style = getComputedStyle(element);
      return { willChange: style.willChange, moved: style.transform !== 'none', inline: element.getAttribute('style') ?? '', touch: style.touchAction, box: `${style.width} ${style.height} ${style.top} ${style.left}` };
    });
  const rest = await read();
  expect(rest).toMatchObject({ willChange: 'auto', moved: false, touch: 'pan-y' });
  await drag(page, 60, { release: false });
  await page.waitForTimeout(50);
  const during = await read();
  expect(during).toMatchObject({ willChange: 'transform, opacity', moved: true, box: rest.box });
  expect(during.inline.replace(/transform:[^;]*;?/, '').trim()).toBe('');
  await expect(page.locator('.stamp-like')).not.toHaveCSS('opacity', '0');
  await page.waitForTimeout(120);
  await page.mouse.up();
  await expect.poll(async () => (await read()).willChange).toBe('auto');
});

test('a failed swipe returns the card and can be repeated', async ({ page }) => {
  await create(page.request);
  await page.goto('/');
  const before = await activeId(page);
  await page.route('**/api/swipe', (route) => route.abort());
  await page.getByRole('button', { name: 'Like' }).click();
  await expect(page.getByText('The connection failed.')).toBeVisible();
  expect(await activeId(page)).toBe(before);
  await expect(activeCard(page)).toBeInViewport({ ratio: 0.9 });
  await expect(page.getByText('20 of 20 swipes left')).toBeVisible();
  await page.unroute('**/api/swipe');
  await page.getByRole('button', { name: 'Like' }).click();
  await expect(page.getByText('19 of 20 swipes left')).toBeVisible();
  await expect(page.getByText('The connection failed.')).toBeHidden();
});

test('limit reached, then the Battle Pass unlocks swiping at once', async ({ page }) => {
  await create(page.request);
  const { profiles } = await (await page.request.get('/api/deck?limit=50')).json();
  for (const { id } of profiles.slice(-18)) await page.request.post('/api/swipe', { data: { target_id: id, direction: 'pass' } });
  await page.goto('/');
  await expect(page.getByText('2 of 20 swipes left')).toBeVisible();
  for (const left of [1, 0]) {
    const before = await activeId(page);
    await page.getByRole('button', { name: 'Pass' }).click();
    await expect(activeCard(page)).not.toHaveAttribute('data-player', before!);
    if (left) await expect(page.getByText('1 of 20 swipes left')).toBeVisible();
  }
  await expect(page.getByText('Daily limit reached.')).toBeVisible();
  await expect(page.getByText(/Your next swipe unlocks tomorrow at/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pass' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Like' })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Upgrade' })).toBeInViewport({ ratio: 1 });
  await expectNoOverflow(page);

  const locked = await activeId(page);
  await page.keyboard.press('ArrowRight');
  await drag(page, 180);
  await page.waitForTimeout(400);
  expect(await activeId(page)).toBe(locked);

  await page.getByRole('link', { name: 'Upgrade' }).click();
  await expectNoOverflow(page);
  await page.getByRole('button', { name: 'Upgrade for $5 per month' }).click();
  await expect(page.getByText('Unlimited swipes')).toBeVisible();
  await expect(page.getByText(/Active until/)).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Swipe' }).click();
  await expect(page.getByText('Battle Pass active. Swipes are unlimited.')).toBeVisible();
  for (let i = 0; i < 3; i++) {
    const before = await activeId(page);
    await page.keyboard.press('ArrowLeft');
    await expect(activeCard(page)).not.toHaveAttribute('data-player', before!);
  }
});

test('match, then chat with text, an image and a GIF, then unmatch', async ({ page, browser }) => {
  const me = await create(page.request);
  const other = await admirer(browser, me.id, 'Casey');
  await page.goto('/');
  await expect(activeCard(page).getByRole('heading', { name: 'Casey' })).toBeVisible();
  await expect(activeCard(page).getByText('Aura 100')).toBeVisible();
  await expect(page.getByText(other.me.riot_id)).toHaveCount(0);
  await page.getByRole('button', { name: 'Like' }).click();

  const dialog = page.getByRole('dialog', { name: 'You matched with Casey' });
  await expect(dialog.getByText(other.me.riot_id)).toBeVisible();
  await expectNoOverflow(page);
  await dialog.getByRole('link', { name: 'Send a message' }).click();
  await expect(page).toHaveURL(/\/matches\/[\w-]+$/);
  await expect(page.getByText('No messages yet').last()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send' })).toBeInViewport({ ratio: 1 });
  await expectNoOverflow(page);

  const log = page.getByRole('log');
  await page.getByLabel('Message', { exact: true }).fill('Queue tonight?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(log.getByText('Queue tonight?')).toBeVisible();

  for (const [name, mimeType, buffer, alt] of [['a.png', 'image/png', PNG, 'Image'], ['b.gif', 'image/gif', GIF, 'GIF']] as const) {
    await page.locator('input[type=file]').setInputFiles({ name, mimeType, buffer });
    await expect(page.getByAltText('Attached image')).toBeVisible();
    const [request] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/api/messages') && r.method() === 'POST'),
      page.getByRole('button', { name: 'Send' }).click(),
    ]);
    expect(request.postDataJSON().media_base64).toMatch(name === 'b.gif' ? /^R0lGODlh/ : /^\/9j\//);
    const image = log.getByAltText(new RegExp(`^${alt}`));
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByAltText('Attached image')).toHaveCount(0);
  }
  await page.locator('input[type=file]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await expect(page.getByText('This file is not a supported image.')).toBeVisible();

  // The other player reads and replies. The open chat picks the reply up without a reload.
  const matchId = new URL(page.url()).pathname.split('/')[2];
  const list = await (await other.context.request.get('/api/matches')).json();
  expect(list.matches[0]).toMatchObject({ is_new: true, unread: 3 });
  await other.context.request.post('/api/messages', { data: { match_id: matchId, client_id: crypto.randomUUID(), body: 'Yes, at nine.', media_base64: null } });
  await expect(log.getByText('Yes, at nine.')).toBeVisible({ timeout: 8000 });
  await expectNoOverflow(page);

  await page.getByRole('button', { name: 'Unmatch' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Unmatch' }).click();
  await expect(page.getByText('No matches yet')).toBeVisible();
  await other.context.close();
});

test('a match made by the other player shows a badge', async ({ page, browser }) => {
  const me = await create(page.request);
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const them = await create(other.request, { display_name: 'Drew' });
  await page.request.post('/api/swipe', { data: { target_id: them.id, direction: 'like' } });
  await other.request.post('/api/swipe', { data: { target_id: me.id, direction: 'like' } });
  await page.goto('/');
  await page.getByRole('link', { name: 'Matches 1 new' }).click();
  await expect(page.getByText('New match')).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole('link', { name: /Drew/ }).click();
  await expect(page.getByRole('link', { name: 'Matches', exact: true })).toBeVisible();
  await other.close();
});

test('filters show their state, and an empty deck offers a reset', async ({ page }) => {
  await create(page.request);
  await page.goto('/');
  await page.getByLabel('Region').selectOption('KR');
  await expect(activeCard(page).locator('.tag', { hasText: 'KR' })).toBeVisible();
  await page.getByLabel('Rank').selectOption('Iron');
  await page.getByLabel('Role').selectOption('Controller');
  await expect(page.getByText('No players fit these filters')).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole('main').getByRole('button', { name: 'Reset filters' }).last().click();
  await expect(activeCard(page)).toBeVisible();
  await expect(page.getByLabel('Region')).toHaveValue('');
});

test('loading, error and retry states', async ({ page }) => {
  await create(page.request);
  let fail = true;
  await page.route('**/api/deck**', async (route) => {
    await new Promise((done) => setTimeout(done, 400));
    await (fail ? route.abort() : route.continue());
  });
  await page.goto('/');
  await expect(page.getByText('Loading players')).toBeVisible();
  await expect(page.getByText('The connection failed.')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(activeCard(page)).toBeVisible();
});

test('the longest profile keeps the controls on screen', async ({ page, browser }) => {
  const me = await create(page.request);
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const long = await create(context.request, {
    display_name: 'Wolfeschlegelsteinha', role: 'Initiator', main_agents: ['Brimstone', 'Deadlock', 'Phoenix'], server_region: 'EU',
    bio: 'W'.repeat(60) + ' ' + 'long words and more text to fill the whole bio field '.repeat(2).slice(0, 99),
  });
  await context.request.post('/api/swipe', { data: { target_id: me.id, direction: 'like' } });
  await page.goto('/');
  await expect(activeCard(page)).toHaveAttribute('data-player', long.id);
  await expectNoOverflow(page);
  for (const name of ['Pass', 'Like']) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  const cardBottom = await activeCard(page).evaluate((element) => element.getBoundingClientRect().bottom);
  const buttonTop = await page.getByRole('button', { name: 'Like' }).evaluate((element) => element.getBoundingClientRect().top);
  expect(buttonTop - cardBottom).toBeGreaterThanOrEqual(0);
  expect(buttonTop - cardBottom).toBeLessThan(20);
  await context.close();
});

test('reduced motion still swipes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await create(page.request);
  await page.goto('/');
  await page.getByRole('button', { name: 'Like' }).click();
  await expect(page.getByText('19 of 20 swipes left')).toBeVisible();
});

test('a touch swipe moves the card, and a vertical touch does not', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can send real touch input here.');
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await create(page.request);
  await page.goto('/');
  await expect(activeCard(page)).toBeVisible();
  const cdp = await context.newCDPSession(page);
  const touch = async (dx: number, dy: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 180, y: 300 }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180 + (dx * i) / 10, y: 300 + (dy * i) / 10 }] });
      await page.waitForTimeout(10);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await touch(10, -150);
  await page.waitForTimeout(400);
  await expect(page.getByText('20 of 20 swipes left')).toBeVisible();
  await touch(150, 5);
  await expect(page.getByText('19 of 20 swipes left')).toBeVisible();
  await context.close();
});

test('after a filter is chosen, the left and right keys still swipe', async ({ page }) => {
  await create(page.request);
  await page.goto('/');
  await expect(activeCard(page)).toBeVisible();
  await Promise.all([page.waitForResponse(/deck\?.*region=EU/), page.getByLabel('Region').selectOption('EU')]);
  await page.getByLabel('Region').focus();
  await expect(activeCard(page)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('19 of 20 swipes left')).toBeVisible();
  await expect(page.getByLabel('Region')).toHaveValue('EU');
});

test('a mouse button released outside the card does not leave a drag behind', async ({ page }) => {
  await create(page.request);
  await page.goto('/');
  await expect(activeCard(page)).toBeVisible();
  const box = (await activeCard(page).boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y - 20);
  await page.mouse.up();
  await page.mouse.move(box.x + 100, box.y + 60);
  await page.mouse.move(box.x + 250, box.y + 60, { steps: 5 });
  await page.waitForTimeout(400);
  expect(await activeCard(page).evaluate((element) => getComputedStyle(element).transform)).toBe('none');
  await expect(page.getByText('20 of 20 swipes left')).toBeVisible();
});

test('the Battle Pass shows as active even when the account request fails', async ({ page }) => {
  await create(page.request);
  await page.goto('/battle-pass');
  await expect(page.getByRole('button', { name: 'Upgrade for $5 per month' })).toBeVisible();
  await page.route('**/api/me', (route) => route.abort());
  await page.getByRole('button', { name: 'Upgrade for $5 per month' }).click();
  await expect(page.getByText('Unlimited swipes')).toBeVisible();
});

test('a payment is confirmed on any page', async ({ page }) => {
  await create(page.request);
  await page.goto('/battle-pass?checkout=success');
  await expect(page.getByText('Payment received.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Upgrade/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Swipe' }).first().click();
  await page.request.post('/api/battle-pass/checkout');
  await expect(page.getByText('Battle Pass active. Swipes are unlimited.')).toBeVisible({ timeout: 8000 });
});

test('a long chat scrolls inside its panel, and crossing messages both arrive', async ({ page, browser }) => {
  const me = await create(page.request);
  const other = await admirer(browser, me.id, 'Casey');
  const { match } = await (await page.request.post('/api/swipe', { data: { target_id: other.me.id, direction: 'like' } })).json();
  const say = (request: APIRequestContext, body: string) =>
    request.post('/api/messages', { data: { match_id: match.id, client_id: crypto.randomUUID(), body, media_base64: null } });
  for (let i = 1; i <= 20; i++) await say(i % 2 ? page.request : other.context.request, `Message number ${i}`);

  await page.goto(`/matches/${match.id}`);
  const log = page.getByRole('log');
  await expect(log.getByText('Message number 20')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Send' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  await expectNoOverflow(page);

  // The other message is stored first, but this page has not polled for it when its own message goes out.
  let hold = true;
  await page.route(/\/api\/messages\?/, (route) => (hold ? route.abort() : route.continue()));
  await say(other.context.request, 'Theirs came first');
  await page.getByLabel('Message', { exact: true }).fill('Mine came second');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(log.getByText('Mine came second')).toBeVisible();
  hold = false;
  await expect(log.getByText('Theirs came first')).toBeVisible({ timeout: 8000 });
  await other.context.close();
});

test('a chat that the other player ended explains itself', async ({ page, browser }) => {
  const me = await create(page.request);
  const other = await admirer(browser, me.id, 'Casey');
  const { match } = await (await page.request.post('/api/swipe', { data: { target_id: other.me.id, direction: 'like' } })).json();
  await page.goto(`/matches/${match.id}`);
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
  await other.context.request.delete(`/api/matches/${match.id}`);
  await expect(page.getByText('This match no longer exists').last()).toBeVisible({ timeout: 8000 });
  await other.context.close();
});

test('phone landscape keeps the card and the controls on screen', async ({ page }) => {
  await create(page.request);
  await page.setViewportSize({ width: 667, height: 331 });
  await page.goto('/');
  await expect(activeCard(page)).toBeInViewport({ ratio: 0.99 });
  for (const name of ['Pass', 'Like']) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  await expectNoOverflow(page);
});

test('a new match opens even while the match list is slow', async ({ page, browser }) => {
  const me = await create(page.request);
  const other = await admirer(browser, me.id, 'Casey');
  await page.goto('/');
  await expect(activeCard(page).getByRole('heading', { name: 'Casey' })).toBeVisible();
  await page.route('**/api/matches', async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue().catch(() => {});
  });
  await page.getByRole('button', { name: 'Like' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Send a message' }).click();
  await expect(page.getByText(/^Loading the chat|^Loading matches/)).toBeVisible();
  await expect(page.getByText('This match no longer exists')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 10_000 });
  await other.context.close();
});

test('closing a dialog and sending a message keep keyboard focus', async ({ page, browser }) => {
  const me = await create(page.request);
  const other = await admirer(browser, me.id, 'Casey');
  await page.goto('/');
  await expect(activeCard(page).getByRole('heading', { name: 'Casey' })).toBeVisible();
  const like = page.getByRole('button', { name: 'Like' });
  await like.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Keep swiping' }).press('Enter');
  await expect(like).toBeFocused();
  await page.getByRole('link', { name: 'Matches' }).click();
  await page.getByRole('link', { name: /Casey/ }).click();
  await page.getByLabel('Message', { exact: true }).fill('Hello');
  const send = page.getByRole('button', { name: 'Send' });
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log').getByText('Hello')).toBeVisible();
  await expect(send).toBeFocused();
  await other.context.close();
});

test('in phone landscape an attached image leaves Send reachable', async ({ page, browser }) => {
  const me = await create(page.request);
  const other = await admirer(browser, me.id, 'Casey');
  const { match } = await (await page.request.post('/api/swipe', { data: { target_id: other.me.id, direction: 'like' } })).json();
  await page.setViewportSize({ width: 667, height: 331 });
  await page.goto(`/matches/${match.id}`);
  await page.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByAltText('Attached image')).toBeVisible();
  const send = page.getByRole('button', { name: 'Send' });
  await page.locator('.chat').evaluate((element) => { element.scrollTop = element.scrollHeight; scrollTo(0, document.documentElement.scrollHeight); });
  await expect(send).toBeInViewport({ ratio: 1 });
  await send.click();
  await expect(page.getByRole('log').getByAltText(/^Image/)).toHaveCount(1);
  await other.context.close();
});
