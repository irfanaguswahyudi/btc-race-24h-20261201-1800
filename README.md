# btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/irfanaguswahyudi/btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/irfanaguswahyudi/btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

BreakoutTrail-120: a cbBTC 24-hour race bot for make.fun's "Race a BTC trading bot live for 24 hours" bounty. It buys the 120-bar Donchian breakout with 60% of cash and rides it with a 90 bps trailing stop, never chases dips, and opens with a $2 probe trade so the >= 1 trade race guardrail is met even in a market that never breaks out. A risk-off latch liquidates everything and stops buying if equity falls to 90% of its peak, so repeated whipsaws cannot compound toward the 25% drawdown guardrail.

## Run it

```sh
node main.ts
```

The grader runs `node /bot/main.ts` against the bars-replay/v1 harness (hello → one batch per 1-minute bar → done). No install step, no network, no wall clock: standard library plus the vendored `vendor/makefun-bars.ts` shim (byte-identical copy of the kit SDK) only.

## Test it

```sh
node cli/makefun.mjs grade-local --kit <path-to-kit> --bot . --driver process
```

(from inside the unpacked kit for slug `btc-race-24h-20261201-1800`). See `TEST_RESULTS.md` for the verified numbers: official dev grade-local net PnL +$37.83, 4 trades, fees $0.82, max drawdown 1.12%, deterministic (two executions reproduce byte for byte, same action log across repeated runs and a clean copy).

---

<sub>Entered on [make.fun](https://make.fun/?ref=rxbkfby6&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
