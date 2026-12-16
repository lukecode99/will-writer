/**
 * Worker tests for the print-and-post money path.
 *
 * Runs worker/src/index.js directly in Node (22+ has fetch, FormData, File and
 * Web Crypto) against an in-memory KV and a fake fetch that stands in for
 * Stripe and Intelliprint. Nothing leaves the machine.
 *
 * Covers the three launch blockers that live in the worker:
 *   - the daily cap must not strand a RESERVED lock (and nor must a thrown fetch);
 *   - the scheduled sweep refunds paid print orders that never printed, and
 *     leaves printed, recent and download orders alone;
 *   - the iOS return path: /order with returnTo:'app' and the /return bounce.
 */
import worker from '../worker/src/index.js';

let passed = 0;
let failed = 0;
function check(name, cond, detail) {
  if (cond) {
    passed++;
    console.log(`PASS  ${name}`);
  } else {
    failed++;
    console.log(`FAIL  ${name}${detail !== undefined ? '  -> ' + JSON.stringify(detail) : ''}`);
  }
}

/* ---- in-memory KV with metadata and list() --------------------------- */
function makeKV() {
  const m = new Map();
  return {
    _m: m,
    async get(k) { return m.has(k) ? m.get(k).value : null; },
    async put(k, value, opts = {}) { m.set(k, { value: String(value), metadata: opts.metadata }); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '', cursor } = {}) {
      const keys = [...m.keys()].filter(k => k.startsWith(prefix)).sort()
        .map(name => ({ name, metadata: m.get(name).metadata }));
      return { keys, list_complete: true, cursor: undefined };
    },
  };
}

/* ---- fake Stripe + Intelliprint ------------------------------------- */
const stripeSessions = new Map();
const refunds = [];
let intelliprint = 'ok'; // 'ok' | 'fail' | 'throw'
let lastCheckoutParams = null;
let prints = 0;

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const res = (obj, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.startsWith('https://api.stripe.com/v1/checkout/sessions/')) {
    const id = url.split('/').pop();
    const s = stripeSessions.get(id);
    return s ? res(s) : res({ error: { message: 'no such session' } }, 404);
  }
  if (url === 'https://api.stripe.com/v1/checkout/sessions') {
    lastCheckoutParams = new URLSearchParams(init.body);
    return res({ id: 'cs_test_new123456', url: 'https://checkout.stripe.com/c/pay/cs_test_new123456' });
  }
  if (url === 'https://api.stripe.com/v1/refunds') {
    const p = new URLSearchParams(init.body);
    refunds.push({ pi: p.get('payment_intent'), key: init.headers['Idempotency-Key'] });
    return res({ id: 're_1', status: 'succeeded' });
  }
  if (url.startsWith('https://api.intelliprint.net/')) {
    if (intelliprint === 'throw') throw new TypeError('network down');
    if (intelliprint === 'fail') return res({ error: { code: 'bad' } }, 500);
    prints++;
    return res({ id: `letter_${prints}` });
  }
  throw new Error(`unexpected fetch ${url}`);
};

function paidSession(id, extra = {}) {
  const s = {
    id,
    payment_status: 'paid',
    amount_total: 1499,
    currency: 'gbp',
    payment_intent: `pi_${id}`,
    metadata: { app: 'sortedwill', product: 'print' },
    customer_details: { email: 'buyer@example.com' },
    ...extra,
  };
  stripeSessions.set(id, s);
  return s;
}

const env = () => ({
  ORDERS: makeKV(),
  STRIPE_SECRET_KEY: 'sk_test_x',
  INTELLIPRINT_API_KEY: 'key_x',
  PRICE_PENCE: '1499',
  DOWNLOAD_PENCE: '1000',
  DAILY_CAP: '2',
  APP_ORIGIN: 'https://sortedwill.co.uk',
  REFUND_AFTER_HOURS: '48',
});

const ctx = { waitUntil: p => p };

function sendReq(sessionId) {
  const form = new FormData();
  form.append('file', new File([new Uint8Array([37, 80, 68, 70])], 'will.pdf', { type: 'application/pdf' }));
  form.append('sessionId', sessionId);
  form.append('name', 'A Person');
  form.append('line', '1 High Street, Town');
  form.append('postcode', 'AB1 2CD');
  form.append('country', 'GB');
  return new Request('https://w.example/send', { method: 'POST', body: form });
}
async function send(e, sessionId) {
  const r = await worker.fetch(sendReq(sessionId), e, ctx);
  return { status: r.status, body: await r.json() };
}
const today = () => new Date().toISOString().slice(0, 10);

/* ---- Blocker 3: daily cap leaves no lock ----------------------------- */
{
  const e = env();
  paidSession('cs_cap_1');
  await e.ORDERS.put(`count:${today()}`, '2');
  const r = await send(e, 'cs_cap_1');
  check('daily cap returns 429', r.status === 429 && r.body.error === 'daily_cap', r);
  check('daily cap leaves no RESERVED lock', (await e.ORDERS.get('fulfilled:cs_cap_1')) === null);
  await e.ORDERS.put(`count:${today()}`, '0'); // the cap resets
  const again = await send(e, 'cs_cap_1');
  check('retry after the cap resets prints (not 409)', again.status === 200 && again.body.ok, again);
}
{
  const e = env();
  paidSession('cs_throw_1');
  intelliprint = 'throw';
  const r = await send(e, 'cs_throw_1');
  intelliprint = 'ok';
  check('a thrown Intelliprint fetch returns 502', r.status === 502, r);
  check('a thrown Intelliprint fetch releases the lock', (await e.ORDERS.get('fulfilled:cs_throw_1')) === null);
  const again = await send(e, 'cs_throw_1');
  check('retry after a thrown fetch prints', again.status === 200 && again.body.ok, again);
  const dup = await send(e, 'cs_throw_1');
  check('a repeat /send reuses the letter, no second print', dup.body.reused === true && dup.body.letterId === again.body.letterId, dup);
}
{
  const e = env();
  paidSession('cs_fail_1');
  intelliprint = 'fail';
  await send(e, 'cs_fail_1');
  intelliprint = 'ok';
  check('an Intelliprint error releases the lock', (await e.ORDERS.get('fulfilled:cs_fail_1')) === null);
}

/* ---- Blocker 2: the refund sweep ------------------------------------ */
{
  const e = env();
  const now = Math.floor(Date.now() / 1000);
  const old = now - 49 * 3600;
  // overdue, never printed -> refund
  paidSession('cs_unclaimed_1');
  await e.ORDERS.put('paid:cs_unclaimed_1', String(old), { metadata: { paidAt: old, product: 'print' } });
  // overdue, legacy record with no metadata -> still refunded
  paidSession('cs_legacy_1');
  await e.ORDERS.put('paid:cs_legacy_1', String(old));
  // overdue but printed -> no refund, queue cleared
  paidSession('cs_printed_1');
  await e.ORDERS.put('paid:cs_printed_1', String(old), { metadata: { paidAt: old, product: 'print' } });
  await e.ORDERS.put('fulfilled:cs_printed_1', 'letter_x');
  // recent, never printed -> wait
  paidSession('cs_recent_1');
  await e.ORDERS.put('paid:cs_recent_1', String(now - 3600), { metadata: { paidAt: now - 3600, product: 'print' } });
  // overdue download -> never refunded
  paidSession('cs_download_1', { amount_total: 1000, metadata: { app: 'sortedwill', product: 'download' } });
  await e.ORDERS.put('paid:cs_download_1', String(old), { metadata: { paidAt: old, product: 'download' } });
  // overdue, mid-print reservation -> left for a person
  paidSession('cs_stuck_1');
  await e.ORDERS.put('paid:cs_stuck_1', String(old), { metadata: { paidAt: old, product: 'print' } });
  await e.ORDERS.put('fulfilled:cs_stuck_1', 'RESERVED');

  refunds.length = 0;
  const pending = [];
  const origError = console.error;
  console.error = () => {}; // the stuck reservation logs an error by design
  await worker.scheduled({ cron: '0 * * * *' }, e, { waitUntil: p => pending.push(p) });
  await Promise.all(pending);
  console.error = origError;

  const refunded = refunds.map(r => r.pi).sort();
  check('sweep refunds the overdue unprinted orders only',
    JSON.stringify(refunded) === JSON.stringify(['pi_cs_legacy_1', 'pi_cs_unclaimed_1']), refunded);
  check('refunds carry an idempotency key per session',
    refunds.every(r => r.key && r.key.startsWith('sortedwill-refund-cs_')), refunds);
  check('a refunded order is marked REFUNDED', (await e.ORDERS.get('fulfilled:cs_unclaimed_1')) === 'REFUNDED');
  check('a refunded order leaves the queue', (await e.ORDERS.get('paid:cs_unclaimed_1')) === null);
  check('a printed order leaves the queue, unrefunded', (await e.ORDERS.get('paid:cs_printed_1')) === null);
  check('a recent order stays queued', (await e.ORDERS.get('paid:cs_recent_1')) !== null);
  check('a download order is dropped, unrefunded', (await e.ORDERS.get('paid:cs_download_1')) === null);
  check('a stuck reservation stays queued for a person', (await e.ORDERS.get('paid:cs_stuck_1')) !== null);

  const late = await send(e, 'cs_unclaimed_1');
  check('/send after a refund is refused with 410, nothing printed', late.status === 410 && late.body.error === 'refunded', late);
}

/* ---- Blocker 1: the iOS return path --------------------------------- */
{
  const e = env();
  const r = await worker.fetch(new Request('https://w.example/order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ product: 'print', returnTo: 'app' }),
  }), e, ctx);
  check('/order for the app returns a checkout url', r.status === 200);
  check('app checkout returns to the worker /return',
    lastCheckoutParams.get('success_url') === 'https://w.example/return?session_id={CHECKOUT_SESSION_ID}',
    lastCheckoutParams.get('success_url'));
  await worker.fetch(new Request('https://w.example/order', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ product: 'print' }),
  }), e, ctx);
  check('web checkout still returns to the site',
    lastCheckoutParams.get('success_url') === 'https://sortedwill.co.uk/?session_id={CHECKOUT_SESSION_ID}',
    lastCheckoutParams.get('success_url'));

  const ret = await worker.fetch(new Request('https://w.example/return?session_id=cs_test_abc12345XYZ'), e, ctx);
  check('/return bounces a paid session to the app scheme',
    ret.status === 302 && ret.headers.get('Location') === 'sortedwill://paid?session_id=cs_test_abc12345XYZ',
    ret.headers.get('Location'));
  const evil = await worker.fetch(new Request('https://w.example/return?session_id=' + encodeURIComponent('x"><script>')), e, ctx);
  check('/return never passes through a malformed id',
    evil.headers.get('Location') === 'sortedwill://cancelled', evil.headers.get('Location'));
  const cancelled = await worker.fetch(new Request('https://w.example/return?cancelled=1'), e, ctx);
  check('/return on cancel goes to sortedwill://cancelled', cancelled.headers.get('Location') === 'sortedwill://cancelled');
}

/* ---- upload-free paid check used by the iOS app ---------------------- */
{
  const e = env();
  paidSession('cs_verify_print');
  const verify = async body => {
    const r = await worker.fetch(new Request('https://w.example/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), e, ctx);
    return r.status;
  };
  check('/verify confirms a paid print session when asked for print', (await verify({ sessionId: 'cs_verify_print', product: 'print' })) === 200);
  check('/verify still refuses a print session as a download', (await verify({ sessionId: 'cs_verify_print' })) === 402);
  check('/verify refuses an unknown session', (await verify({ sessionId: 'cs_nope', product: 'print' })) === 402);
}

console.log(`\n${passed + failed} checks, ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
