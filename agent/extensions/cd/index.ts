import { realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { SessionManager, type ExtensionAPI, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { completeDirectories, completeMove, resolveTarget, rollbackMove, shortenHome, stageMovedSession, type SessionHeader } from "./move.ts";

// Kept on globalThis so `/cd -` survives the extension reload triggered by ctx.switchSession.
const PREV_CWD = Symbol.for("pi-cd.prevCwd");
const state = globalThis as Record<symbol, string | undefined>;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const say = (ctx: ExtensionCommandContext, message: string, level: "info" | "warning" | "error" = "info") =>
	ctx.hasUI ? ctx.ui.notify(message, level) : console.error(message);

/** Resolve where Pi stores sessions for `targetCwd`: default per-cwd directory or active custom sessionDir. */
function targetSessionDir(ctx: ExtensionCommandContext, targetCwd: string): string {
	const currentSessionDir = ctx.sessionManager.getSessionDir();
	const currentDefaultDir = SessionManager.create(ctx.cwd).getSessionDir();
	return resolve(currentSessionDir) === resolve(currentDefaultDir)
		? SessionManager.create(targetCwd).getSessionDir()
		: currentSessionDir;
}

export default function (pi: ExtensionAPI) {
	let currentCwd = process.cwd();
	let live = true;

	pi.on("session_start", (_event, ctx) => {
		currentCwd = ctx.cwd;
		live = true;
	});

	pi.on("session_shutdown", () => {
		live = false;
	});

	pi.registerCommand("cd", {
		description: "Move the current session to a new working directory: /cd [dir|-]",
		getArgumentCompletions: (prefix) => completeDirectories(prefix, currentCwd, state[PREV_CWD]),
		handler: async (args, ctx) => {
			if (!ctx.isIdle()) {
				say(ctx, "Wait for the current response to finish first.", "warning");
				return;
			}
			const oldFile = ctx.sessionManager.getSessionFile();
			if (!oldFile) {
				say(ctx, "Cannot move an unsaved session (--no-session).", "error");
				return;
			}

			let target: string;
			try {
				target = resolveTarget(args, ctx.cwd, state[PREV_CWD]);
			} catch (error) {
				say(ctx, errorText(error), "warning");
				return;
			}

			try {
				const info = await stat(target);
				if (!info.isDirectory()) {
					say(ctx, `Not a directory: ${target}`, "error");
					return;
				}
				target = await realpath(target);
			} catch (error) {
				const code = (error as NodeJS.ErrnoException).code;
				say(ctx, code === "ENOENT" ? `Directory not found: ${target}` : errorText(error), "error");
				return;
			}

			const oldCwd = await realpath(ctx.cwd).catch(() => resolve(ctx.cwd));
			if (target === oldCwd) {
				say(ctx, `Already in ${shortenHome(target)}.`, "info");
				return;
			}

			const header = ctx.sessionManager.getHeader();
			const fallbackHeader: SessionHeader = header ?? {
				type: "session",
				version: 3,
				id: ctx.sessionManager.getSessionId(),
				timestamp: new Date().toISOString(),
				cwd: target,
			};

			let staged;
			try {
				staged = await stageMovedSession({
					oldFile,
					destDir: targetSessionDir(ctx, target),
					targetCwd: target,
					fallbackHeader,
					fallbackEntries: ctx.sessionManager.getEntries(),
				});
			} catch (error) {
				say(ctx, `Failed to prepare moved session: ${errorText(error)}`, "error");
				return;
			}

			const note = `Moved session to ${shortenHome(target)}`;
			try {
				const result = await ctx.switchSession(staged.destPath, {
					withSession: async (next) => say(next, note, "info"),
				});
				if (result.cancelled) {
					await rollbackMove(staged);
					if (live) say(ctx, "Directory change cancelled.", "warning");
					return;
				}
			} catch (error) {
				await rollbackMove(staged);
				if (live) say(ctx, `Failed to switch directory: ${errorText(error)}`, "error");
				return;
			}

			state[PREV_CWD] = oldCwd;
			await completeMove(oldFile, staged).catch(() => {});
		},
	});
}
