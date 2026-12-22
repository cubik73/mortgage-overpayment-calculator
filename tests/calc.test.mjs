// Checks the repayment maths in index.html. Run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The page has no build step, so pull payment() and run() straight out of its script.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.slice(html.indexOf('function payment'), html.indexOf('window.__calc'));
const { payment, run, paysBefore, nextReset, allowance } =
  new Function(`${src}; return { payment, run, paysBefore, nextReset, allowance };`)();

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
  assert.equal(rules({}).lumpMax(200), 17600);                         // £20,000 - 12 x £200
});

test('step-down cap keeps every row inside its allowance, and stops after the fixed rate', () => {
  const R = rules({ fm: 31, r0: 3, stepWanted: true });
  const c = run(P, RATE, N, 1600, 0, 'term', R.capFor(0), 31, 3);
  c.years.slice(0, R.fy).forEach((y, k) => assert.ok(y.fix <= R.amt(y) + 0.5, `row ${k}`));
  assert.ok(c.years.slice(1, R.fy).some(y => y.ex < 1600), 'a later fixed-rate row steps down');
  assert.equal(c.years[4].ex, 1600, 'full extra once the fixed rate has ended');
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
