# Changelog

All notable changes to the mortgage overpayment calculator. Newest first.
Versions follow [Semantic Versioning](https://semver.org/): the major number
goes up when results or inputs change in a way you'd need to re-check, the
minor number for new features, the patch number for fixes.

## Unreleased

### Added
- An optional rate for after your fixed rate or deal ends, with or without an
  overpayment limit. Leave it blank and results are the same as before. Fill it
  in and the payments, interest, savings and year-by-year table all use the new
  rate from that date.

### Changed
- "Rate type" is now "Overpayment limit", with "Yearly overpayment limit" or
  "No overpayment limit", because some trackers have a yearly limit too.
- The font is served with the page instead of from Google, so opening the
  calculator sends nothing to other sites.

## 2.0.0 - 2026-12-22

Some results change. Re-check anything worked out in the weeks before an
allowance reset, or with a monthly extra that steps down.

### Fixed
- Typing a new balance, allowance or other mortgage detail no longer wipes the
  monthly extra or lump sum. Amounts are cut to fit only while they have to be.
- A lump sum paid now always counts against the current allowance year. In the
  weeks before a reset it was counted against the next one, and the "Already
  overpaid" field was switched off.
- A lump sum is still limited when the fixed rate ends before your next payment.
- A monthly extra that has stepped down stays down after the fixed rate ends,
  instead of jumping back to the first amount and overstating the saving.
- Missing or impossible mortgage details show a message by the field and hide
  the results, rather than leaving old results up or quietly using another number.
- The balance chart's labels no longer sit on top of its lines on small screens.
- The year-by-year table can be scrolled with the keyboard.
- A lump sum that clears the mortgage shows "Paid off now", not a one-month term.

### Added
- A visible message when an overpayment is cut to the allowance limit.
- The assumption that your rate never changes is stated beside the saving.
- Lowering the payment says when the lower payment starts and what extra you're
  still paying.
- Page description, sharing image and favicon.

## 1.1.1 - 2026-12-22

### Fixed
- The Home and End keys jump to the first and last result tab.
- Screen readers read the monthly overpayment slider as money, for example
  "£200 a month", instead of a bare number.

## 1.1.0 - 2026-12-22

### Added
- A line under the introduction saying the page is for illustrative purposes
  only and is not financial advice, so it's seen before using the calculator.

### Fixed
- Text fields and dropdowns have clearly visible edges in both light and dark
  themes, so they're easier to find for people with low vision.
- Screen readers now hear when an amount is cut back to the allowance limit,
  when the fixed-rate end date is missing, and when overpayments go over the
  allowance, followed by the key result once typing pauses. They no longer
  re-read the whole results card on every keystroke.
- The allowance reset day and month fields can be selected by voice control
  using the words shown on screen.

## 1.0.0 - 2026-12-22

First release.

### Added
- Enter your balance, interest rate and remaining term, as years and months or
  as payments left, and see your monthly payment, total left to repay and the
  interest in it.
- Add a monthly overpayment (slider or box) and a one-off lump sum.
- Compare two options in tabs: **shorten my term** (payment stays the same) and
  **lower my payment** (term stays exactly the same). Each tab shows interest
  saved, new term, monthly payments and totals, a balance chart and a
  year-by-year table.
- Fixed-rate overpayment allowance:
  - set the yearly percentage (10% by default), based on the balance on each
    reset date or on the original loan;
  - set the day it resets each year, the date your fixed rate ends, and how
    much you've already overpaid since the last reset;
  - overpayment fields stop at the most you can pay without a charge, in every
    allowance year of the fixed rate;
  - optionally let the monthly extra step down each year as the allowance
    shrinks, so you can overpay more now.
- No limit on tracker or variable rates, or after the fixed rate ends.
- A short guide to making overpayments with any UK lender.

### Known limits
- Interest is worked out monthly at one rate for the whole term.
- Payments are assumed to fall on today's day of the month, so counts of
  payments before a date can be out by one for your lender.
- For the part year before your next reset, the allowance uses today's
  balance rather than the balance at the last reset.
- A guide, not financial advice: check your offer letter or ask your lender.
