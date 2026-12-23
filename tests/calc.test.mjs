// Checks the repayment maths in js/app.js. Run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The page has no build step, so pull payment() and run() straight out of its script.
const html = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const src = html.slice(html.indexOf('function payment'), html.indexOf('window.__calc'));
const { payment, run, paysBefore, nextReset, allowance, fit } =
  new Function(`${src}; return { payment, run, paysBefore, nextReset, allowance, fit };`)();

const P = 200000, RATE = 4.29, N = 300;
const base = run(P, RATE, N, 0, 0);

test('standard repayment matches the annuity formula', () => {
  assert.ok(Math.abs(base.pay - 1087.96) < 0.01);
  assert.equal(base.months, N);
  assert.ok(Math.abs(base.years.at(-1).end) < 0.01);
  assert.equal(payment(12000, 0, 12), 1000); // zero interest
});

test('shorten term: £200 a month cuts the term, payment unchanged', () => {
  const t = run(P, RATE, N, 200, 0);
  assert.equal(t.months, 227);
  assert.equal(t.pay, base.pay);
  assert.ok(t.interest < base.interest);
});

test('lower payment: term never changes, even with very large overpayments', () => {
  for (const [extra, lump] of [[200, 0], [0, 20000], [2000, 50000], [0, 250000]]) {
    const p = run(P, RATE, N, extra, lump, 'pay');
    assert.equal(p.months, N, `extra ${extra}, lump ${lump}`);
    assert.ok(Math.abs(p.years.at(-1).end) < 0.01);
    assert.ok(p.interest <= base.interest);
  }
  const l = run(P, RATE, N, 0, 20000, 'pay');
  assert.ok(Math.abs(l.years[0].pay - payment(180000, RATE / 1200, N)) < 1e-6);
});

const rules = o => allowance({ P, rate: RATE, n: N, a: 0.1, fm: 59, r0: 0, ...o });

test('allowance rows: part year to the reset, then whole years, cut at the fixed-rate end', () => {
  const { nk, fy } = rules({ fm: 31, r0: 3 });
  assert.deepEqual([0, 1, 2, 3, 4].map(nk), [3, 12, 12, 4, 0]);
  assert.equal(fy, 4);
  assert.equal(rules({ fm: 0 }).fy, 0);
});

test('monthly limit is the largest amount that fits every fixed-rate row', () => {
  for (const o of [{}, { stepWanted: true }, { r0: 5, prior: 8000, stepWanted: true }, { origLoan: 250000 }]) {
    const R = rules(o), max = R.monMax(0);
    assert.ok(R.ok(max, 0), `fits at ${max}`);
    assert.ok(!R.ok(max + 1, 0), `too much at ${max + 1}`);
  }
  assert.equal(rules({ stepWanted: true }).monMax(0), 1666);          // £20,000 / 12
  assert.ok(rules({}).monMax(0) < 1666);                               // flat amount: later, smaller rows bind
  assert.equal(rules({ r0: 5, prior: 8000, stepWanted: true }).monMax(0), 2400); // (£20,000 - £8,000) / 5
});

test('already overpaid more than the allowance leaves no room', () => {
  const R = rules({ r0: 5, prior: 25000 });
  assert.equal(R.monMax(0), 0);
  assert.equal(R.lumpMax(0), 0);
  assert.equal(rules({ r0: 5 }).lumpMax(200), 19000);                  // £20,000 - 5 x £200
});

test('step-down cap keeps every row inside its allowance, and never steps back up', () => {
  const R = rules({ fm: 31, r0: 3, stepWanted: true });
  const c = run(P, RATE, N, 1600, 0, 'term', R.capFor(0), 31, 3);
  c.years.slice(0, R.fy).forEach((y, k) => assert.ok(y.fix <= R.amt(y) + 0.5, `row ${k}`));
  assert.ok(c.years.slice(1, R.fy).some(y => y.ex < 1600), 'a later fixed-rate row steps down');
  assert.equal(c.years[4].ex, c.years[3].ex, 'stays at the lower amount once the fixed rate has ended');
});

test('payments before a date count from next month on today\'s day', () => {
  const today = new Date(2026, 11, 22);
  assert.equal(paysBefore(today, 2027, 3, 1), 2);    // 22 Jan, 22 Feb
  assert.equal(paysBefore(today, 2027, 3, 25), 3);   // ... and 22 Mar
  assert.equal(paysBefore(today, 2027, 1, 22), 0);   // a payment on the date itself doesn't count
  assert.equal(paysBefore(today, 2026, 6, 1), 0);    // date in the past
});

test('a reset day past the end of its month stays in that month', () => {
  const today = new Date(2026, 11, 22), ymd = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
  const apr = nextReset(today, 31, 3);                     // "31 April" means the last day of April
  assert.equal(ymd(apr.next), '2027-4-30');
  assert.equal(apr.r0, 4);                                 // 22 Jan, Feb, Mar, Apr
  assert.equal(ymd(nextReset(today, 29, 1).next), '2027-2-28'); // 29 Feb in a non-leap year
  assert.equal(ymd(nextReset(new Date(2027, 11, 22), 29, 1).next), '2028-2-29'); // leap year keeps it
  assert.equal(ymd(nextReset(today, 1, 0).next), '2027-1-1');
});

test('moving allowance-year boundaries changes rows, not results', () => {
  const plain = run(P, RATE, N, 200, 0);
  const shifted = run(P, RATE, N, 200, 0, 'term', null, 0, 3);
  assert.deepEqual(shifted.years.slice(0, 4).map(y => y.m), [3, 15, 27, 39]);
  assert.equal(shifted.months, plain.months);
  assert.ok(Math.abs(shifted.interest - plain.interest) < 1e-6);
});

test('a lump sum paid before the reset uses this year\'s allowance, even with no payment left in it', () => {
  // 22 December with a 1 January reset: next payment is 22 January
  const { r0 } = nextReset(new Date(2026, 11, 22), 1, 0);
  assert.equal(r0, 0);
  assert.equal(rules({ r0 }).lumpMax(200), 20000);                     // January's extras use next year's allowance
  assert.equal(rules({ r0, prior: 20000 }).lumpMax(0), 0);             // this year's allowance already used up
  assert.equal(rules({ r0, prior: 20000, stepWanted: true }).monMax(0), 1666); // but next year's is untouched
  const y = run(P, RATE, N, 200, 20000, 'term', null, 59, r0).years;
  assert.deepEqual([y[0].over, y[0].interest, y[1].start, y[1].over], [20000, 0, 180000, 2400]);
});

test('a lump sum is still limited when the fixed rate ends before the next payment', () => {
  assert.equal(rules({ fm: 0, fixedNow: true }).lumpMax(0), 20000);
  assert.equal(rules({ fm: 0, fixedNow: true }).monMax(0), Infinity);
});

test('a big extra before a near reset does not come back after the fixed rate', () => {
  const R = rules({ fm: 59, r0: 1, stepWanted: true });
  assert.equal(R.monMax(0), 20000);
  const c = run(P, RATE, N, 20000, 0, 'term', R.capFor(0), 59, 1);
  assert.equal(c.months, 100);                                         // 8y 4m, not 5y 3m
  c.years.slice(1).forEach((y, k) => assert.ok(y.ex <= c.years[k].ex, `row ${k + 1} never goes up`));
});

test('typing a new balance digit by digit gives the monthly extra back', () => {
  const want = { mon: 200, lump: 0 };
  const typed = [2, 25, 250, 2500, 25000, 250000].map(P => fit(want, rules({ P, r0: 0, stepWanted: true }), 'mon').mon);
  assert.equal(typed[0], 0);
  assert.equal(typed.at(-1), 200);
  assert.deepEqual(want, { mon: 200, lump: 0 });
});

test('the amount edited last is the one that gives way', () => {
  const R = rules({ r0: 5 });
  assert.deepEqual(fit({ mon: 200, lump: 30000 }, R, 'lump'), { mon: 200, lump: 19000 });
  assert.deepEqual(fit({ mon: 9000, lump: 19000 }, R, 'mon'), { mon: 200, lump: 19000 });
});

test('a lump sum as big as the balance clears the mortgage now', () => {
  const t = run(P, RATE, N, 0, 500000);
  assert.deepEqual([t.months, t.interest, t.years[0].over], [0, 0, P]);
});

test('no rate after the fix, or the same one, changes nothing', () => {
  for (const mode of ['term', 'pay']) {
    const one = run(P, RATE, N, 200, 5000, mode, null, 59, 3), same = run(P, RATE, N, 200, 5000, mode, null, 59, 3, true, RATE);
    assert.deepEqual(same, one);
    assert.equal(one.pay2, null);
  }
});

test('a new rate after the fix resets the payment and still clears the mortgage on time', () => {
  for (const after of [0, 2.5, 6.75, 12]) {
    const b = run(P, RATE, N, 0, 0, 'term', null, 60, 0, true, after);
    // Own ledger: 60 payments at the first rate, then a new annuity on what's left
    let bal = P, int = 0;
    for (let m = 0; m < 60; m++) { const x = bal * RATE / 1200; int += x; bal += x - base.pay; }
    const pay2 = payment(bal, after / 1200, N - 60);
    assert.ok(Math.abs(b.pay2 - pay2) < 1e-6, `payment at ${after}%`);
    assert.ok(Math.abs(b.interest - (int + pay2 * (N - 60) - bal)) < 0.01, `interest at ${after}%`);
    assert.equal(b.months, N);
  }
});

test('a new rate after the fix: shortening keeps the usual payment, lowering keeps the term', () => {
  const at = (mode, x) => run(P, RATE, N, x, 0, mode, null, 59, 3, true, 6.75);
  const b = at('term', 0), t = at('term', 200), p = at('pay', 200);
  assert.equal(t.pay2, b.pay2);
  assert.ok(t.months < N && t.interest < p.interest && p.interest < b.interest);
  assert.equal(p.months, N);
  assert.ok(p.pay2 < b.pay2);
  assert.ok(Math.abs(p.years.at(-1).end) < 0.01);
  // The row the change falls in shows both payments
  assert.deepEqual(t.years.filter(y => y.pay2).map(y => [y.pay, y.pay2]), [[t.pay, t.pay2]]);
});

test('a fix with no payments left on it uses the new rate from the first payment', () => {
  const t = run(P, RATE, N, 0, 0, 'term', null, 0, 0, true, 6);
  assert.ok(Math.abs(t.pay - payment(P, 0.005, N)) < 1e-9);
});
