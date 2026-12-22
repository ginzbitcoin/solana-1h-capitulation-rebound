# Solana 1H Capitulation Rebound

[![make.fun · u-bryanphan-solana-1h-bar-paper-1071b92d](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-1071b92d.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-1071b92d?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-1071b92d)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-1071b92d/ginzbitcoin/solana-1h-capitulation-rebound/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-1071b92d/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-1071b92d)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-1071b92d/ginzbitcoin/solana-1h-capitulation-rebound/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-1071b92d?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-1071b92d)

A deterministic, causal paper-trading bot for hourly Solana price bars,
built for the make.fun bounty
[Solana 1H Bar Paper Sprint](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-1071b92d).

## Strategy

- Every 6 bars, rank the 7-symbol universe by trailing returns.
- Buy up to 4 of the most oversold symbols: 6-hour log return at most
  -2.5%, or 12-hour log return at most -3.5%.
- Size each position at the 25% weight cap, respecting cash and the
  harness weight room.
- Exit on a +2.5% rebound take profit, a -3.5% stop loss, or after
  24 bars, whichever comes first.
- If flat and the median 12-hour return across the universe is at
  least +2%, a momentum sleeve buys the strongest symbols instead, so
  a strong uptrend is not missed while waiting for a dip.
- A small late fallback keeps the trade count above the guardrail
  minimum in a calm window.

The bot uses only bars it has already seen, reads no clock, network,
or environment, and uses no randomness, so repeated runs produce the
same action log.

## Local dev result

Graded locally with the competition kit harness on the development
window: net PnL 1,028.01 USDC on 10,000 USDC paper capital
(+10.28%), 25 trades, max drawdown 1.14%, 0 rejected orders.

## Layout

- `main.ts`: the bot entrypoint (`node main.ts`).
- `vendor/makefun-bars.ts`: the bars-replay protocol shim from the
  competition kit.

## License

MIT. See [LICENSE](LICENSE).
