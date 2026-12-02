// BreakoutTrail-120 — cbBTC 24h race bot for make.fun btc-race-24h-20261201-1800.
//
// Strategy (chosen by simulation, not by guessing; see TEST_RESULTS.md):
//   - Early $2 probe: one tiny buy on the first tradable bar, exited at the next
//     decision, so the >= 1 trade race guardrail is met even in a market that
//     never breaks out. Counted only from a confirmed filled buy.
//   - Donchian breakout: when flat, buy with 60% of cash at entry when the close exceeds
//     the maximum close of the previous 120 bars. No take-profit. (60% is allocation
//     AT ENTRY, not a maintained exposure cap: after a 20% rise the holding weight
//     drifts to ~64.3%; see ENTRY_WEIGHT_BPS.)
//   - Trailing stop: while holding, track the peak close since entry (seeded
//     from the actual entry fill price); when the close falls >= 90 bps below
//     the peak, latch a mandatory exit and sell everything. A rebound never
//     cancels a latched exit.
//   - Risk-off latch: a SAMPLED liquidation threshold, not a drawdown cap.
//     When authoritative equity falls to <= 90% of its peak, liquidate and
//     never buy again. It bounds repeated-whipsaw losses far below the 25%
//     drawdown guardrail, but fills happen at the next open, so the realized
//     drawdown can overshoot the trigger (depth-collapse fixture: 10.28%).
//     A single 1-minute gap cannot be prevented by any stop, so gap risk is
//     sized down, not claimed away (see ENTRY_WEIGHT_BPS).
//   - Sizing: breakout entries risk 60% of cash, not 100%. A -26% one-bar gap
//     on a 60% position costs ~15.6% of equity (24.0% even stacked on a 10%
//     prior drawdown: 0.10 + 0.90*0.60*0.26), inside the 25% guardrail; at
//     100% the same gap breaches it (26.12% demonstrated). The cost is
//     proportionally less upside in strong-trend windows; the guardrail
//     breach is binary (ranks below every compliant entry), so the trade is
//     taken deliberately.
//   - One order per reply at most; entries are level-based (a rejected buy is
//     retried only while the current breakout still qualifies); exits are
//     latched (a rejected sell is retried every bar until flat).
//   - Runner contract (RULES.txt, verified in grade-local + e2e fixtures):
//     every order's fill/rejection is reported in the NEXT batch, so no order
//     can stay unresolved across callbacks and pendingId can never go stale;
//     the state machine reconciles from the authoritative account snapshot
//     every batch. No timeout logic is added because the contract guarantees
//     the report; a timeout that fired on a delayed report could duplicate
//     an order.
//
// Execution rules: buy max_slippage 100 bps; mandatory sells 10000 bps so a
// stop is not rejected for slippage — that is NOT a price floor: a latched
// sell fills at the next open whatever the price, and the execution cost is
// real (depth-collapse fixture: -$59.59 at pre-fix 100% sizing, kept as the
// conservative bound; at 60% the same collapse costs proportionally less).
// No new discretionary entries after batch 1438 (last fillable decision;
// an order decided at 1439 is rejected after_end). Cooldown 5 batches after a confirmed strategy exit fill; probe exits set no cooldown. All decisions from
// batch data only: no clock, no randomness, no environment, no network.
// Prices are compared as bigints; amounts are quote units (1 USDC = 1e6).
// Time notions: the breakout lookback counts OBSERVED closes (missing bars
// stretch it in elapsed minutes); cooldown and cutoff count BATCHES
// (sequence numbers, race-relative).

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const N_BREAK = 120; // breakout lookback, in bars
const TRAIL_BPS = 90; // trailing stop below the peak close, in bps
const BUY_SLIPPAGE_BPS = 100; // discretionary buys
const PROBE_BUY_SLIPPAGE_BPS = 1000; // probe buy only (R2 finding 10): a $2 guardrail trade must fill even on a fast open; normal entries stay at 100 bps
const SELL_SLIPPAGE_BPS = 10_000; // latched mandatory sells: fill through gaps
const ENTRY_CUTOFF_SEQ = 1438; // last fillable decision (an order decided at 1439 is rejected after_end); open positions are marked at the last close, so a late entry is a calculated final-bar gamble, not a compliance risk
const COOLDOWN_BARS = 5; // batches after a confirmed STRATEGY exit fill before re-entry (probe exits do not set cooldown)
const RISK_OFF_BPS = 9_000; // equity <= 90% of peak equity -> liquidate, stop buying
const ENTRY_WEIGHT_BPS = 6000; // breakout entries risk 60% of cash (gap budget, see header)
const PROBE_USDC = 2_000_000n; // $2 probe notional, in quote units

let seq = 0;
const hist: bigint[] = []; // closes of fresh bars only, oldest first
let peak: bigint | null = null; // peak close (or entry fill price) since entry
let filledBuys = 0;
let exitReq = false; // latched mandatory exit, cleared only when flat
let riskOff = false; // latched, never cleared
let coolUntil = -1; // earliest batch seq for a new entry
let probeDone = false; // probe buy fill confirmed
let probeSent = false; // probe buy sent, fill not yet reported
let probeOpen = false; // holding the probe position
let peakEq: bigint | null = null; // peak authoritative equity, quote units
let pendingId: string | null = null; // last sent order, fill not yet reported
let idCounter = 0;

function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}${idCounter}`;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    seq = batch.seq;
    const sym = state.hello.symbols[0].symbol;
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const fresh = batch.bars.some((b) => b.symbol === sym);
    const close = fresh ? state.close(sym) : null;
    const heldQty = state.positions.get(sym)?.qty ?? 0n;
    const holding = heldQty > 0n;

    // (1) Process this batch's fill reports before deciding anything.
    // The account snapshot in state is authoritative for cash/positions.
    for (const f of batch.fills) {
      if (f.client_id === pendingId) pendingId = null;
      if (f.status !== 'filled') continue;
      if (f.side === 'buy') {
        filledBuys += 1;
        peak = BigInt(f.price); // seed protection from the actual fill price
        if (f.client_id.startsWith('p')) {
          probeDone = true;
          probeSent = false;
          probeOpen = true;
        }
      } else if (f.side === 'sell') {
        const wasProbe = probeOpen;
        probeOpen = false;
        if (!holding) {
          exitReq = false;
          // A completed probe exit sets no strategy cooldown: with preloaded
          // warm-up history an early breakout could otherwise be suppressed.
          if (!wasProbe) coolUntil = seq + COOLDOWN_BARS;
        }
      }
    }
    // A rejected probe buy may be retried: only a confirmed fill completes it.
    if (probeSent && !probeDone) {
      const probeFill = batch.fills.find((f) => f.client_id.startsWith('p'));
      if (probeFill && probeFill.status === 'rejected') probeSent = false;
    }

    // (2) Risk-off latch from authoritative equity.
    if (peakEq === null) peakEq = state.equity;
    if (state.equity > peakEq) peakEq = state.equity;
    if (!riskOff && state.equity * 10_000n <= peakEq * BigInt(RISK_OFF_BPS)) {
      riskOff = true;
    }

    // (3) Breakout signal, evaluated BEFORE appending the current close.
    // Including the current close would make a strict breakout impossible.
    const entrySig =
      fresh &&
      close !== null &&
      hist.length >= N_BREAK &&
      close > hist.slice(-N_BREAK).reduce((m, c) => (c > m ? c : m), 0n);

    // (4) Peak update on fresh bars, then the trailing-stop trigger (latched).
    if (holding && fresh && close !== null) {
      peak = peak === null ? close : peak > close ? peak : close;
      if (peak !== null && close * 10_000n <= peak * BigInt(10_000 - TRAIL_BPS)) {
        exitReq = true;
      }
    }

    // (5) Append the current close after evaluation (fresh bars only; a
    // missing bar contributes no observation and triggers no fresh signal).
    if (fresh && close !== null) hist.push(close);

    // No orders during warm-up (they would be rejected); history still counts.
    if (state.warmingUp) return [];

    const send = (order: OrderInput): OrderInput[] => {
      pendingId = order.client_id!;
      return [order];
    };

    // (6) Order selection, one order per reply, by priority.
    // Latched mandatory exit first: a rebound never cancels it.
    if (holding && exitReq) {
      return send({ side: 'sell', symbol: sym, qty: heldQty, max_slippage_bps: SELL_SLIPPAGE_BPS, client_id: nextId('x') });
    }
    // Risk-off liquidation.
    if (holding && riskOff) {
      exitReq = true;
      return send({ side: 'sell', symbol: sym, qty: heldQty, max_slippage_bps: SELL_SLIPPAGE_BPS, client_id: nextId('x') });
    }
    // Early probe: first fresh tradable bar, only until its fill is confirmed.
    // Conditional on execution: a filled probe buy alone satisfies the >= 1
    // trade guardrail (the competition credits buy-and-hold with 1 trade).
    if (!probeDone && !probeSent && filledBuys === 0 && !holding && !riskOff && fresh && pendingId === null) {
      const notional = PROBE_USDC > minNotional * 2n ? PROBE_USDC : minNotional * 2n;
      probeSent = true;
      return send({ side: 'buy', symbol: sym, notional_quote_units: notional, max_slippage_bps: PROBE_BUY_SLIPPAGE_BPS, client_id: nextId('p') });
    }
    // Probe exit: latched on the probe position itself, not on a fresh close
    // or a dollar-value heuristic — a missing bar must not strand the probe.
    if (holding && probeOpen) {
      exitReq = true;
      return send({ side: 'sell', symbol: sym, qty: heldQty, max_slippage_bps: SELL_SLIPPAGE_BPS, client_id: nextId('x') });
    }
    // Normal breakout entry: 60% of cash, only while the signal qualifies now.
    // Gated on !exitReq so no entry can fire while an exit is latched.
    if (!holding && !riskOff && !exitReq && entrySig && seq <= ENTRY_CUTOFF_SEQ && seq >= coolUntil && pendingId === null) {
      const notional = (state.cash * BigInt(ENTRY_WEIGHT_BPS)) / 10_000n;
      if (notional >= minNotional) {
        return send({ side: 'buy', symbol: sym, notional_quote_units: notional, max_slippage_bps: BUY_SLIPPAGE_BPS, client_id: nextId('e') });
      }
    }
    return [];
  },
});
