import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { dayKey, daySummary } from '../public/domain.js';

test('offline sales, independent counter sessions and shop balances', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'stockroom-test-'));
  const env = { ...process.env, SHOP_DB: join(folder, 'shop.sqlite'), SHOP_PORT: '0', SHOP_HOST: '127.0.0.1',
    SHOP_OWNER: 'owner', SHOP_OWNER_PASSWORD: 'test-owner' };
  let child;
  let base;
  const stop = async () => {
    if (child && child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  };
  t.after(async () => { await stop(); await rm(folder, { recursive: true, force: true }); });

  async function start() {
    child = spawn(process.execPath, ['server.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const lines = createInterface({ input: child.stdout });
    const line = await Promise.race([
      once(lines, 'line').then(([message]) => message),
      once(child, 'exit').then(([code]) => { throw Error('Shop server exited with code ' + code); }),
    ]);
    lines.close();
    base = line.match(/http:\/\/[^ ]+/)?.[0];
    assert.ok(base);
  }

  await start();
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Stockroom<\/title>/);
  const call = async (path, body, token, expected = 200) => {
    const response = await fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  };
  const login = (username, password, device) => call('login', { username, password, device, label: device });
  const sync = (token, events = []) => call('sync', { events }, token);
  const event = (type, data, time = Date.now()) => ({ id: randomUUID(), time, type, data });

  const { token: owner } = await login('owner', 'test-owner', 'owner-desktop');
  await call('users', { username: 'counter', name: 'Counter Staff', password: 'test-counter' }, owner, 201);
  const { token: phoneA } = await login('counter', 'test-counter', 'phone-001');
  const { token: phoneB } = await login('counter', 'test-counter', 'phone-002');
  assert.notEqual(phoneA, phoneB);

  const product = event('product', { name: 'Apple battery', model: 'iPhone 13 Pro', variant: 'Interlink A+', price: 85000, opening: 4 });
  const customer = event('customer', { name: 'City Mobile', phone: '', opening: 0 });
  const supplier = event('supplier', { name: 'Battery Supply', phone: '', opening: 0 });
  const moneyIn = event('float', { amount: 50000, reason: 'Opening cash' });
  const initial = await sync(owner, [product, customer, supplier, moneyIn]);
  assert.equal(initial.accepted.length, 4);

  const yesterday = Date.now() - 86_400_000;
  const offlineSale = event('sale', { customer: customer.id, lines: [{ product: product.id, quantity: 3, price: 70000 }],
    amount: 100000, method: 'cash' }, yesterday);
  const otherSale = event('sale', { customer: '', lines: [{ product: product.id, quantity: 2, price: 70000 }],
    amount: 140000, method: 'bank' });
  assert.deepEqual((await sync(phoneB, [otherSale])).accepted, [otherSale.id]);
  assert.deepEqual((await sync(phoneA, [offlineSale])).accepted, [offlineSale.id]);
  assert.deepEqual((await sync(phoneA, [offlineSale])).accepted, [offlineSale.id]);

  const afterSales = (await sync(owner)).state;
  assert.equal(afterSales.products[product.id].stock, -1);
  assert.equal(afterSales.customers[customer.id].due, 110000);
  assert.equal(afterSales.drawer, 150000);
  assert.equal(afterSales.sales[offlineSale.id].lines[0].price, 70000);
  assert.equal(daySummary(afterSales, dayKey(yesterday)).sales, 210000);
  assert.equal(daySummary(afterSales, dayKey()).pendingBank, 140000);

  const collection = event('collection', { customer: customer.id, amount: 40000, method: 'cash' });
  const delivery = event('delivery', { supplier: supplier.id, lines: [{ product: product.id, quantity: 20 }],
    invoice: 120000, amount: 35000, method: 'cash' });
  const invalidWithdrawal = event('withdrawal', { amount: 1000, reason: 'Owner only' });
  const staffResult = await sync(phoneA, [collection, delivery, invalidWithdrawal]);
  assert.deepEqual(staffResult.accepted, [collection.id, delivery.id]);
  assert.deepEqual(staffResult.rejected.map((result) => result.id), [invalidWithdrawal.id]);

  const withdrawal = event('withdrawal', { amount: 20000, reason: 'Cash taken by owner' });
  const confirmation = event('bankConfirm', { transfer: otherSale.id });
  const updated = (await sync(owner, [withdrawal, confirmation])).state;
  assert.equal(updated.products[product.id].stock, 19);
  assert.equal(updated.customers[customer.id].due, 70000);
  assert.equal(updated.suppliers[supplier.id].due, 85000);
  assert.equal(updated.drawer, 135000);
  assert.equal(daySummary(updated, dayKey()).received, 180000);

  await call('logout', {}, phoneA);
  await call('sync', { events: [] }, phoneA, 401);
  assert.equal((await sync(phoneB)).state.products[product.id].stock, 19);
  await stop();
  await start();
  const reopened = (await sync(owner)).state;
  assert.deepEqual(reopened, updated);
});
