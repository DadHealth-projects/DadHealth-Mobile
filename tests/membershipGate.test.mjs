import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../lib/membershipGate.ts', import.meta.url), 'utf8');
const code = stripTypeScriptTypes(source).replace('export function watchMembership', 'function watchMembership');
const active = { isPro: true, currentPeriodEnd: null };
const denied = { isPro: false, currentPeriodEnd: null };
const flush = () => Promise.resolve();

function harness() {
  const requests = [], modes = [];
  let now = 1000, next = 0;
  const timers = new Map();
  const { watchMembership } = runInNewContext(code + '\n;({watchMembership})', {
    Date: { now: () => now, parse: Date.parse },
    setTimeout(fn, ms) {
      assert.ok(ms > 0 && ms <= 2147483647);
      timers.set(++next, { at: now + ms, fn });
      return next;
    },
    clearTimeout(id) { timers.delete(id); },
  });
  const gate = watchMembership('a', (owner, freeze) => {
    assert.equal(owner, 'a');
    assert.equal(freeze, false);
    return new Promise((resolve, reject) => requests.push({ resolve, reject }));
  }, mode => modes.push(mode), 15000);
  function advance(ms) {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now && timers.delete(id)) timer.fn();
    }
  }
  return { gate, modes, requests, timers, advance };
}

test('canonical access works without a provider date and resume checks are shared', async () => {
  const { gate, modes, requests } = harness();
  gate.resume();
  assert.equal(requests.length, 1);
  assert.deepEqual(modes, []);
  requests[0].resolve(active);
  await flush();
  assert.deepEqual(modes, ['member']);
  gate.resume();
  gate.resume();
  assert.equal(requests.length, 2);
  requests[1].resolve(denied);
  await flush();
  assert.deepEqual(modes, ['member', 'recovery']);
});

test('recovery owns retries and accepts only its current account', async () => {
  const { gate, modes, requests } = harness();
  requests[0].resolve(denied);
  await flush();
  gate.resume();
  gate.verified('b', null);
  assert.deepEqual(modes, ['recovery']);
  assert.equal(requests.length, 1);
  gate.verified('a', null);
  assert.deepEqual(modes, ['recovery', 'member']);
});

test('timeout and late success cannot unlock the app', async () => {
  const { requests, advance, modes } = harness();
  advance(15000);
  requests[0].resolve(active);
  await flush();
  assert.deepEqual(modes, ['recovery']);
});

test('failed and malformed responses never grant membership', async () => {
  for (const value of [null, {}, { isPro: 'true' }, Error('offline')]) {
    const { requests, modes } = harness();
    if (value instanceof Error) requests[0].reject(value);
    else requests[0].resolve(value);
    await flush();
    assert.deepEqual(modes, ['recovery']);
  }
});

test('logout ignores pending status and stale recovery callbacks', async () => {
  const { gate, requests, modes, timers } = harness();
  gate.dispose();
  requests[0].resolve(active);
  await flush();
  assert.deepEqual(modes, []);
  assert.equal(timers.size, 0);
  const other = harness();
  other.requests[0].resolve(denied);
  await flush();
  other.gate.dispose();
  other.gate.verified('a', null);
  assert.deepEqual(other.modes, ['recovery']);
});

test('expiry suspends access while the server checks independent grants', async () => {
  const { requests, modes, advance } = harness();
  requests[0].resolve({ ...active, currentPeriodEnd: new Date(2000).toISOString() });
  await flush();
  advance(999);
  assert.equal(requests.length, 1);
  advance(1);
  assert.deepEqual(modes, ['member', 'checking']);
  requests[1].resolve(active);
  await flush();
  assert.deepEqual(modes, ['member', 'checking', 'member']);
});

test('long billing periods avoid timer overflow and clean up on logout', async () => {
  const { gate, requests, timers, advance } = harness();
  requests[0].resolve({ ...active, currentPeriodEnd: new Date(31536000000).toISOString() });
  await flush();
  advance(2147483647);
  assert.equal(requests.length, 1);
  assert.equal(timers.size, 1);
  gate.dispose();
  assert.equal(timers.size, 0);
});

test('expiry during a pending foreground check blocks access without duplicate requests', async () => {
  const { gate, requests, modes, advance } = harness();
  requests[0].resolve({ ...active, currentPeriodEnd: new Date(2000).toISOString() });
  await flush();
  gate.resume();
  advance(1000);
  assert.equal(requests.length, 2);
  assert.deepEqual(modes, ['member', 'checking']);
  requests[1].resolve(denied);
  await flush();
  assert.deepEqual(modes, ['member', 'checking', 'recovery']);
});
test('release and development require explicit membership opt-in',()=>{
  const app=readFileSync(new URL('../App.js',import.meta.url),'utf8');
  const expression=app.match(/const gateEnabled = ([^;]+);/);
  assert.ok(expression);
  for(const __DEV__ of [false,true]) for(const flag of [undefined,'0','true','1']) {
    assert.equal(runInNewContext(expression[1],{__DEV__,process:{env:{EXPO_PUBLIC_P03_MEMBERSHIP_GATE:flag}}}),flag==='1');
  }
});
