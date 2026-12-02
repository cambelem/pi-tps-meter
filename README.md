# pi-tps-meter

A small pi extension that adds a live tokens-per-second line to the footer.

pi already prints a stats line (tokens in and out, cache hit rate, cost, context usage). This
extension renders one more line beneath it, so the built-in line stays exactly as it was.

## What it shows

**While a response streams** (repainted at most every 150 ms):

    43 tok/s · 12.3s · 900 out

**Between responses**, so the turn clock keeps moving while tools run:

    42.1s · 3.2k out · last 47 tok/s

**When the turn ends**, the turn total and the rate averaged over it.

## How the rate is measured

Decode rate is the output tokens divided by the time between the first and last streamed delta.
Measuring from the first delta rather than from the request means prefill and time to first token
do not drag the number down; TTFT is reported separately, once per response, next to the wall
time. The rate shown during streaming is an estimate: tokens are inferred from characters using a
ratio learned from the previous response, which keeps the live figure close without a tokenizer.
The final figure for each response uses the token counts the provider reports.

## Install

    mkdir -p ~/.pi/agent/extensions
    cp tps-meter.ts ~/.pi/agent/extensions/

pi auto-discovers `*.ts` files in `~/.pi/agent/extensions/` (global) and `.pi/extensions/`
(project-local). Run `/reload` in a running session to load it without a restart. If
`PI_CODING_AGENT_DIR` is set, use `$PI_CODING_AGENT_DIR/extensions/` instead.

## Requirements

A pi build with extension support and `ctx.ui.setStatus`. The extension listens to `turn_start`,
`message_start`, `message_update`, `message_end`, `turn_end` and `session_shutdown`. It has no
dependencies: the only import is a type import from the pi package, erased at load time.

## License

Apache-2.0. See `LICENSE`.