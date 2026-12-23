import { CustomEditor, type ExtensionAPI, FooterComponent, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type EditorTheme, type TUI, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { formatPathLine, statsOnly } from "./footer.ts";

const MIN_BORDER = 12; // columns of border kept to the left of the name, for the "Working" status
const RIGHT_STATUS_KEYS = new Set(["anthropic-credit", "pi-usage.quota", "pi-usage.tps"]);
const HIDDEN_STATUS_KEYS = new Set(["antigravity"]);

// Pi replaces the editor with a fresh one on every reload and session switch, and the default editor never sees
// the prompts typed into this one. They are kept on globalThis, which outlives a reload, and replayed into each
// new editor so that the up arrow still recalls them.
const history: string[] = ((globalThis as Record<symbol, string[]>)[Symbol.for("model-border.history")] ??= []);

// The footer's own render is kept on the class, so that a reload never wraps a wrapper.
const PRISTINE = Symbol.for("model-border.footer");
const footer = FooterComponent.prototype as FooterComponent & { [PRISTINE]?: FooterComponent["render"] };
const pristine = (footer[PRISTINE] ??= footer.render);

/**
 * Swaps the session name and the model: the session name is shown at the right end of the prompt's top border,
 * where pi embeds the "Working" status at the left end, and the model id takes the session name's place after
 * the path on the footer's first line. The footer's stats line drops the model and cumulative token counts.
 * Unloading the extension restores the footer.
 */
export default function (pi: ExtensionAPI) {
	let model = "";
	let screen: TUI | undefined;

	class ModelBorderEditor extends CustomEditor {
		constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager) {
			super(tui, theme, keybindings, { embedWorkingStatus: true });
			for (const text of history) super.addToHistory(text);
			screen = tui;
		}

		addToHistory(text: string) {
			super.addToHistory(text);
			history.push(text);
			if (history.length > 100) history.shift();
		}

		protected renderTopBorder(width: number, hiddenLineCount: number): string {
			const name = pi.getSessionName();
			const room = width - MIN_BORDER - 4; // the name sits in " name ──"
			if (!name || room < 1) return super.renderTopBorder(width, hiddenLineCount);
			const tail = ` ${truncateToWidth(name, room, "…")} ──`;
			return super.renderTopBorder(width - visibleWidth(tail), hiddenLineCount) + this.borderColor(tail);
		}
	}

	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;
		model = ctx.model?.id ?? "";
		ctx.ui.setEditorComponent((tui, theme, keybindings) => new ModelBorderEditor(tui, theme, keybindings));
		footer.render = function (width) {
			const lines = pristine.call(this, width);
			// Pi ends the path line with " • <session name>"; render it untruncated, swap in the model, and shorten
			// the directory and model name progressively when the terminal is too narrow.
			const { session, footerData } = this as unknown as {
				session: { sessionManager: { getSessionName(): string | undefined } };
				footerData: ConstructorParameters<typeof FooterComponent>[1];
			};
			const name = session.sessionManager.getSessionName();
			const branch = footerData.getGitBranch();
			const theme = ctx.ui.theme;
			const full = pristine.call(this, 10_000)[0];
			const [open, close] = theme.fg("dim", "\0").split("\0");
			if (full.startsWith(open) && full.endsWith(close)) {
				let dir = full.slice(open.length, full.length - close.length);
				if (name && dir.endsWith(` • ${name}`)) dir = dir.slice(0, -` • ${name}`.length);
				let activeBranch: string | undefined;
				if (branch && dir.endsWith(` (${branch})`)) {
					dir = dir.slice(0, -` (${branch})`.length);
					activeBranch = branch;
				}
				const header = formatPathLine(
					{ dir, branch: activeBranch, model },
					width,
					{ widthOf: visibleWidth, truncate: truncateToWidth },
				);
				lines[0] = truncateToWidth(theme.fg("dim", header), width, theme.fg("dim", "…"));
			}
			if (lines.length > 1) {
				// Give Pi room to render all the stats before removing the counts on narrow terminals.
				const statsLine = width < 80 ? pristine.call(this, 80)[1] : lines[1];
				const stats = statsOnly(statsLine);
				const statuses = footerData.getExtensionStatuses();
				const sanitize = (text: string) => text.replace(/[\r\n\t]/g, " ").replace(/ +/g, " ").trim();
				const sorted = [...statuses].sort(([a], [b]) => a.localeCompare(b));
				const rightParts = sorted
					.filter(([key]) => RIGHT_STATUS_KEYS.has(key))
					.map(([, text]) => sanitize(text))
					.filter(Boolean);
				const hidden = sorted.some(([key]) => HIDDEN_STATUS_KEYS.has(key));
				const remaining = sorted
					.filter(([key]) => !RIGHT_STATUS_KEYS.has(key) && !HIDDEN_STATUS_KEYS.has(key))
					.map(([, text]) => sanitize(text))
					.filter(Boolean);
				lines[1] = truncateToWidth(stats, width, "...");
				if (rightParts.length) {
					const right = truncateToWidth(rightParts.join(" "), width, "...");
					const room = width - visibleWidth(right);
					const left = room > 1 ? truncateToWidth(stats, room - 1, "...") : "";
					lines[1] = left + " ".repeat(room - visibleWidth(left)) + right;
				}
				if (rightParts.length || hidden) {
					if (remaining.length) {
						lines[2] = truncateToWidth(remaining.join(" "), width, ctx.ui.theme.fg("dim", "..."));
					} else if (lines.length > 2) {
						lines.splice(2, 1);
					}
				}
			}
			return lines;
		};
	});

	pi.on("session_shutdown", () => {
		footer.render = pristine;
	});

	pi.on("session_info_changed", () => {
		screen?.requestRender();
	});

	pi.on("model_select", (event) => {
		model = event.model.id;
		screen?.requestRender();
	});
}
