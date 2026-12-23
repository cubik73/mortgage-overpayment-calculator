# Mortgage overpayment calculator

A one-page calculator for UK mortgage overpayments. Enter your mortgage, add a
monthly overpayment or a lump sum, and compare the two things an overpayment
can do:

- **Shorten my term:** your payment stays the same and the mortgage ends sooner.
- **Lower my payment:** the term stays the same and your payment goes down.

On a fixed rate it keeps you inside your lender's overpayment allowance, so you
don't plan an overpayment that would cost an early repayment charge.

It's a guide, not financial advice. Check your offer letter or ask your lender.

## Use it

**Live:** https://cubik73.github.io/mortgage-overpayment-calculator/

Or open `index.html` in a browser. There's nothing to install or build.

1. **Your mortgage:** balance, interest rate, and the term left (years and
   months, or payments left).
2. **Fixed rate:** the yearly allowance (10% at most lenders), whether it's a
   percentage of the balance or of the original loan, the day it resets each
   year, the date your fixed rate ends, anything you've already overpaid
   since the last reset, and (if you want) the rate you expect after the fixed
   rate ends. Choose "No overpayment limit" if your mortgage has none.
3. **Your overpayments:** the monthly extra and a one-off lump sum. The fields
   stop at the most you can pay without a charge, and say so when they do. Tick "Reduce my monthly extra
   each year" to overpay more now and step down as the allowance shrinks. The
   extra stays at the lower amount after the fixed rate ends.
4. **Your two options:** switch tabs to compare interest saved, the new term,
   monthly payments, a balance chart and a year-by-year table.

## How it works

Plain HTML, CSS and JavaScript, with no libraries and no build step. It loads
nothing from other sites.

| File | What's in it |
|---|---|
| `index.html` | The page: form, results and the how-to guide |
| `css/style.css` | All the styles, with light and dark themes |
| `fonts/` | Schibsted Grotesk, with its licence (SIL Open Font License) |
| `img/` | Favicon and the image shown when the page is shared |
| `js/app.js` | The calculations and everything that updates the page |
| `js/restore.js` | Puts typed values back when the page is reloaded inside Claude's artifact viewer; does nothing elsewhere |

The calculations are plain functions near the top of `js/app.js`:

| Function | What it does |
|---|---|
| `payment(P, i, n)` | Standard monthly repayment for a balance, monthly rate and number of months |
| `run(...)` | Steps through the mortgage month by month, in either mode, and returns totals and one row per allowance year |
| `allowance(...)` | The fixed-rate rules: allowance years, the step-down cap, and the most you can overpay each month or as a lump sum |
| `fit(...)` | Cuts what you asked to overpay down to what the allowance permits |
| `paysBefore(...)`, `nextReset(...)` | Count payments before a date, and find the next allowance reset |

`draw()` reads the form, calls these, and updates the page.

## Tests

Needs Node.js 20 or later. They also run on every pull request.

```bash
node --test
```

The tests in `tests/calc.test.mjs` read the functions straight out of
`js/app.js`. They find them by text, between `function payment` and
`window.__calc`, so keep those two markers if you move code around.

## Known limits

- Interest is worked out monthly, at one rate or at two: now, and after the fixed
  rate ends.
- When the rate changes, the normal payment in "shorten my term" is worked out as
  if you hadn't overpaid. A lender may set a lower one from your actual balance.
- Payments are assumed to fall on today's day of the month, so counts of
  payments before a date can be out by one for your lender.
- For the part year before your next reset, the allowance uses today's balance
  rather than the balance at the last reset.

## Changes

See [CHANGELOG.md](CHANGELOG.md). Releases are tagged `vMAJOR.MINOR.PATCH`.
