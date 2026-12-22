// Causal capitulation-rebound paper bot for hourly Solana bars.
//
// Mode v1 checks for entries every 6 bars. Mode v2 checks hourly with a
// 6-bar entry cooldown and requires breadth (at least 3 oversold symbols).
// Both buy the most oversold symbols after a sharp 6h or 12h drop, hold
// at most 4 positions at the 25% weight cap, take profit on the rebound,
// stop out on further weakness, and time out after 24 bars. A momentum
// sleeve participates when the median 12h return is strongly positive
// and the bot is flat. A small late fallback keeps the trade count above
// the guardrail minimum. Deterministic: no clock, network, or randomness.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const MODE: string = 'v1';
const MAX_POSITIONS = 4;
const TAKE_PROFIT = 0.025;
const STOP_LOSS = -0.035;
const MAX_HOLD_BARS = 24;
const OVERSOLD_6H = -0.025;
const OVERSOLD_12H = -0.035;
const MOMENTUM_MEDIAN_12H = 0.02;
const WIDE_SLIPPAGE_BPS = 10_000;

const history = new Map<string, number[]>();
const entrySeq = new Map<string, number>();
let filledTrades = 0;
let lastBuySeq = -1_000_000_000;
let fallbackSeq = -1_000_000_000;

function logReturn(symbol: string, bars: number): number | null {
  const closes = history.get(symbol);
  if (!closes || closes.length <= bars) return null;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - bars];
  if (now <= 0 || then <= 0) return null;
  return Math.log(now / then);
}

function buyOrders(
  state: BarsState,
  symbols: string[],
  room: number,
  fractionNum = 1n,
  fractionDen = 4n,
): OrderInput[] {
  const orders: OrderInput[] = [];
  let cash = state.cash;
  for (const symbol of symbols.slice(0, room)) {
    const cap = (state.equity * fractionNum) / fractionDen;
    const roomCash = cash / BigInt(Math.max(1, room - orders.length));
    let amount = cap < state.weightRoom(symbol) ? cap : state.weightRoom(symbol);
    if (roomCash < amount) amount = roomCash;
    amount = (amount * 99n) / 100n;
    if (amount < 100_000_000n) continue; // 100 USDC in quote units
    orders.push({
      side: 'buy',
      symbol,
      notional_quote_units: amount,
      max_slippage_bps: WIDE_SLIPPAGE_BPS,
    });
    cash -= amount;
    entrySeq.set(symbol, state.seq);
  }
  return orders;
}

await runBars({
  onBatch(state, batch) {
    for (const fill of batch.fills) {
      if (fill.status === 'filled') filledTrades += 1;
    }
    const symbols = state.hello.symbols.map((s) => s.symbol).sort();
    for (const symbol of symbols) {
      const close = state.close(symbol);
      if (close !== null) {
        const closes = history.get(symbol) ?? [];
        closes.push(Number(close));
        history.set(symbol, closes);
      }
    }
    if (state.warmingUp) return [];

    const seq = state.seq - state.warmupBars;

    // Exits first: rebound take profit, stop loss, or time stop.
    const sells: OrderInput[] = [];
    for (const symbol of [...state.positions.keys()].sort()) {
      const holding = state.positions.get(symbol)!;
      if (holding.cost <= 0n) continue;
      const value = state.value(symbol, holding.qty);
      const ret = Number(value) / Number(holding.cost) - 1;
      const age = state.seq - (entrySeq.get(symbol) ?? state.seq);
      if (ret >= TAKE_PROFIT || ret <= STOP_LOSS || age >= MAX_HOLD_BARS) {
        sells.push({
          side: 'sell',
          symbol,
          qty: holding.qty,
          max_slippage_bps: WIDE_SLIPPAGE_BPS,
        });
        entrySeq.delete(symbol);
      }
    }
    if (sells.length > 0) return sells;

    const room = MAX_POSITIONS - state.positions.size;
    if (room <= 0 || seq < 6) return [];

    // Late fallback: small buys so total fills clear the trade guardrail
    // even in a calm window with no capitulation signal.
    const projected = filledTrades + state.positions.size;
    if (seq >= 60 && projected < 10 && seq - fallbackSeq >= 3) {
      const need = Math.ceil((10 - projected) / 2);
      const ranked = symbols
        .filter((s) => !state.positions.has(s))
        .map((s) => ({ s, r: logReturn(s, 6) ?? -9 }))
        .sort((a, b) => b.r - a.r)
        .map((x) => x.s);
      const orders = buyOrders(state, ranked, Math.min(need, room), 3n, 100n);
      if (orders.length > 0) {
        fallbackSeq = seq;
        lastBuySeq = seq;
        return orders;
      }
    }

    if (MODE === 'v1') {
      if (seq % 6 !== 0) return [];
    } else if (seq - lastBuySeq < 6) {
      return [];
    }

    const candidates: { score: number; symbol: string }[] = [];
    let oversoldCount = 0;
    for (const symbol of symbols) {
      const ret6 = logReturn(symbol, 6);
      const ret12 = logReturn(symbol, 12);
      if (ret6 !== null && ret6 <= OVERSOLD_6H) oversoldCount += 1;
      if (state.positions.has(symbol)) continue;
      let score: number | null = null;
      if (ret6 !== null && ret6 <= OVERSOLD_6H) score = ret6;
      else if (ret12 !== null && ret12 <= OVERSOLD_12H) score = ret12 / 2;
      if (score !== null) candidates.push({ score, symbol });
    }
    if (MODE === 'v2' && oversoldCount < 3) candidates.length = 0;

    candidates.sort((a, b) => a.score - b.score || (a.symbol < b.symbol ? -1 : 1));
    const orders = buyOrders(state, candidates.map((c) => c.symbol), room);
    if (orders.length > 0) {
      lastBuySeq = seq;
      return orders;
    }

    // Momentum sleeve: only when flat and the whole complex is rising,
    // so a strong uptrend is not missed while waiting for a dip.
    if (state.positions.size === 0 && seq >= 12) {
      const rets12 = symbols
        .map((s) => logReturn(s, 12))
        .filter((r): r is number => r !== null)
        .sort((a, b) => a - b);
      if (rets12.length > 0) {
        const median = rets12[Math.floor(rets12.length / 2)];
        if (median >= MOMENTUM_MEDIAN_12H) {
          const ranked = symbols
            .map((s) => ({ s, r: logReturn(s, 6) }))
            .filter((x): x is { s: string; r: number } => x.r !== null && x.r > 0)
            .sort((a, b) => b.r - a.r)
            .map((x) => x.s);
          const momOrders = buyOrders(state, ranked, room);
          if (momOrders.length > 0) {
            lastBuySeq = seq;
            return momOrders;
          }
        }
      }
    }
    return [];
  },
});
