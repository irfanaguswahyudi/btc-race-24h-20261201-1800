# TEST_RESULTS — btc-race-24h-20261201-1800 ("BreakoutTrail-120")

All numbers below are from real runs, not estimates. Official = kit `grade-local`
(kit fresh, downloaded 2026-12-01 from https://make.fun/c/btc-race-24h-20261201-1800/kit).
Simulator = /tmp/btc24h/sim2.py + e2e.py (float mirror + real-TS subprocess driver).

## Official dev grade-local (kit, `--driver process`) — FINAL CODE (post-critique-R2 fixes)
- Command: `node cli/makefun.mjs grade-local --kit . --bot <package> --driver process`
- **Net PnL +$23.365889** (return 2.34%), **4 trades**, win rate 0.500, **maxDD 0.66%**,
  exposure 0.413, sharpe 0.0509, **0 rejected**, fees **$0.491047**, PnL at 2x fees +$22.866285
- **Guardrails MET** (trades ok, drawdown ok). Dev gate (PnL > $0) PASS.
- L1 regrade reproduced byte for byte. `action_log_sha256 3c4acbfb9fde01e5a7be168c0694f4b4f6da490317260dfbaaf4453e0e6e59e3`
- Identical PnL/trades/fees/maxDD to the pre-R2-fix run (action_log_sha256 3ae08f8e...) — the
  R2 fixes (probe tolerance 1000 bps, cutoff 1438, probe-cooldown exemption, header wording)
  change nothing on the dev window: no breakout signal fires in the affected windows.
  Verified by patrol 2026-12-02 06:42 WIB run from clean copy /tmp/btc24h-verify3.
- Trade sequence (dev): $2 probe buy bar 0 → probe sell bar 1; 60%-cash breakout buy
  bar 182 @ ~$58,371 → trailing-stop sell bar 1161 @ ~$60,842.
- PRE-FIX numbers (100% entries, for the record): PnL +$37.833217, 4 trades, maxDD 1.12%,
  action_log_sha256 759c33b9… (builder + patrol verified). The R1 fix caps entries at 60%
  of cash: dev PnL falls by ~$14.47 and now sits BELOW buy-and-hold (+$25.255) on dev —
  the documented price of the gap budget (see below). Dev PnL does not decide the
  ranking; the race window does, and the cap is what keeps the entry compliant in a
  gap world instead of ranking below every compliant entry.

## Baselines (official grade-local, same kit)
- buy-and-hold **+$25.255** (1 trade, maxDD 1.94%)
- momentum **+$29.667** (1 trade, maxDD 1.94%)
- ema-cross -$107.374 (72 trades); rsi-bollinger -$14.902 (13); adx-momentum -$40.005 (28)
- hold-cash $0.00 (0 trades, guardrail FAIL)

## Simulator calibration (exact)
- buy-and-hold sim +$25.256 vs official +$25.255; momentum sim +$29.667 = official +$29.667.

## Strategy-family sweep (sim, full dev window, 1440 bars)
- EMA cross -43.08; RSI 30/65 -64.96; dip-buy 80/150 +0.00 (0 trades);
  momentum pulse L60 +16.13; delayed buy-and-hold bar 120 +36.52 (single-shot, fragile);
  **Donchian N120 trail 90 +37.84 (2 trades)** — chosen. TP 150/250 bps HURTS (+19.75/+28.21).
- Parameter plateau: N120–130 / trail 90 identical (+37.84); N100/N110 far worse in H2
  (-10.99/-11.44 vs -0.62) — N120 is a plateau, not a sharp peak.
- Halves (corrected design): H1 +30.64 (3 trades), H2 -0.67 (4 trades).
- 240-bar standalone blocks (corrected design, probe fires in every block):
  +5.60 / -0.00 / -5.89 / +1.17 / -0.00 / -0.00.

## Adversarial fixtures — REAL main.ts via subprocess driver (/tmp/btc24h/e2e.py)
Same numbers as the float simulator, confirming the shipped code (not just the model).
All rows below are the FINAL code (60% entries, latched probe exit); pre-fix values in brackets.
- Linear crash -15% / -20% / -30% over 1440 bars: PnL -$0.00, 2 trades (probe only),
  maxDD 0.00% — guardrail MET in all three [unchanged].
- Rally +10% then crash -30%: PnL +$41.08, 4 trades, maxDD 0.68% — guardrail MET [+$67.36 pre-fix].
- Repeated false breakouts (+1.2% spike then -1.5% reversal every 150 bars):
  PnL -$27.10, 20 trades, maxDD 3.19% — risk-off latch bounds the whipsaw loss [-$52.98 / 6.03% pre-fix].
- 5% of bars missing at random: PnL +$21.49, 4 trades, maxDD 0.66% — no crash, probe fires [+$34.75 pre-fix].
- **Gap hole CLOSED by the R1 fix: single-bar gap -26% while invested:
  PnL -$120.91, maxDD 16.13% — guardrail MET (was PnL -$202.23, maxDD 26.12% BREACH at
  100% entries).** The 60% entry cap is sized from the judge's own formula: at 10% prior
  drawdown, surviving a further 26% gap inside 25% needs w <= 64.1%; 60% gives 24.0%.
  A >25% one-minute BTC move remains outside any observed 1-minute move (dev 1-min return
  stdev 7.25 bps; a -8% single-bar gap gives maxDD ~8% at 60% sizing).
- Depth collapse to $10k while holding: PnL -$59.59, maxDD 10.28% — guardrail MET
  (exit fills at a ~9% impact haircut via the 10000 bps stop slippage, then risk-off stops).
  NOTE: this row was measured PRE-FIX at 100% entries and is NOT re-scaled — at 60% entries
  the same collapse costs proportionally less; the pre-fix figure is kept as the
  conservative bound. Current loss/profit ratios (post-R2-fix dev PnL +$23.37):
  depth-collapse 2.55x, whipsaw 1.16x, gap fixture 5.17x — compliance in these
  examples does not make them competitive outcomes. The 10000 bps sell tolerance is NOT a price floor: the fill lands
  at the next open whatever the price, and the cost is this -$59.59, not zero.

## Honest limits
- Dev evidence is ONE completed full-size round trip (buy bar 182 → sell bar 1161).
  Halves/blocks/crash tests are sensitivity checks, not independent validation of an edge.
- The design does not prove an unseen-window edge; it proves the mechanics:
  it avoids downtrends (0 trades in linear crashes), banks the drift when it runs,
  and keeps drawdown far below the guardrail in every tested regime except a
  >25% single-bar gap.
- Mode MAX critique R2 (found in /tmp/btc24h-r2, run 06:38 WIB 02 Des, resp_03fc0700):
  **62/100, structural ceiling 80/100 unchanged**. No mandatory state-machine repair;
  R1 interaction risks (a)-(g) traced and cleared. Verdict: "compliance-first and
  competitively unproven". Dev PnL trails buy-and-hold (+$25.26) and momentum (+$29.67).
  The 60% entry cap is allocation AT ENTRY, not a maintained exposure cap (after a 20%
  rise the holding weight drifts to ~64.3%, above the 64.1% envelope used in the gap
  budget — the budget is conditional, not a guarantee). The previous 24h race proved
  the failure mode: Washout Rider (same design family, dev +$26.07 from one round trip)
  scored race -$9.90, rank 4344/5976; winners rode ONE trend, 2-3 trades, +$30-38,
  maxDD 0.80%. This package's dev evidence is no stronger than Washout Rider's was.
- STATUS: paket-siap lokal, skor 62/100 < 95 — TIDAK auto-submit oleh patroli. SUBMIT DIJADWALKAN council morning pickup 02 Des 06:30 WIB: cron satu-kali submit-btc-race-24h-20261201-1800, runonce 02 Des 13:00 WIB (midpoint, SPECS). Sisa untuk submit: repo irfanaguswahyudi/btc-race-24h-20261201-1800 + push (via
  browser), About+topics, bundle (builder session f57a743f di sessions-archive/ +
  sesi run ini), kit check, submit sebelum 03 Des 01:00 WIB. Council (Tia, @tukiyat-99)
  juga membangun versi sendiri bounty ini — versi patroli ini tetap versi Gita sendiri.
