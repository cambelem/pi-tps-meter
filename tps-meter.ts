/**
 * Footer meter: live decode rate, TTFT, per-turn wall time.
 *
 * Renders as an extension status line under the built-in footer, so the default stats line
 * (↑↓ tokens, cache hit, cost, context %) stays untouched.
 *
 *   streaming   ⚡ ~43 tok/s · 12.3s · 900 out
 *   between     ⏱ 42.1s · 3.2k out · last 47 tok/s
 *   turn done   ✓ turn 68.2s · 4.1k out · 60 tok/s
 *
 * Decode rate = output tokens / (last stream delta − first stream delta), so prefill/TTFT does
 * not pollute it. TTFT is reported once per response instead.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const fmtDur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, "0")}s` : `${s.toFixed(1)}s`);
const fmtTok = (n: number) => (n < 1000 ? `${Math.round(n)}` : n < 10000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`);

export default function (pi: ExtensionAPI) {
	let ctx: ExtensionContext | undefined;
	let turnStart = 0;
	let turnOut = 0;
	let t0 = 0;
	let tFirst = 0;
	let tLast = 0;
	let chars = 0;
	let streaming = false;
	let lastDecodeTps: number | undefined;
	let lastPaint = 0;
	// tokens per character, learned from the last response so the live estimate matches the tokenizer
	let ratio = 0.25;
	let timer: ReturnType<typeof setInterval> | undefined;

	const paint = () => {
		if (!ctx || !turnStart) return;
		const theme = ctx.ui.theme;
		const out = Math.round(chars * ratio);
		if (streaming) {
			const decode = Math.max(1, tLast - tFirst) / 1000;
			const rate = decode >= 0.25 ? `${Math.round(out / decode)} tok/s` : "…";
			ctx.ui.setStatus(
				"tps",
				theme.fg("accent", `⚡ ~${rate}`) + theme.fg("dim", ` · ${fmtDur(decode)} · ${fmtTok(out)} out`),
			);
		} else {
			const elapsed = (Date.now() - turnStart) / 1000;
			ctx.ui.setStatus(
				"tps",
				theme.fg("warning", `⏱ ${fmtDur(elapsed)}`) +
					theme.fg("dim", ` · ${fmtTok(turnOut)} out${lastDecodeTps ? ` · last ${lastDecodeTps} tok/s` : ""}`),
			);
		}
	};

	const stopTimer = () => {
		if (timer) clearInterval(timer);
		timer = undefined;
	};

	pi.on("turn_start", (_e, c) => {
		ctx = c;
		turnStart = Date.now();
		turnOut = 0;
		timer ??= setInterval(paint, 1000); // keeps the elapsed clock moving while tools run
	});

	pi.on("message_start", (e) => {
		if (e.message.role !== "assistant") return;
		t0 = Date.now();
		tFirst = 0;
		tLast = 0;
		chars = 0;
		streaming = false;
		lastPaint = 0;
	});

	pi.on("message_update", (e, c) => {
		const ev = e.assistantMessageEvent;
		if (ev.type !== "text_delta" && ev.type !== "thinking_delta" && ev.type !== "toolcall_delta") return;
		ctx = c;
		const now = Date.now();
		if (!tFirst) tFirst = now;
		tLast = now;
		chars += ev.delta.length;
		streaming = true;
		if (now - lastPaint < 150) return; // chunks arrive far faster than a repaint is useful
		lastPaint = now;
		paint();
	});

	pi.on("message_end", (e, c) => {
		if (e.message.role !== "assistant") return;
		ctx = c;
		streaming = false;
		const usage = e.message.usage;
		turnOut += usage.output;
		const wall = (Date.now() - t0) / 1000;
		const decode = tFirst ? Math.max(1, tLast - tFirst) / 1000 : 0;
		const ttft = tFirst ? (tFirst - t0) / 1000 : wall;
		if (chars > 200 && usage.output > 0) ratio = usage.output / chars;
		lastDecodeTps = decode ? Math.round(usage.output / decode) : undefined;
		const theme = c.ui.theme;
		c.ui.setStatus(
			"tps",
			theme.fg("accent", lastDecodeTps ? `${lastDecodeTps} tok/s` : fmtDur(wall)) +
				theme.fg("dim", ` · ${fmtTok(usage.output)} out · ttft ${fmtDur(ttft)} · wall ${fmtDur(wall)}`),
		);
	});

	pi.on("turn_end", (_e, c) => {
		if (!turnStart) return;
		ctx = c;
		stopTimer();
		const wall = (Date.now() - turnStart) / 1000;
		const rate = wall > 0 ? Math.round(turnOut / wall) : 0;
		c.ui.setStatus(
			"tps",
			c.ui.theme.fg("success", `✓ turn ${fmtDur(wall)}`) +
				c.ui.theme.fg("dim", ` · ${fmtTok(turnOut)} out · ${rate} tok/s`),
		);
	});

	pi.on("session_shutdown", stopTimer);
}