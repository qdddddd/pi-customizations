import assert from "node:assert/strict";
import test from "node:test";
import { formatPathLine, shortenDir, shortenModel, statsOnly, type TextMeasure } from "./footer.ts";

const dim = (text: string) => `\x1b[38;2;102;92;84m${text}\x1b[39m`;

test("hides the four token totals and model while preserving the remaining stats and their colours", () => {
	const warn = "\x1b[38;2;157;55;0m71.0%/872k (auto)\x1b[39m";
	const line = dim(`↑16k ↓40 R1.2M W9.4k CH86.3% $0.032 (sub) ${warn}`) + dim("                    (magpie) codex/gpt-6.2-sol • medium");
	assert.equal(statsOnly(line), dim(`🖫86.3% $0.032 (sub) ${warn}`) + "\x1b[38;2;102;92;84m" + "\x1b[39m");
});

test("preserves later metrics when token totals are absent and there is no model text", () => {
	const remaining = dim("$0.032 1.8%/872k (auto)");
	assert.equal(statsOnly(dim("↓40 $0.032 1.8%/872k (auto)")), remaining);
	assert.equal(statsOnly(remaining), remaining);
	assert.equal(statsOnly(""), "");
});

test("shortenDir abbreviates ancestor segments fish-style while preserving root, dot-prefixes, and basename", () => {
	assert.equal(shortenDir("~/Projects/ty/sworks/AlphaForge"), "~/P/t/s/AlphaForge");
	assert.equal(shortenDir("~/Projects/ty/AlphaForge-Kronos/.worktrees/fix-bug"), "~/P/t/A/.w/fix-bug");
	assert.equal(shortenDir("/var/log/nginx/access"), "/v/l/n/access");
	assert.equal(shortenDir("foo/bar/baz"), "f/b/baz");
	assert.equal(shortenDir("~/.pi"), "~/.pi");
	assert.equal(shortenDir("/tmp"), "/tmp");
	assert.equal(shortenDir("~"), "~");
	assert.equal(shortenDir("/"), "/");
});

test("shortenModel strips namespaces, dates, and redundant family prefixes without losing identity", () => {
	assert.equal(shortenModel("claude/claude-opus-5-6"), "opus-5.6");
	assert.equal(shortenModel("claude/claude-sonnet-5-6"), "sonnet-5.6");
	assert.equal(shortenModel("claude-opus-4-5-20251101"), "opus-4.5");
	assert.equal(shortenModel("claude-opus-5"), "opus-5");
	assert.equal(shortenModel("gemini-4-neon"), "4-neon");
	assert.equal(shortenModel("gemini-4-carbon"), "4-carbon");
	assert.equal(shortenModel("gemini-helium"), "helium");
	assert.equal(shortenModel("codex/gpt-6.3-astra"), "6.3-astra");
	assert.equal(shortenModel("gpt-6.2-sol"), "6.2-sol");
	assert.equal(shortenModel("gpt-5.4"), "gpt-5.4");
	assert.equal(shortenModel("gpt-4o-2024-08-06"), "gpt-4o");
	assert.equal(shortenModel("gpt-4o-mini"), "4o-mini");
	assert.equal(shortenModel("group/auto-opus"), "auto-opus");
});

test("formatPathLine keeps full text when it fits and shortens progressively as width shrinks", () => {
	const parts = {
		dir: "~/Projects/ty/sworks/AlphaForge",
		branch: "main",
		model: "claude/claude-opus-5-6",
	};
	assert.equal(formatPathLine(parts, 80), "~/Projects/ty/sworks/AlphaForge (main) • claude/claude-opus-5-6");
	assert.equal(formatPathLine(parts, 60), "~/Projects/ty/sworks/AlphaForge (main) • claude-opus-5-6");
	assert.equal(formatPathLine(parts, 50), "~/P/t/s/AlphaForge (main) • claude-opus-5-6");
	assert.equal(formatPathLine(parts, 40), "~/P/t/s/AlphaForge (main) • opus-5.6");
	assert.equal(formatPathLine(parts, 32), "…/AlphaForge (main) • opus-5.6");
	assert.equal(formatPathLine(parts, 28), "AlphaForge (main) • opus-5.6");
});

test("formatPathLine trims long branches first, preserves model versions, and drops the branch when very narrow", () => {
	const longBranch = {
		dir: "~/Projects/ty/kronos",
		branch: "feat/very-long-branch-name",
		model: "gemini-4-neon",
	};
	assert.equal(formatPathLine(longBranch, 30), "kronos (feat/very-l…) • 4-neon");

	const tightAll = {
		dir: "~/Projects/ty/AlphaForge-Kronos",
		branch: "feat/narrow-statusline",
		model: "claude/claude-sonnet-5-6",
	};
	assert.equal(formatPathLine(tightAll, 30), "AlphaFo… (feat/…) • sonnet-5.6");
	assert.equal(formatPathLine(tightAll, 24), "AlphaF… (fea…) • son…5.6");
	assert.equal(formatPathLine(tightAll, 17), "AlphaF… • son…5.6");
});

test("formatPathLine handles missing branch or model, wide characters, and never exceeds the requested width", () => {
	assert.equal(formatPathLine({ dir: "~/.pi", model: "claude/claude-sonnet-5-6" }, 20), "~/.pi • sonnet-5.6");
	assert.equal(formatPathLine({ dir: "~/Projects/ty/AlphaForge", branch: "feat/long-branch-name" }, 24), "AlphaForge (feat/long-…)");
	assert.equal(formatPathLine({ dir: "~/Projects/ty/AlphaForge" }, 8), "AlphaFo…");

	const wideMeasure: TextMeasure = {
		widthOf: (text) => [...text].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0),
		truncate(text, maxWidth, ellipsis) {
			if (maxWidth <= 0) return "";
			if (wideMeasure.widthOf(text) <= maxWidth) return text;
			const ellW = wideMeasure.widthOf(ellipsis);
			if (ellW >= maxWidth) return ellipsis.slice(0, maxWidth);
			let out = "";
			let w = 0;
			for (const ch of text) {
				const cw = wideMeasure.widthOf(ch);
				if (w + cw > maxWidth - ellW) break;
				out += ch;
				w += cw;
			}
			return out + ellipsis;
		},
	};
	const cases = [
		{ dir: "~/Projects/ty/AlphaForge-Kronos/.worktrees/fix-metrics", branch: "feat/narrow-status", model: "claude/claude-sonnet-5-6" },
		{ dir: "~/Projects/中文目录/项目名", branch: "main", model: "gemini-4-neon" },
		{ dir: "~/.pi", model: "gpt-6.3-astra" },
		{ dir: "~", branch: "main", model: "gpt-5.4" },
	];
	for (const c of cases) {
		for (let width = 0; width <= 80; width++) {
			const out = formatPathLine(c, width, wideMeasure);
			assert.ok(
				wideMeasure.widthOf(out) <= width,
				`width ${width} exceeded by ${JSON.stringify(out)} (got ${wideMeasure.widthOf(out)})`,
			);
		}
	}
});
