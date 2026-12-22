// Checks the repayment maths in index.html. Run with: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The page has no build step, so pull payment() and run() straight out of its script.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.slice(html.indexOf('function payment'), html.indexOf('window.__calc'));
const { payment, run } = new Function(`${src}; return { payment, run };`)();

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

test('per-year cap keeps fixed-rate overpayments inside a 10% allowance', () => {
  const fm = 31, r0 = 3; // fixed for 31 payments, allowance resets after 3
  const bs = k => (k === 0 ? 0 : r0 + 12 * (k - 1));
  const nk = k => Math.max(0, Math.min(bs(k + 1), fm) - bs(k));
  const cap = (y, k) => (bs(k) < fm ? (y.start * 0.1) / nk(k) : Infinity);
  const c = run(P, RATE, N, 1600, 0, 'term', cap, fm, r0);
  assert.deepEqual([0, 1, 2, 3].map(nk), [3, 12, 12, 4]);
  c.years.slice(0, 4).forEach((y, k) => assert.ok(y.fix <= y.start * 0.1 + 0.5, `row ${k}`));
  assert.ok(c.years[4].over > c.years[4].fix || c.years[4].fix === 0); // no cap after the fixed rate
});

test('moving allowance-year boundaries changes rows, not results', () => {
  const plain = run(P, RATE, N, 200, 0);
  const shifted = run(P, RATE, N, 200, 0, 'term', null, 0, 3);
  assert.deepEqual(shifted.years.slice(0, 4).map(y => y.m), [3, 15, 27, 39]);
  assert.equal(shifted.months, plain.months);
  assert.ok(Math.abs(shifted.interest - plain.interest) < 1e-6);
});
