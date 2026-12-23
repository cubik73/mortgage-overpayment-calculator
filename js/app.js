{
const $ = id => document.getElementById(id);
const gbp = n => '£' + Math.round(n).toLocaleString('en-GB');
const dur = m => { const y = Math.floor(m / 12), r = m % 12; return [y && y + 'y', r && r + 'm'].filter(Boolean).join(' ') || '0m'; };

// Standard repayment amount for balance P, monthly rate i, n months
function payment(P, i, n) { return n <= 0 ? P : i === 0 ? P / n : P * i / (1 - (1 + i) ** -n); }

// Month-by-month run. mode 'term': normal payment stays fixed, so overpayments cut the term.
// mode 'pay': payment is recalculated every month on the balance and months left, so the term never changes.
// To keep it that way, an overpayment never takes more than 1/k of the balance (k = months left), so it can't clear it early.
// cap(y, k), if given, is the most monthly extra allowed in row k (y.start is that row's opening balance).
// Once the extra has stepped down it stays down, including after the fixed rate ends.
// fm = payments left on the fixed rate; y.fix counts overpayments made in those months.
// r0 = payments before the next allowance reset. Row 0 runs from today to that reset and takes the lump sum;
// it can hold no payments at all (r0 = 0). Later rows are 12 months each. r0 = null gives plain 12-month rows.
// fixedNow = is the fixed rate still running today (so the lump sum counts towards y.fix)?
// after = the yearly rate once those fm payments are made; null keeps the same rate all the way.
// When the rate changes, the lender works out a new payment. In mode 'term' that's the payment you'd have had
// without overpaying, so "keep paying the normal amount" still holds and the term never gets longer.
function run(P, annual, n, extra, lump, mode = 'term', cap = null, fm = 0, r0 = null, fixedNow = fm > 0, after = null) {
  const i1 = annual / 1200, i2 = after === null ? i1 : after / 1200, keep = mode === 'pay';
  let i = fm > 0 ? i1 : i2, pay2 = null;
  let pay = payment(P, i, n);
  let b = P, m = 0, interest = 0, years = [], y = null, tapered = 0, ex = extra;
  const row = () => { y = { start: b, over: 0, fix: 0, interest: 0, ex: 0, pay, end: b, m }; years.push(y); };
  row();
  if (lump) { const l = Math.min(lump, keep ? b * (1 - 1 / n) : b); if (keep) tapered += lump - l; b -= l; y.over += l; if (fixedNow) y.fix += l; }
  if (keep) y.pay = pay = payment(b, i, n);
  y.end = b;
  while (keep ? m < n : b > 0.005 && m < 1200) {
    if (r0 === null ? m && m % 12 === 0 : m >= r0 && (m - r0) % 12 === 0) row();
    const k = n - m;
    if (m === fm && i !== i2) {
      // Balance at this point without any overpayments
      const g = (1 + i) ** m, usual = i ? P * g - payment(P, i, n) * (g - 1) / i : P - payment(P, i, n) * m;
      i = i2; pay2 = pay = payment(keep ? b : usual, i, k);
      if (m > y.m) y.pay2 = pay;
    }
    if (keep) pay = payment(b, i, k);
    if (m === y.m) { if (cap) ex = Math.max(0, Math.min(ex, cap(y, years.length - 1))); y.ex = ex; y.pay = pay; }
    const int = b * i; interest += int; y.interest += int; b += int;
    const p = Math.min(pay, b); b -= p;
    const o = Math.min(ex, keep ? b / k : b); if (keep) tapered += ex - o; b -= o; y.over += o; if (m < fm) y.fix += o;
    y.end = b; m++; y.last = m;
  }
  years.forEach(y => { y.m = y.last ?? y.m; delete y.last; });
  return { pay: years[0].pay, pay2, months: m, interest, years, tapered };
}
// Monthly payments due before day D of month M (1-12) in year Y, taking payments as due on
// today's day of the month from next month.
// shortcut: assumes that payment day; a lender's own payment date may shift the count by one.
function paysBefore(today, Y, M, D) {
  return Math.max(0, (Y - today.getFullYear()) * 12 + (M - 1 - today.getMonth()) - (D > today.getDate() ? 0 : 1));
}

// Next allowance reset after today (day D, month index M 0-11), and how many payments fall before it
function nextReset(today, D, M) {
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // Day 31 in a 30-day month (or 29 Feb in a normal year) means that month's last day, not the 1st of the next
  const on = y => new Date(y, M, Math.min(D, new Date(y, M + 1, 0).getDate()));
  let next = on(t0.getFullYear());
  if (next <= t0) next = on(t0.getFullYear() + 1);
  return { next, r0: paysBefore(t0, next.getFullYear(), next.getMonth() + 1, next.getDate()) };
}

// Fixed-rate allowance rules. Rows are allowance years: row 0 runs from today to the next reset (r0
// payments, possibly none), then whole years. fm = payments left on the fixed rate, fixedNow = is it
// still running today, a = allowance as a fraction, origLoan = the original loan when the allowance is
// based on it (else null), prior = already overpaid this allowance year, stepWanted = let the monthly
// extra step down in later years.
function allowance({ P, rate, n, fm, r0, a, fixedNow = fm > 0, origLoan = null, prior = 0, stepWanted = false }) {
  const bs = k => k === 0 ? 0 : r0 + 12 * (k - 1);                  // first payment of row k
  const nk = k => Math.max(0, Math.min(bs(k + 1), fm) - bs(k));     // fixed-rate payments in row k
  const first = r0 ? 0 : 1;                                          // first row with a payment in it
  let fy = fixedNow ? 1 : 0; while (bs(fy) < fm) fy++;               // rows that touch the fixed rate
  const amt = y => (origLoan ?? y.start) * a;                        // row allowance in £
  const step = stepWanted && fy > 0;
  // With step on, only the first paying row uses the amount typed; later rows' extra drops to fit their allowance
  const capFor = l => step ? (y, k) => nk(k) ? (amt(y) - (k ? 0 : l + prior)) / nk(k) : Infinity : null;
  // ok: every fixed-rate row's overpayments fit in that row's allowance
  const fits = (mo, l, rows) => run(P, rate, n, mo, l, 'term', capFor(l), fm, r0, fixedNow).years.slice(0, fy)
    .every((y, k) => !rows(k) || (k ? 0 : l + prior) + nk(k) * (step && k > first ? y.ex : mo) <= amt(y) + 0.5);
  const ok = (mo, l) => fits(mo, l, () => true);
  // Largest whole-pound value that still fits (more overpaying never makes room, so bisection works)
  const most = (test, hi) => { if (!test(0)) return 0; let lo = 0; hi += 1;
    for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; test(mid) ? lo = mid : hi = mid; } return Math.floor(lo); };
  const A0 = amt({ start: P });
  return { bs, nk, fy, first, amt, step, capFor, ok,
    // Only rows with a payment in them can limit the monthly extra
    monMax: lump => fm > 0 ? most(c => fits(c, lump, k => nk(k) > 0), A0) : Infinity,
    lumpMax: mon => most(c => ok(mon, c), A0) };
}

// The most of what the user asked for (want) that fits the allowance. Never changes want itself.
// trimFirst = which one gives way when both don't fit.
function fit(want, { ok, monMax, lumpMax }, trimFirst) {
  const e = { ...want };
  if (ok(e.mon, e.lump) && e.mon <= monMax(e.lump)) return e;
  const mon = lump => { e.mon = Math.min(e.mon, monMax(lump)); }, lump = () => { e.lump = Math.min(e.lump, lumpMax(e.mon)); };
  if (trimFirst === 'lump') mon(0); else mon(e.lump);
  lump(); mon(e.lump);
  return e;
}

window.__calc = { payment, run, paysBefore, nextReset, allowance, fit };

const num = id => Math.max(0, parseFloat($(id).value) || 0);


// Local date as yyyy-mm-dd (not toISOString, which is UTC)
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
if (!$('fixend').value) { const d = new Date(); d.setFullYear(d.getFullYear() + 5); $('fixend').value = ymd(d); }
// Payments left before the fixed rate ends
function fixMonths() {
  const v = $('fixend').value; if (!v) return null;  // empty or half-typed: not known, not "ended"
  const [Y, M, D] = v.split('-').map(Number);
  return paysBefore(new Date(), Y, M, D);
}

const resetInfo = () => nextReset(new Date(), Math.min(31, Math.max(1, Math.round(num('rsd')) || 1)), +$('rsm').value - 1);
const mon3 = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

let base, over, runs, mode = 'term';
// What the user asked to overpay. The page works with as much of it as the allowance permits, and gives the
// rest back if the allowance grows again, for example halfway through typing a new balance.
const want = { mon: num('mon'), lump: num('lump') };
let trimFirst = 'mon', eff = { ...want };  // which one gives way when both don't fit; the amounts in use

// Problems with the mortgage details that would make the results meaningless
function problems() {
  const raw = id => $(id).value.trim() === '' ? NaN : +$(id).value, bad = {};
  const n = Math.round(num('yrs') * 12 + num('mos')), fixed = $('type').value === 'fixed';
  if (!(raw('bal') > 0)) bad.bal = 'Enter the balance you still owe, more than £0.';
  if (!(raw('rate') >= 0)) bad.rate = 'Enter your interest rate, 0 or more.';
  if (!$('rate2').disabled && raw('rate2') < 0) bad.rate2 = 'Enter a rate of 0 or more, or leave it blank.';
  if (raw('yrs') < 0 || raw('mos') < 0 || raw('pays') < 0 || !n) bad.pays = 'Enter the time left on your mortgage.';
  else if (n > 480) bad.pays = 'Enter 480 payments (40 years) or fewer.';
  if (fixed && !(raw('rsd') >= 1 && raw('rsd') <= 31 && Number.isInteger(raw('rsd')))) bad.rsd = 'Enter a day from 1 to 31.';
  if (fixed && !(raw('allow') >= 0)) bad.allow = 'Enter your allowance, 0 or more.';
  if (fixed && $('basis').value === 'orig' && !(raw('orig') > 0)) bad.orig = 'Enter your original loan, more than £0.';
  return bad;
}
// Screen-reader status line: changes are queued and read once typing pauses, not on every keystroke
let queue = [], result = '', sayTimer, said = { warn: '', noEnd: false, cap: '', need: '' }, capMsg = '';
const say = () => {
  if (capMsg && capMsg !== said.cap) queue.unshift(capMsg);
  said.cap = capMsg;
  $('sr').textContent = [...new Set(queue), result].filter(Boolean).join(' '); queue = []; result = '';
};
function draw(edited) {
  const bad = problems(), need = Object.values(bad).join(' ');
  for (const id of ['bal', 'rate', 'pays', 'rsd', 'allow', 'orig', 'rate2']) {
    $('e-' + id).textContent = bad[id] ?? '';
    $(id).toggleAttribute('aria-invalid', false);
    if (bad[id]) $(id).setAttribute('aria-invalid', 'true');
  }
  const fixed = $('type').value === 'fixed';
  $('allow').disabled = $('basis').disabled = $('rsd').disabled = $('rsm').disabled = $('prior').disabled = !fixed;
  // The rate can change whether or not there's a limit, but not once the deal has ended
  $('rate2').disabled = $('fixend').value !== '' && $('fixend').value <= ymd(new Date());
  if (!bad.rate2 && !$('rate2').disabled && $('rate2').value.trim() !== '' && fixMonths() === null)
    $('e-rate2').textContent = 'Enter the date your deal ends for this rate to be used.';
  $('orig').disabled = !fixed || $('basis').value !== 'orig';
  // Never leave old results next to details they don't belong to
  $('need').hidden = !need; $('baseh').hidden = $('basebox').hidden = $('oplim').hidden = $('results').hidden = !!need;
  if (need) {
    if (edited === 'monr') want.mon = $('mon').value = num('monr');
    else if (edited === 'mon' || edited === 'lump') want[edited] = num(edited);
    $('capnote').textContent = capMsg = '';
    if (need !== said.need) queue = [need];
    said.need = need; result = '';
    clearTimeout(sayTimer); sayTimer = setTimeout(say, 800);
    return;
  }
  said.need = '';
  const P = num('bal'), r = num('rate'), n = Math.round(num('yrs') * 12 + num('mos'));
  const { next, r0 } = resetInfo();
  // No end date yet: keep the limit on for the whole term rather than dropping it
  const noEnd = fixMonths() === null, fm = noEnd ? n : fixMonths();
  // The fixed rate can still be running today with no payments left on it
  const dealNow = noEnd || $('fixend').value > ymd(new Date()), fixedNow = fixed && dealNow;
  // Rate once the fixed rate ends: blank means the same rate
  const after = dealNow && !noEnd && $('rate2').value.trim() !== '' && num('rate2') !== r ? num('rate2') : null;
  const fixEnd = noEnd ? '' : mon3(new Date($('fixend').value + 'T00:00'));
  const orig = $('basis').value === 'orig';
  const pr = fixed ? num('prior') : 0;
  const a = num('allow') / 100, pc = num('allow') + '%' + (orig ? ' of the original loan' : '');
  const rules = allowance({ P, rate: r, n, fm, r0, a, fixedNow, origLoan: orig ? num('orig') : null, prior: pr, stepWanted: fixed && $('step').checked });
  const { bs, nk, fy, first, amt, step: stepOn, capFor, monMax: monMaxFor, lumpMax: lumpMaxFor } = rules;
  const rowDate = k => { const y = next.getFullYear() + k - 1; return nextReset(new Date(y - 1, next.getMonth() + 1, 0), num('rsd') || 1, next.getMonth()).next; };
  const rowName = k => k ? 'From ' + mon3(rowDate(k)) : 'Now';
  const rowWhen = k => k ? 'from ' + mon3(rowDate(k)) : 'now';   // same, mid-sentence
  const until = 'before ' + mon3(next);
  const lim = k => fixed && k < fy;
  base = run(P, r, n, 0, 0, 'term', null, after === null ? 0 : fm, r0, fixedNow, after);

  // Keep overpayments inside the allowance for every fixed-rate row
  const limited = fixed && fy > 0;
  $('step').disabled = !limited;
  const step = stepOn;
  if (edited === 'monr') $('mon').value = $('monr').value;
  const typed = edited === 'monr' ? 'mon' : edited;
  if (typed === 'mon' || typed === 'lump') {
    const other = typed === 'mon' ? 'lump' : 'mon';
    want[typed] = num(typed); want[other] = eff[other]; trimFirst = typed;
  }
  eff = limited ? fit(want, rules, trimFirst) : { ...want };
  // Show the amounts in use, but leave a box alone while someone is typing in it (blur tidies it up)
  for (const id of ['mon', 'lump']) if (edited !== id && num(id) !== eff[id]) $(id).value = eff[id];
  capMsg = [['mon', 'Extra each month'], ['lump', 'Lump sum']].filter(([id]) => eff[id] < want[id])
    .map(([id, name]) => `${name} limited to ${gbp(eff[id])}, the most allowed without a charge. You asked for ${gbp(want[id])}.`).join(' ');
  $('capnote').textContent = capMsg;
  const mm = limited ? monMaxFor(eff.lump) : Infinity, capped = mm < Infinity;
  $('mon').max = $('monr').max = capped ? mm : Math.max(3000, eff.mon);
  if (!capped) $('mon').removeAttribute('max');
  $('monr').value = eff.mon;
  $('monr').setAttribute('aria-valuetext', gbp(eff.mon) + ' a month');  // read as money, not a bare number
  limited ? ($('lump').max = lumpMaxFor(eff.mon)) : $('lump').removeAttribute('max');
  const A1 = amt({ start: P }), used = pr + eff.lump + nk(0) * eff.mon;
  // Which fixed-rate year has the least room? That year sets the monthly limit.
  // Worked out at the monthly limit, so the figures in the explanation add up to it
  const slack = capped && !step ? run(P, r, n, mm, eff.lump, 'term', null, fm, r0, fixedNow).years.slice(0, fy).map((y, k) => ({ k, A: amt(y), room: amt(y) - (k ? 0 : eff.lump + pr) - nk(k) * mm })).filter(o => nk(o.k)) : [];
  const tight = slack.length ? slack.reduce((m, o) => o.room < m.room ? o : m) : { k: first };
  const stepped = step ? run(P, r, n, eff.mon, eff.lump, 'term', capFor(eff.lump), fm, r0, fixedNow).years.slice(0, fy) : [];
  const low = stepped.reduce((m, y, k) => k > first && y.ex < m.ex - 0.5 ? { ex: y.ex, k } : m, { ex: eff.mon, k: 0 });
  $('monnote').textContent = limited ? (low.k ? `until ${mon3(rowDate(first + 1))}, then it steps down` : fm ? 'every month' : '') : '';
  $('oplim').innerHTML = (fixed && noEnd ? `<p class="lim warn"><b>Enter the date your fixed rate ends.</b> Until you do, the allowance limit applies for the whole term.</p>` : '') + (limited
    ? `<p class="lim">You can overpay without a charge up to your allowance (${pc}).</p>
      <div class="allow">
        <div><b>${gbp(A1)}</b><span>Allowance ${until}</span></div>
        <div><b>${gbp(Math.min(used, A1))}</b><span>${pr ? 'Already overpaid plus planned' : 'Your overpayments'} ${until}</span></div>
        <div><b>${gbp(Math.max(0, A1 - used))}</b><span>Still free ${until}</span></div>
        <div class="key4"><b>${capped ? gbp(mm) : 'No limit'}</b><span>Most you can pay extra each month${step && fy > first + 1 ? ` until ${mon3(rowDate(first + 1))}` : ''}</span></div>
      </div>
      ${low.k > 0 ? `<p class="lim">Your monthly extra steps down as the allowance shrinks: ${gbp(eff.mon)} to start with, down to ${gbp(low.ex)} in the allowance year ${rowWhen(low.k)}. It stays at the lower amount after your fixed rate ends. The table below shows each year's amount.</p>` : ''}
      ${tight.k > first ? `<p class="lim"><b>Why only ${gbp(mm)} a month?</b> The same monthly extra has to fit inside the allowance in every year of your fixed rate. Your allowance shrinks as the balance falls. Paying ${gbp(mm)} a month, in the allowance year ${rowWhen(tight.k)} it's down to ${gbp(tight.A)}, which is about ${gbp(tight.A / nk(tight.k))} a month${nk(tight.k) < 12 ? ` over the ${nk(tight.k)} months left on the fixed rate that year` : ''}.</p>` : ''}
      <p class="lim">Your allowance resets on ${mon3(next)}, ${r0 ? `so there ${r0 > 1 ? `are ${r0} monthly payments` : 'is 1 monthly payment'} before then.` : 'before your next monthly payment. A lump sum paid now counts against the current allowance, and your monthly extra against the next one.'} ${pr ? `The ${gbp(pr)} you've already overpaid since the last reset is included.` : `If you've already overpaid since the last reset, enter it under your mortgage details so it's counted.`}</p>`
    : `<p class="lim">${fixed ? 'Your fixed rate has ended, so there is no overpayment limit.' : 'No overpayment limit on your mortgage.'}</p>`);
  $('basebox').innerHTML = [['Monthly payment' + (base.pay2 ? ' until ' + fixEnd : ''), gbp(base.pay)], ...(base.pay2 ? [['Monthly payment after that', gbp(base.pay2)]] : []), ['Term left', dur(n)], ['Left to repay', gbp(P + base.interest)], ['Of which interest', gbp(base.interest)]]
    .map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('');

  const cp = capFor(eff.lump);
  runs = { term: run(P, r, n, eff.mon, eff.lump, 'term', cp, fm, r0, fixedNow, after), pay: run(P, r, n, eff.mon, eff.lump, 'pay', cp, fm, r0, fixedNow, after) };
  over = runs[mode];
  // Which row's payment to quote when lowering it: after a year of monthly extras, or straight after a lump sum
  let q = first; while (eff.mon && bs(q) < 12 && runs.pay.years[q + 1]) q++;
  q = Math.min(q, runs.pay.years.length - 1);
  const rateNote = after !== null ? `Assumes ${r}% until ${fixEnd}, then ${after}% for the rest of the term.`
    : fixed && fy ? `Assumes ${r}% for the whole term. Your rate will probably change when the fixed rate ends${noEnd ? '' : ' on ' + fixEnd}, and so will the saving.${noEnd ? '' : ' Add the rate you expect after that to your mortgage details.'}`
    : `Assumes your rate stays at ${r}% for the whole term.`;
  const card = (k, title, sub) => {
    const o = runs[k], ny = runs.pay.years[q], nx = ny.pay, cut = base.months - o.months, was = k === 'term' ? base.pay : base.years[q].pay;
    const then = o.pay2 && (k === 'term' || bs(q) < fm) ? o.pay2 : null, til = then ? ' until ' + fixEnd : '';
    return `<div class="card"><div><h3>${title}</h3><p class="sub">${sub}</p>
      <b class="hero">${gbp(base.interest - o.interest)}</b><span class="sub">interest saved</span>
      <p class="tag">${rateNote}</p>
      ${o.tapered > 1 ? `<p class="tag">Overpayments taper off near the end, so they never clear the mortgage early.</p>` : ''}</div>
      <dl><dt>New term</dt><dd>${o.months ? dur(o.months) : 'Paid off now'}</dd>
      <dt>Comes off term</dt><dd>${dur(cut)}</dd>
      <dt>${k === 'term' ? 'Monthly payment' + til : 'Payment ' + rowWhen(q)}</dt><dd>${gbp(k === 'term' ? o.pay : nx)}</dd>
      <dt>With monthly overpayment${k === 'term' && low.k ? ` until ${mon3(rowDate(first + 1))}` : k === 'term' ? til : ''}</dt><dd>${gbp(k === 'term' ? o.pay + eff.mon : nx + ny.ex)}</dd>
      <dt class="was">Payment without overpaying</dt><dd class="was plain">${gbp(was)}</dd>
      ${then ? `<dt>Payment after ${fixEnd}</dt><dd>${gbp(then)}</dd>${k === 'pay' ? `<dt class="was">Without overpaying, after ${fixEnd}</dt><dd class="was plain">${gbp(base.pay2)}</dd>` : ''}` : ''}
      <dt>Total interest</dt><dd>${gbp(o.interest)}</dd>
      <dt>Total paid</dt><dd>${gbp(P + o.interest)}</dd>
      <dt class="was">Total paid without overpaying</dt><dd class="was">${gbp(P + base.interest)}</dd></dl>
      </div>`;
  };
  $('big').innerHTML = mode === 'term' ? card('term', 'Shorten my term', base.pay2 ? 'Same payments as without overpaying' : 'Payment stays the same') : card('pay', 'Lower my payment', 'Same term, recalculated monthly');
  $('tabs').querySelectorAll('[role=tab]').forEach(t => { const on = t.dataset.m === mode; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
  $('panel').setAttribute('aria-labelledby', 'tab-' + mode);
  const T = runs.term, Y = runs.pay, d = Y.interest - T.interest, freed = base.years[q].pay - Y.years[q].pay, extraThen = Y.years[q].ex;
  $('verdict').innerHTML = !T.months ? 'The lump sum clears your mortgage straight away.' : eff.mon || eff.lump
    ? `${d > 0.5 ? `Shortening the term saves <b>${gbp(d)} more</b> in interest.` : 'Both options cost the same in interest.'} Lowering the payment instead cuts your normal payment by <b>${gbp(freed)} a month</b> ${rowWhen(q)}${extraThen >= 1 ? `, while you keep paying ${gbp(extraThen)} extra` : ''}.`
    : 'Add an overpayment to compare the two.';
  $('yh').textContent = 'Year by year: ' + (mode === 'term' ? 'shorten my term' : 'lower my payment');
  const overYrs = over.years.map((y, k) => ({ k, x: y.fix + (k ? 0 : pr) - amt(y) })).filter(o => lim(o.k) && o.x > 0.5);
  $('msg').innerHTML = overYrs.length
    ? `<p class="warn"><b>Over your allowance (${pc})</b> in ${overYrs.map(o => !o.k ? 'the current allowance year' : 'the allowance year ' + rowWhen(o.k)).join(', ')}, by up to ${gbp(Math.max(...overYrs.map(o => o.x)))}. That part would cost an early repayment charge.</p>`
    : '';

  $('tbl').innerHTML = '<tr><th>Allowance year</th><th>Allowance</th><th>Extra a month</th><th>Overpaid</th><th>Monthly payment</th><th>Interest</th><th>Balance at end</th></tr>' +
    over.years.map((y, k) => !k && !r0 && !eff.lump && !pr ? '' : `<tr><td>${rowName(k)}</td><td>${lim(k) ? gbp(amt(y)) : 'No limit'}</td><td>${k || r0 ? gbp(y.ex) : '-'}</td><td class="${lim(k) && y.fix + (k ? 0 : pr) > amt(y) + 0.5 ? 'over' : ''}">${gbp(y.over)}</td><td>${k || r0 ? gbp(y.pay) + (y.pay2 ? `, then ${gbp(y.pay2)}` : '') : '-'}</td><td>${gbp(y.interest)}</td><td>${gbp(y.end)}</td></tr>`).join('');
  const warn = $('msg').textContent, askDate = fixed && noEnd;
  if (askDate && !said.noEnd) queue.push('Enter the date your fixed rate ends.');
  if (warn && warn !== said.warn) queue.push(warn);
  said = { warn, noEnd: askDate };
  if (edited) { const ny = over.years[q], saving = gbp(base.interest - over.interest);
    result = mode === 'term' ? `Shorten my term: saves ${saving} in interest, new term ${dur(over.months)}.`
      : `Lower my payment: saves ${saving} in interest, monthly payment ${gbp(ny.pay)} ${rowWhen(q)}.`; }
  if (edited || queue.length || capMsg !== said.cap) { clearTimeout(sayTimer); sayTimer = setTimeout(say, 800); }
  chart();
}

function chart() {
  const svg = $('chart'), W = svg.clientWidth || 600, H = 280, L = 56, B = 26, T = 10, R = 10;
  if (!base) return;
  const n = base.months, P = base.years[0].start;
  const xs = m => L + (W - L - R) * m / n, ys = b => T + (H - T - B) * (1 - b / P);
  const path = r => 'M' + [[0, P], ...r.years.map(y => [y.m, y.end])].map(([m, b]) => xs(m).toFixed(1) + ',' + ys(b).toFixed(1)).join('L');
  const yt = [0, .25, .5, .75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${ys(P * f)}" y2="${ys(P * f)}" stroke="var(--line)"/><text x="${L - 6}" y="${ys(P * f) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">£${Math.round(P * f / 1000)}k</text>`).join('');
  const step = n > 240 ? 60 : n > 120 ? 24 : 12;
  let xt = ''; for (let m = 0; m <= n; m += step) xt += `<text x="${xs(m)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--mute)">${m / 12}y</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const name = mode === 'term' ? 'Shorten term' : 'Lower payment';
  $('key').innerHTML = `<span><i class="dash"></i>Without overpaying: paid off in ${dur(base.months)}</span><span><i class="acc"></i>${name}: paid off ${over.months ? 'in ' + dur(over.months) : 'now'}</span>`;
  svg.setAttribute('aria-label', `Balance over time: without overpaying, paid off in ${dur(base.months)}; ${name.toLowerCase()}, paid off ${over.months ? 'in ' + dur(over.months) : 'now'}`);
  svg.innerHTML = yt + xt + `<path d="${path(base)}" fill="none" stroke="var(--mute)" stroke-width="2" stroke-dasharray="5 4"/><path d="${path(over)}" fill="none" stroke="var(--acc)" stroke-width="3"/>` +
    [[base, 'var(--mute)'], [over, 'var(--acc)']].map(([o, c]) => `<circle cx="${xs(o.months)}" cy="${ys(0)}" r="4" fill="${c}"/>`).join('');
}

// Keep payments remaining and years/months left in step, whichever was typed
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'pays') { const p = Math.round(num('pays')); $('yrs').value = Math.floor(p / 12); $('mos').value = p % 12; }
  else if (id === 'yrs' || id === 'mos') $('pays').value = Math.round(num('yrs') * 12 + num('mos'));
  draw(id);
});
// Leaving a box shows the amount actually in use
document.addEventListener('change', e => { if (['mon', 'lump'].includes(e.target.id) && e.target.value !== '' && +e.target.value !== eff[e.target.id]) $(e.target.id).value = eff[e.target.id]; });
$('f').addEventListener('submit', e => e.preventDefault());
$('tabs').addEventListener('click', e => { const b = e.target.closest('[role=tab]'); if (b) { mode = b.dataset.m; draw(); } });
$('tabs').addEventListener('keydown', e => {
  const to = { Home: 'term', End: 'pay', ArrowLeft: mode === 'term' ? 'pay' : 'term', ArrowRight: mode === 'term' ? 'pay' : 'term' }[e.key];
  if (!to) return;
  e.preventDefault();  // Home/End would otherwise scroll the page
  mode = to; draw(); $('tab-' + mode).focus();
});
const ro = new ResizeObserver(chart); ro.observe($('chart'));
draw();
}
