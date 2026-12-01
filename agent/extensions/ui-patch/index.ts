import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// The extension directory is a symlink into the pi-customizations repo, which holds the patch script.
const script = join(dirname(realpathSync(fileURLToPath(import.meta.url))), "../../../patch-pi-ui.py");

/** The npm package of the running Pi, found above its CLI entry point; undefined lets the script use `pi` on PATH. */
function runningPackage(): string | undefined {
	if (!process.argv[1]) return undefined;
	for (let dir = dirname(realpathSync(process.argv[1])); dir !== dirname(dir); dir = dirname(dir)) {
		if (existsSync(join(dir, "dist/bundle/chunks")) && existsSync(join(dir, "package.json"))) return dir;
	}
	return undefined;
}

/**
 * Reapplies the UI patch when Pi starts on a build that lacks it, which is the first launch after an update.
 * Pi has already loaded its bundles by then, so the patch shows from the next start; the user is told to restart.
 */
export default function (pi: ExtensionAPI) {
	pi.on("session_start", (event, ctx) => {
		if (event.reason !== "startup") return;
		// ctx turns stale, and its getters throw, once the session is replaced or reloaded, which can happen
		// before the script returns. The UI handle taken now stays valid.
		const ui = ctx.hasUI ? ctx.ui : undefined;
		const pkg = runningPackage();
		const args = [script, "--auto", ...(pkg ? ["--package-dir", pkg] : [])];
		execFile("python3", args, { timeout: 60_000 }, (error, stdout, stderr) => {
			try {
				if (error) {
					// The script's error starts with a one-line summary after "error: "; the detail follows on later lines.
					const summary = stderr.split("\n").find((line) => line.includes("error: "))?.split("error: ")[1];
					const reason = error.killed ? "timed out" : (summary ?? error.message.trim().split("\n").at(-1));
					ui?.notify(`UI patch failed: ${reason} Run patch-pi-ui.py for details.`, "error");
				} else if (stdout.includes("Restart")) {
					ui?.notify("UI patch applied to the updated Pi. Restart Pi to load it.", "info");
				}
			} catch {
				// A notice that cannot be shown must not take Pi down.
			}
		});
	});
}
