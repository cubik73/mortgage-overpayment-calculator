{
const $ = id => document.getElementById(id);
const gbp = n => '£' + Math.round(n).toLocaleString('en-GB');
const dur = m => { const y = Math.floor(m / 12), r = m % 12; return [y && y + 'y', r && r + 'm'].filter(Boolean).join(' ') || '0m'; };

// Standard repayment amount for balance P, monthly rate i, n months
function payment(P, i, n) { return n <= 0 ? P : i === 0 ? P / n : P * i / (1 - (1 + i) ** -n); }

// Month-by-month run. mode 'term': normal payment stays fixed, so overpayments cut the term.
// mode 'pay': payment is recalculated every month on the balance and months left, so the term never changes.
// To keep it that way, an overpayment never takes more than 1/k of the balance (k = months left), so it can't clear it early.
// cap(y, k), if given, is the most monthly extra allowed in year k (y.start is that year's opening balance).
// fm = months left on the fixed rate: cap applies only then, and y.fix counts overpayments made in those months.
// r0 = payments before the first allowance reset: rows ("years") start at month 0, then at r0, r0+12, ... (plain 12s if r0 is 0).
function run(P, annual, n, extra, lump, mode = 'term', cap = null, fm = 0, r0 = 0) {
  const i = annual / 100 / 12;
  let pay = payment(P, i, n);
  let b = P, m = 0, interest = 0, years = [], y = null, tapered = 0;
  while (mode === 'pay' ? m < n : b > 0.005 && m < 1200) {
    const fresh = m === 0 || (m - r0) % 12 === 0 && m >= r0;
    if (fresh) { y = { start: b, over: 0, fix: 0, interest: 0 }; y.ex = cap ? Math.max(0, Math.min(extra, cap(y, years.length))) : extra; years.push(y); }
    const lumpNow = m === 0 ? lump : 0;
    const k = n - m, keep = mode === 'pay';
    if (lumpNow) { const l = Math.min(lumpNow, keep ? b * (1 - 1 / k) : b); if (keep) tapered += lumpNow - l; b -= l; y.over += l; if (m < fm) y.fix += l; }
    if (keep) pay = payment(b, i, k);
    if (fresh) y.pay = pay;
    const int = b * i; interest += int; y.interest += int; b += int;
    const p = Math.min(pay, b); b -= p;
    const want = m < fm ? y.ex : extra, o = Math.min(want, keep ? b / k : b); if (keep) tapered += want - o; b -= o; y.over += o; if (m < fm) y.fix += o;
    y.end = b; m++; y.m = m;
  }
  return { pay: years[0]?.pay ?? pay, months: m, interest, years, tapered };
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

// Fixed-rate allowance rules. Rows are allowance years: row 0 runs to the next reset (a part year
// when r0 > 0), then whole years. fm = payments left on the fixed rate, a = allowance as a fraction,
// origLoan = the original loan when the allowance is based on it (else null), prior = already
// overpaid this allowance year, stepWanted = let the monthly extra step down in later years.
function allowance({ P, rate, n, fm, r0, a, origLoan = null, prior = 0, stepWanted = false }) {
  const bs = k => k === 0 ? 0 : r0 ? r0 + 12 * (k - 1) : 12 * k;   // first payment of row k
  const nk = k => Math.max(0, Math.min(bs(k + 1), fm) - bs(k));     // fixed-rate payments in row k
  let fy = 0; while (bs(fy) < fm) fy++;                              // rows that touch the fixed rate
  const amt = y => (origLoan ?? y.start) * a;                        // row allowance in £
  const step = stepWanted && fy > 0;
  // With step on, only row 0 uses the amount typed; later rows' extra drops to fit their allowance
  const capFor = l => step ? (y, k) => bs(k) < fm ? (amt(y) - (k ? 0 : l + prior)) / nk(k) : Infinity : null;
  // ok: every fixed-rate row's overpayments fit in that row's allowance
  const ok = (mo, l) => run(P, rate, n, mo, l, 'term', capFor(l), fm, r0).years.slice(0, fy)
    .every((y, k) => (k ? 0 : l + prior) + nk(k) * (step && k ? y.ex : mo) <= amt(y) + 0.5);
  // Largest whole-pound value that still fits (more overpaying never makes room, so bisection works)
  const most = (test, hi) => { if (!test(0)) return 0; let lo = 0; hi += 1;
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; test(mid) ? lo = mid : hi = mid; } return Math.floor(lo); };
  const A0 = amt({ start: P });
  return { bs, nk, fy, amt, step, capFor, ok,
    monMax: lump => most(c => ok(c, lump), A0 / Math.max(1, nk(0))),
    lumpMax: mon => most(c => ok(mon, c), A0) };
}

window.__calc = { payment, run, paysBefore, nextReset, allowance };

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
// Screen-reader status line: changes are queued and read once typing pauses, not on every keystroke
let queue = [], result = '', sayTimer, said = { warn: '', noEnd: false };
const say = () => { $('sr').textContent = [...new Set(queue), result].filter(Boolean).join(' '); queue = []; result = ''; };
function draw(edited) {
  const P = num('bal'), r = num('rate'), n = Math.min(480, Math.round(num('yrs') * 12 + num('mos')));
  if (!P || !n) { $('big').innerHTML = '<p>Enter your balance and term.</p>'; return; }
  const fixed = $('type').value === 'fixed', { next, r0 } = resetInfo();
  // No end date yet: keep the limit on for the whole term rather than dropping it
  const noEnd = fixMonths() === null, fm = noEnd ? n : fixMonths();
  const orig = $('basis').value === 'orig';
  // Past overpayments only matter if a payment falls before the next reset
  const pr = fixed && r0 ? num('prior') : 0;
  const a = num('allow') / 100, pc = num('allow') + '%' + (orig ? ' of the original loan' : '');
  const { bs, nk, fy, amt, step: stepOn, capFor, ok, monMax: monMaxFor, lumpMax: lumpMaxFor } =
    allowance({ P, rate: r, n, fm, r0, a, origLoan: orig ? num('orig') : null, prior: pr, stepWanted: fixed && $('step').checked });
  const rowDate = k => { const d = new Date(next); d.setFullYear(next.getFullYear() + k - (r0 ? 1 : 0)); return d; };
  const rowName = k => r0 && k === 0 ? 'Now' : 'From ' + mon3(rowDate(k));
  const rowWhen = k => r0 && k === 0 ? 'now' : 'from ' + mon3(rowDate(k));   // same, mid-sentence
  const until = r0 ? 'before ' + mon3(next) : 'this year';
  $('fixend').disabled = $('allow').disabled = $('basis').disabled = $('rsd').disabled = $('rsm').disabled = !fixed;
  $('prior').disabled = !fixed || !r0;
  $('orig').disabled = !fixed || !orig;
  const lim = k => fixed && bs(k) < fm;
  base = run(P, r, n, 0, 0, 'term', null, 0, r0);

  // Keep overpayments inside the allowance for every fixed-rate row
  const limited = fixed && fy > 0, set = (id, v) => { $(id).value = Math.max(0, Math.floor(v)); };
  $('step').disabled = !limited;
  const step = stepOn, monMax = () => monMaxFor(num('lump')), lumpMax = () => lumpMaxFor(num('mon'));
  if (edited === 'monr') $('mon').value = $('monr').value;
  const before = { mon: num('mon'), lump: num('lump') };
  if (limited) {
    if (edited === 'lump') { if (num('lump') > lumpMax()) set('lump', lumpMax()); }
    else if (edited === 'mon' || edited === 'monr') { if (num('mon') > monMax()) set('mon', monMax()); }
    else if (!ok(num('mon'), num('lump'))) {
      // a mortgage detail changed: trim the monthly extra first, then the lump sum
      set('mon', monMax());
      if (!ok(num('mon'), num('lump'))) set('lump', lumpMax());
    }
  }
  if (num('mon') < before.mon) queue.push(`Extra each month limited to ${gbp(num('mon'))}, the most allowed without a charge.`);
  if (num('lump') < before.lump) queue.push(`Lump sum limited to ${gbp(num('lump'))}, the most allowed without a charge.`);
  const mm = limited ? monMax() : Infinity;
  $('mon').max = $('monr').max = limited ? mm : Math.max(3000, num('mon'));
  if (!limited) $('mon').removeAttribute('max');
  $('monr').value = num('mon');
  $('monr').setAttribute('aria-valuetext', gbp(num('mon')) + ' a month');  // read as money, not a bare number
  limited ? ($('lump').max = lumpMax()) : $('lump').removeAttribute('max');
  const A1 = amt({ start: P }), used = pr + num('lump') + nk(0) * num('mon');
  // Which fixed-rate year has the least room? That year sets the monthly limit.
  // Worked out at the monthly limit, so the figures in the explanation add up to it
  const slack = limited && !step ? run(P, r, n, mm, num('lump'), 'term', null, fm, r0).years.slice(0, fy).map((y, k) => ({ k, A: amt(y), room: amt(y) - (k ? 0 : num('lump') + pr) - nk(k) * mm })) : [];
  const tight = slack.length ? slack.reduce((m, o) => o.room < m.room ? o : m) : { k: 0 };
  const stepped = step ? run(P, r, n, num('mon'), num('lump'), 'term', capFor(num('lump')), fm, r0).years.slice(0, fy) : [];
  const low = stepped.reduce((m, y, k) => y.ex < m.ex - 0.5 ? { ex: y.ex, k } : m, { ex: num('mon'), k: 0 });
  $('monnote').textContent = limited ? (step ? 'until the allowance resets' : 'every month of the fixed rate') : '';
  $('oplim').innerHTML = (fixed && noEnd ? `<p class="lim warn"><b>Enter the date your fixed rate ends.</b> Until you do, the allowance limit applies for the whole term.</p>` : '') + (limited
    ? `<p class="lim">You can overpay without a charge up to your allowance (${pc}).</p>
      <div class="allow">
        <div><b>${gbp(A1)}</b><span>Allowance ${until}</span></div>
        <div><b>${gbp(Math.min(used, A1))}</b><span>${pr ? 'Already overpaid plus planned' : 'Your overpayments'} ${until}</span></div>
        <div><b>${gbp(Math.max(0, A1 - used))}</b><span>Still free ${until}</span></div>
        <div class="key4"><b>${gbp(mm)}</b><span>Most you can pay extra each month</span></div>
      </div>
      ${low.k > 0 ? `<p class="lim">Your monthly extra steps down as the allowance shrinks: ${gbp(num('mon'))} now, down to ${gbp(low.ex)} in the allowance year ${rowWhen(low.k)}. The table below shows each year's amount.</p>` : ''}
      ${tight.k > 0 ? `<p class="lim"><b>Why only ${gbp(mm)} a month?</b> The same monthly extra has to fit inside the allowance in every year of your fixed rate. Your allowance shrinks as the balance falls. Paying ${gbp(mm)} a month, in the allowance year ${rowWhen(tight.k)} it's down to ${gbp(tight.A)}, which is about ${gbp(tight.A / nk(tight.k))} a month${nk(tight.k) < 12 ? ` over the ${nk(tight.k)} months left on the fixed rate that year` : ''}.</p>` : ''}
      ${r0 && nk(0) ? `<p class="lim">Your allowance resets on ${mon3(next)}, so there are ${nk(0)} monthly payment${nk(0) > 1 ? 's' : ''} before then. ${pr ? `The ${gbp(pr)} you've already overpaid since the last reset is included.` : `If you've already overpaid since the last reset, enter it under your mortgage details so it's counted.`}</p>` : ''}`
    : `<p class="lim">${fixed ? 'Your fixed rate has ended, so there is no overpayment limit.' : 'No overpayment limit on a tracker or variable rate.'}</p>`);
  $('basebox').innerHTML = [['Monthly payment', gbp(base.pay)], ['Term left', dur(n)], ['Left to repay', gbp(P + base.interest)], ['Of which interest', gbp(base.interest)]]
    .map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('');

  const cp = capFor(num('lump'));
  runs = { term: run(P, r, n, num('mon'), num('lump'), 'term', cp, fm, r0), pay: run(P, r, n, num('mon'), num('lump'), 'pay', cp, fm, r0) };
  over = runs[mode];
  const card = (k, title, sub) => {
    const o = runs[k], ny = o.years[1] ?? o.years[0], nx = ny.pay, cut = base.months - o.months;
    return `<div class="card"><div><h3>${title}</h3><p class="sub">${sub}</p>
      <b class="hero">${gbp(base.interest - o.interest)}</b><span class="sub">interest saved</span>
      ${o.tapered > 1 ? `<p class="tag">Overpayments taper off near the end, so they never clear the mortgage early.</p>` : ''}</div>
      <dl><dt>New term</dt><dd>${dur(o.months)}</dd>
      <dt>Comes off term</dt><dd>${dur(cut)}</dd>
      <dt>${k === 'term' ? 'Monthly payment' : 'Payment ' + (o.years[1] ? rowWhen(1) : 'now')}</dt><dd>${gbp(k === 'term' ? o.pay : nx)}</dd>
      <dt>With monthly overpayment</dt><dd>${gbp(k === 'term' ? o.pay + num('mon') : nx + ny.ex)}</dd>
      <dt class="was">Payment without overpaying</dt><dd class="was plain">${gbp(base.pay)}</dd>
      <dt>Total interest</dt><dd>${gbp(o.interest)}</dd>
      <dt>Total paid</dt><dd>${gbp(P + o.interest)}</dd>
      <dt class="was">Total paid without overpaying</dt><dd class="was">${gbp(P + base.interest)}</dd></dl>
      </div>`;
  };
  $('big').innerHTML = mode === 'term' ? card('term', 'Shorten my term', 'Payment stays the same') : card('pay', 'Lower my payment', 'Same term, recalculated monthly');
  $('tabs').querySelectorAll('[role=tab]').forEach(t => { const on = t.dataset.m === mode; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; });
  $('panel').setAttribute('aria-labelledby', 'tab-' + mode);
  const T = runs.term, Y = runs.pay, d = Y.interest - T.interest, freed = base.pay - (Y.years[1] ?? Y.years[0]).pay;
  $('verdict').innerHTML = d > 0.5
    ? `Shortening the term saves <b>${gbp(d)} more</b> in interest. Lowering the payment instead frees up <b>${gbp(freed)} a month</b>.`
    : 'Add an overpayment to compare the two.';
  $('yh').textContent = 'Year by year: ' + (mode === 'term' ? 'shorten my term' : 'lower my payment');
  const overYrs = over.years.map((y, k) => ({ k, x: y.fix + (k ? 0 : pr) - amt(y) })).filter(o => lim(o.k) && o.x > 0.5);
  $('msg').innerHTML = overYrs.length
    ? `<p class="warn"><b>Over your allowance (${pc})</b> in ${overYrs.map(o => r0 && !o.k ? 'the current allowance year' : 'the allowance year ' + rowWhen(o.k)).join(', ')}, by up to ${gbp(Math.max(...overYrs.map(o => o.x)))}. That part would cost an early repayment charge.</p>`
    : '';

  $('tbl').innerHTML = '<tr><th>Allowance year</th><th>Allowance</th><th>Extra a month</th><th>Overpaid</th><th>Monthly payment</th><th>Interest</th><th>Balance at end</th></tr>' +
    over.years.map((y, k) => `<tr><td>${rowName(k)}</td><td>${lim(k) ? gbp(amt(y)) : 'No limit'}</td><td>${gbp(y.ex)}</td><td class="${lim(k) && y.fix + (k ? 0 : pr) > amt(y) + 0.5 ? 'over' : ''}">${gbp(y.over)}</td><td>${gbp(y.pay)}</td><td>${gbp(y.interest)}</td><td>${gbp(y.end)}</td></tr>`).join('');
  const warn = $('msg').textContent, askDate = fixed && noEnd;
  if (askDate && !said.noEnd) queue.push('Enter the date your fixed rate ends.');
  if (warn && warn !== said.warn) queue.push(warn);
  said = { warn, noEnd: askDate };
  if (edited) { const ny = over.years[1] ?? over.years[0], saving = gbp(base.interest - over.interest);
    result = mode === 'term' ? `Shorten my term: saves ${saving} in interest, new term ${dur(over.months)}.`
      : `Lower my payment: saves ${saving} in interest, monthly payment ${gbp(ny.pay)} ${over.years[1] ? rowWhen(1) : 'now'}.`; }
  if (edited || queue.length) { clearTimeout(sayTimer); sayTimer = setTimeout(say, 800); }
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
  $('key').innerHTML = `<span><i class="dash"></i>Without overpaying</span><span><i class="acc"></i>${name}</span>`;
  svg.setAttribute('aria-label', `Balance over time: without overpaying and ${name.toLowerCase()}`);
  svg.innerHTML = yt + xt + `<path d="${path(base)}" fill="none" stroke="var(--mute)" stroke-width="2" stroke-dasharray="5 4"/><path d="${path(over)}" fill="none" stroke="var(--acc)" stroke-width="3"/>` +
    [[base, 'var(--mute)', 'var(--mute)', 'Without overpaying'], [over, 'var(--acc)', 'var(--acc2)', name]]
      .map(([o, c, t, name], k) => `<circle cx="${xs(o.months)}" cy="${ys(0)}" r="4" fill="${c}"/>` +
        `<text x="${W - R}" y="${T + 14 + k * 18}" text-anchor="end" font-size="13" font-weight="${k ? 700 : 400}" fill="${t}">${name}: paid off in ${dur(o.months)}</text>`).join('');
}

// Keep payments remaining and years/months left in step, whichever was typed
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'pays') { const p = Math.round(num('pays')); $('yrs').value = Math.floor(p / 12); $('mos').value = p % 12; }
  else if (id === 'yrs' || id === 'mos') $('pays').value = Math.round(num('yrs') * 12 + num('mos'));
  draw(id);
});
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
