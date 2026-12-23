/**
 * Pi joins the stats with single spaces and separates the model with at least two.
 * Token totals are optional, so match their prefixes to keep the remaining metrics in place.
 */
export function statsOnly(line: string): string {
	const parts = line.split(/(\x1b\[[0-9;]*m)/); // text at even indexes, escape sequences at odd ones
	const firstText = parts[0] ? 0 : 2;
	if (firstText < parts.length) {
		parts[firstText] = parts[firstText]
			.replace(/^(?:[↑↓RW]\d+(?:\.\d+)?[kM]? )+/, "")
			.replace(/^CH(?=\d)/, "🖫");
	}
	for (let i = 0; i < parts.length; i += 2) {
		const cut = parts[i].indexOf("  ");
		if (cut >= 0) return `${parts.slice(0, i).join("")}${parts[i].slice(0, cut)}\x1b[39m`;
	}
	return parts.join("");
}

export interface TextMeasure {
	widthOf(text: string): number;
	truncate(text: string, maxWidth: number, ellipsis: string): string;
}

export interface PathLineParts {
	dir: string;
	branch?: string | null;
	model?: string;
}

const MIN_PART = 4; // minimum useful width for a part before dropping the branch
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const defaultMeasure: TextMeasure = {
	widthOf: (text) => text.length,
	truncate(text, maxWidth, ellipsis) {
		if (maxWidth <= 0) return "";
		if (text.length <= maxWidth) return text;
		if (ellipsis.length >= maxWidth) return ellipsis.slice(0, maxWidth);
		return text.slice(0, maxWidth - ellipsis.length) + ellipsis;
	},
};

function abbreviateSegment(segment: string): string {
	if (!segment) return segment;
	const iter = graphemeSegmenter.segment(segment)[Symbol.iterator]();
	const first = iter.next().value?.segment ?? "";
	if (first !== ".") return first;
	const second = iter.next().value?.segment ?? "";
	return first + second;
}

function splitDir(dir: string): { sep: string; parts: string[]; hasRoot: boolean } {
	const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
	const parts = dir.split(sep);
	const hasRoot = parts[0] === "" || parts[0] === "~" || /^[a-zA-Z]:$/.test(parts[0]);
	return { sep, parts, hasRoot };
}

/** Abbreviate ancestor directories fish-style, keeping the root and final directory intact. */
export function shortenDir(dir: string): string {
	const { sep, parts, hasRoot } = splitDir(dir);
	const start = hasRoot ? 1 : 0;
	if (parts.length - start <= 1) return dir;
	const out = parts.slice();
	for (let i = start; i < parts.length - 1; i++) out[i] = abbreviateSegment(out[i]);
	return out.join(sep);
}

function dirBasename(dir: string): string {
	const { parts } = splitDir(dir);
	return parts[parts.length - 1] || dir;
}

function ellipsisDir(dir: string): string {
	const { sep, parts } = splitDir(dir);
	const last = parts[parts.length - 1];
	return parts.length > 1 && last ? `…${sep}${last}` : dir;
}

/** Strip provider/group namespace and trailing snapshot date from a model id. */
function trimModelId(model: string): string {
	const slash = model.lastIndexOf("/");
	const base = slash >= 0 && slash < model.length - 1 ? model.slice(slash + 1) : model;
	return base.replace(/-(?:20\d{2}-?\d{2}-?\d{2})$/, "");
}

/** Produce a compact, still-recognizable label for a model id. */
export function shortenModel(model: string): string {
	const trimmed = trimModelId(model);
	if (/^claude-.+/i.test(trimmed)) {
		return trimmed.slice("claude-".length).replace(/(^|-)(\d+)-(\d+)(?=$|-)/g, "$1$2.$3");
	}
	if (/^gemini-.+/i.test(trimmed)) {
		return trimmed.slice("gemini-".length);
	}
	if (/^gpt-\d+(?:\.\d+)?[a-z]?-[a-z]/i.test(trimmed)) {
		return trimmed.slice("gpt-".length);
	}
	return trimmed;
}

function truncateModel(model: string, budget: number, measure: TextMeasure): string {
	if (measure.widthOf(model) <= budget) return model;
	// Preserve a trailing version number (e.g. "sonnet-5.6" -> "sonn…5.6") when room allows.
	const match = /-(\d+(?:\.\d+)*)$/.exec(model);
	if (match && match.index > 0) {
		const head = model.slice(0, match.index);
		const ver = match[1];
		const verWidth = measure.widthOf(ver);
		if (budget >= verWidth + 2) {
			return measure.truncate(head, budget - verWidth, "…") + ver;
		}
	}
	return measure.truncate(model, budget, "…");
}

/** Split `avail` columns between two parts, preferring to keep a short first part or a compact second part intact. */
function splitTwo(firstWidth: number, secondWidth: number, avail: number): [number, number] {
	if (firstWidth + secondWidth <= avail) return [firstWidth, secondWidth];
	const half = Math.floor(avail / 2);
	if (firstWidth <= half) return [firstWidth, avail - firstWidth];
	const minFirst = Math.min(firstWidth, Math.min(8, half));
	if (secondWidth <= avail - minFirst) return [avail - secondWidth, secondWidth];
	return [half, avail - half];
}

/**
 * Format the footer's path line (`dir (branch) • model`), keeping the full text when it fits and progressively
 * shortening the directory and model name when the terminal is too narrow.
 */
export function formatPathLine(
	parts: PathLineParts,
	width: number,
	measure: TextMeasure = defaultMeasure,
): string {
	if (width <= 0) return "";
	const rawDir = parts.dir;
	const branch = parts.branch || "";
	const rawModel = parts.model || "";

	const join = (dir: string, br: string, mod: string) =>
		dir + (br ? ` (${br})` : "") + (mod ? ` • ${mod}` : "");

	const full = join(rawDir, branch, rawModel);
	if (measure.widthOf(full) <= width) return full;

	const trimmedModel = rawModel ? trimModelId(rawModel) : "";
	const shortModel = rawModel ? shortenModel(rawModel) : "";
	const fishDir = shortenDir(rawDir);
	const ellDir = ellipsisDir(rawDir);
	const baseDir = dirBasename(rawDir);

	const candidates: [string, string, string][] = [
		[rawDir, branch, trimmedModel],
		[fishDir, branch, trimmedModel],
		[fishDir, branch, shortModel],
		[ellDir, branch, shortModel],
		[baseDir, branch, shortModel],
	];
	for (const [d, b, m] of candidates) {
		const line = join(d, b, m);
		if (measure.widthOf(line) <= width) return line;
	}

	const dw = measure.widthOf(baseDir);
	const bw = measure.widthOf(branch);
	const mw = measure.widthOf(shortModel);

	if (branch && shortModel) {
		const avail = width - 6; // " ()" + " • "
		const minNeeded = Math.min(dw, MIN_PART) + Math.min(bw, MIN_PART) + Math.min(mw, MIN_PART);
		if (avail >= minNeeded) {
			let dBudget: number;
			let bBudget: number;
			let mBudget: number;
			if (dw + mw <= avail - Math.min(bw, MIN_PART)) {
				dBudget = dw;
				mBudget = mw;
				bBudget = avail - dw - mw;
			} else {
				bBudget = Math.min(bw, Math.max(MIN_PART, Math.floor(avail / 4)));
				[dBudget, mBudget] = splitTwo(dw, mw, avail - bBudget);
			}
			return join(
				measure.truncate(baseDir, dBudget, "…"),
				measure.truncate(branch, bBudget, "…"),
				truncateModel(shortModel, mBudget, measure),
			);
		}
	}

	if (shortModel) {
		const avail = width - 3; // " • "
		if (avail >= Math.min(dw, 2) + Math.min(mw, 2)) {
			const [dBudget, mBudget] = splitTwo(dw, mw, avail);
			return join(
				measure.truncate(baseDir, dBudget, "…"),
				"",
				truncateModel(shortModel, mBudget, measure),
			);
		}
		return measure.truncate(join(baseDir, "", shortModel), width, "…");
	}

	if (branch) {
		const avail = width - 3; // " ()"
		if (avail >= Math.min(dw, MIN_PART) + Math.min(bw, MIN_PART)) {
			const [bBudget, dBudget] = splitTwo(bw, dw, avail);
			return join(measure.truncate(baseDir, dBudget, "…"), measure.truncate(branch, bBudget, "…"), "");
		}
	}

	return measure.truncate(baseDir, width, "…");
}
