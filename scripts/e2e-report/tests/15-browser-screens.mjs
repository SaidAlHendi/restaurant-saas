import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { t, assert, expectStatus, skip } from '../lib/runner.mjs';
import { Client } from '../lib/http.mjs';
import { config } from '../lib/config.mjs';
import { signup, email } from '../lib/helpers.mjs';

// Real-browser check of the front-end screens: log in as an owner in Chromium, open a screen, change
// the data through the API from "somewhere else", and require the open screen to update by itself
// (no reload, no click). Needs the web app running (WEB_URL) and Playwright. Skipped otherwise.
const F = 'Browser: screens update live';
const WAIT = Number(process.env.E2E_UI_MS ?? 6000);
let pw = null;
try { pw = createRequire('/opt/node-tools/')('playwright'); } catch { /* skipped */ }
try { pw ??= createRequire(import.meta.url)('playwright'); } catch { /* skipped */ }

const need = () => { if (!pw) skip('Playwright not installed'); };
const shots = new URL('../reports/screens/', import.meta.url).pathname;
const S = {}; // browser, page, owner client, names

async function ready() {
  need();
  if (S.page) return S;
  try { await fetch(config.webUrl, { signal: AbortSignal.timeout(3000) }); } catch { skip(`web app not reachable at ${config.webUrl}`); }
  mkdirSync(shots, { recursive: true });
  const s = await signup('ui');
  assert.ok(s.res.body?.accessToken, 'signup failed');
  S.owner = s.client.inBranch(s.res.body.branch.id);
  S.orgId = s.res.body.org.id;
  S.branchId = s.res.body.branch.id;
  S.browser = await pw.chromium.launch();
  S.page = await S.browser.newPage({ viewport: { width: 1280, height: 800 } });
  await S.page.goto(`${config.webUrl}/login`);
  await S.page.fill('input[name=email]', email('ui'));
  await S.page.fill('input[name=password]', config.password);
  await S.page.click('button[type=submit]');
  await S.page.waitForURL(/\/(dashboard|pos|kds)/, { timeout: 15000 });
  return S;
}

async function open(path) {
  const { page } = await ready();
  await page.goto(`${config.webUrl}${path}`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500); // let the screen's own socket connect
}

async function seeWithoutReload(text, shot) {
  const { page } = S;
  try {
    await page.getByText(text, { exact: false }).first().waitFor({ timeout: WAIT });
  } catch {
    await page.screenshot({ path: `${shots}${shot}-FAILED.png` });
    assert.fail(`"${text}" did not appear on the open screen within ${WAIT} ms (no reload)`);
  }
  await page.screenshot({ path: `${shots}${shot}.png` });
}

const uniq = (p) => `${p}${config.runId.replace(/[^a-z0-9]/gi, '').slice(0, 6)}`;

t('Owner', F, 'Dashboard > Staff: a new PIN-only employee appears without reload', async () => {
  await open('/dashboard/staff'); const name = uniq('Zstaff');
  expectStatus(await S.owner.post('/v1/staff/pin-only', { name, roleKey: 'cashier', allBranches: true, branchIds: [], pin: '4821' }), 201);
  await seeWithoutReload(name, 'staff');
});

t('Owner', F, 'Dashboard > Devices: a new POS device appears without reload', async () => {
  await open('/dashboard/devices'); const name = uniq('Zdevice');
  expectStatus(await S.owner.post('/v1/devices', { branchId: S.branchId, name }), 201);
  await seeWithoutReload(name, 'devices');
});

t('Owner', F, 'Dashboard > Menu > Tables: a new table appears without reload', async () => {
  await open('/dashboard/menu/tables'); const label = uniq('Ztable');
  expectStatus(await S.owner.post(`/v1/branches/${S.branchId}/tables`, { label }), 201);
  await seeWithoutReload(label, 'tables');
});

t('Owner', F, 'Dashboard > Menu > Categories: a new category appears without reload', async () => {
  await open('/dashboard/menu/categories'); const en = uniq('Zcat');
  expectStatus(await S.owner.post('/v1/categories', { name: { en } }), 201);
  await seeWithoutReload(en, 'categories');
});

t('Owner', F, 'Dashboard: renaming the restaurant updates the open screen', async () => {
  await open('/dashboard/settings/restaurant'); const name = uniq('Zrestaurant');
  expectStatus(await S.owner.patch('/v1/org/settings', { name }), 200);
  await seeWithoutReload(name, 'restaurant-name');
});

t('Owner', F, 'POS > Tables: a new table appears without reload', async () => {
  await open('/pos/tables'); const label = uniq('Zpos');
  expectStatus(await S.owner.post(`/v1/branches/${S.branchId}/tables`, { label }), 201);
  await seeWithoutReload(label, 'pos-tables');
});

t('Platform admin', F, 'A plan change reaches the open Billing screen without reload', async (ctx) => {
  if (!config.adminEmail) skip('no platform admin credentials');
  await open('/dashboard/billing');
  const before = await S.page.innerText('main').catch(() => S.page.innerText('body'));
  const admin = new Client();
  const login = await admin.post('/v1/admin/auth/login', { email: config.adminEmail, password: config.adminPassword });
  assert.ok(login.body?.accessToken, 'admin login failed');
  const a = new Client(login.body.accessToken);
  expectStatus(await a.post(`/v1/admin/orgs/${S.orgId}/activate`, { planKey: 'business', until: new Date(Date.now() + 30 * 86400_000).toISOString(), paid: false, note: 'e2e ui' }), 200);
  const start = Date.now(); let after = before;
  while (Date.now() - start < WAIT && after === before) { await S.page.waitForTimeout(250); after = await S.page.innerText('main').catch(() => S.page.innerText('body')); }
  await S.page.screenshot({ path: `${shots}billing.png` });
  assert.notEqual(after, before, 'Billing screen did not change after the admin changed the plan (no reload)');
  await a.post('/v1/admin/auth/logout', {}).catch(() => {});
});

t('Customer', F, 'Ready screen: an order turning ready appears without reload or polling', async (ctx) => {
  need();
  if (!ctx.cashier || !ctx.cola) skip('needs the shared restaurant from the earlier test files');
  const { page } = await ready();
  expectStatus(await ctx.owner.patch(`/v1/branches/${ctx.branchId}`, { pagerEnabled: true }), 200);
  const link = expectStatus(await ctx.owner.post(`/v1/branches/${ctx.branchId}/display-link/rotate`), [200, 201]);
  const polls = [];
  page.on('request', (r) => { if (r.url().includes('/v1/public/display/')) polls.push(Date.now()); });
  await page.goto(`${config.webUrl}/display/${link.body.token}`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(2000);
  const before = polls.length;
  const { orderBody, createOrder, setStatus } = await import('../lib/helpers.mjs');
  let order = expectStatus(await createOrder(ctx.cashier, ctx.branchId, orderBody([{ productId: ctx.cola.id, quantity: 1, modifierIds: [] }], { pagerNumber: 58 })), 201).body;
  order = expectStatus(await setStatus(ctx.cashier, ctx.branchId, order, 'preparing'), [200, 201]).body;
  expectStatus(await setStatus(ctx.cashier, ctx.branchId, order, 'ready'), [200, 201]);
  await seeWithoutReload('58', 'ready-screen');
  // Idle for longer than the old 4 s poll: a push-driven screen must not ask again by itself.
  const idleFrom = polls.length;
  await page.waitForTimeout(9000);
  assert.ok(polls.length === idleFrom, `the Ready screen polled ${polls.length - idleFrom} time(s) while idle`);
  assert.ok(polls.length > before, 'no refetch happened after the push');
});

t('Cashier', F, 'POS > Take payment: keypad enters the cash, no keyboard, Pay + print records and prints', async () => {
  const { page } = await ready();
  const { orderBody, createOrder, getOrder } = await import('../lib/helpers.mjs');
  const cat = expectStatus(await S.owner.post('/v1/categories', { name: { en: uniq('Zpaycat') } }), 201).body;
  const product = expectStatus(await S.owner.post('/v1/products', { categoryId: cat.id, name: { en: uniq('Zpayitem') }, priceMinor: 1610, isActive: true }), 201).body;
  let order = expectStatus(await createOrder(S.owner, S.branchId, orderBody([{ productId: product.id, quantity: 1, modifierIds: [] }])), 201).body;
  await open('/pos/orders');
  const dialog = page.getByRole('dialog');
  try {
    // The app opens in Arabic; the labels below are the English ones.
    await page.evaluate(() => localStorage.setItem('app.lang', 'en'));
    await open('/pos/orders');
    await page.getByText(`#${order.orderNumber}`, { exact: false }).first().click({ timeout: WAIT });
    await page.getByRole('button', { name: 'Pay', exact: true }).first().click({ timeout: WAIT });
    await dialog.getByText('Take payment').waitFor({ timeout: WAIT });
    // The cash amount is display-only: no text field, so no on-screen keyboard on a tablet.
    assert.equal(await dialog.locator('input').count(), 0, 'the payment window still has a text input (keyboard would open)');
    // Keypad: the first key replaces the pre-filled amount. 5 then 0 = 50, change = 50 - 16.10.
    await dialog.getByRole('button', { name: '5', exact: true }).click();
    await dialog.getByRole('button', { name: '0', exact: true }).click();
    await dialog.getByText('33.90').first().waitFor({ timeout: WAIT });
    await dialog.getByRole('button', { name: 'Record payment', exact: true }).waitFor({ timeout: WAIT });
    await page.screenshot({ path: `${shots}pos-take-payment.png` });
    // Printing goes through a short-lived hidden iframe; record what is put into it.
    await page.evaluate(() => {
      window.__printed = [];
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if (n.tagName === 'IFRAME') window.__printed.push(n.srcdoc ?? '');
      }).observe(document.body, { childList: true });
    });
    await dialog.getByRole('button', { name: 'Pay + print', exact: true }).click();
    await page.waitForFunction(() => window.__printed?.length > 0, null, { timeout: WAIT });
    const receipt = await page.evaluate(() => window.__printed[0]);
    assert.ok(receipt.includes('Zpayitem'), 'the printed receipt does not list the ordered item');
  } catch (err) {
    await page.screenshot({ path: `${shots}pos-take-payment-FAILED.png` });
    throw err;
  }
  order = (await getOrder(S.owner, S.branchId, order.id)).body;
  assert.equal(order.paymentStatus, 'paid', `order is "${order.paymentStatus}" after Pay + print`);
});

t('Owner', F, 'Closing the browser', async () => {
  if (S.browser) await S.browser.close();
  S.page = null;
});
