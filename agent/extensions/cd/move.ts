import { constants } from "node:fs";
import { copyFile, mkdir, open, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, parse, resolve } from "node:path";

export interface SessionHeader {
	type: "session";
	version: number;
	id: string;
	timestamp: string;
	cwd: string;
	parentSession?: string;
}

export interface StagedSession {
	destPath: string;
	oldExisted: boolean;
	oldSidecar?: string;
	destSidecar?: string;
}

export interface CompletionItem {
	value: string;
	label: string;
	description?: string;
}

const MAX_COMPLETIONS = 50;
const SIDECAR_SUFFIX = ".acp.json";

export function shortenHome(path: string, home = homedir()): string {
	if (!home || !isAbsolute(path)) return path;
	if (path === home) return "~";
	return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * Resolve a `/cd` argument against `cwd`.
 * Empty input targets `home`, `-` targets `prevCwd`, matching outer quotes are stripped,
 * unquoted backslash-escaped characters (e.g. `\ ` from terminal drag-and-drop) are unescaped,
 * and a leading `~` expands to `home`.
 */
export function resolveTarget(args: string, cwd: string, prevCwd?: string, home = homedir()): string {
	let raw = args.trim();
	if (!raw) return resolve(home);
	if (raw === "-") {
		if (!prevCwd) throw new Error("No previous directory.");
		return resolve(prevCwd);
	}
	if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
		if (raw.length >= 2) raw = raw.slice(1, -1);
	} else {
		raw = raw.replace(/\\(.)/g, "$1");
	}
	if (raw === "~") return resolve(home);
	if (raw.startsWith("~/")) return resolve(home, raw.slice(2));
	return resolve(cwd, raw);
}

/** Rewrite line 1's session header `cwd` while leaving all subsequent JSONL lines untouched. */
export function rewriteSessionHeader(content: string, targetCwd: string): string {
	const newline = content.indexOf("\n");
	const firstLine = (newline === -1 ? content : content.slice(0, newline)).trim();
	if (!firstLine) throw new Error("Session file is empty.");
	let header: Record<string, unknown>;
	try {
		header = JSON.parse(firstLine) as Record<string, unknown>;
	} catch {
		throw new Error("Session file header is not valid JSON.");
	}
	if (header?.type !== "session") {
		throw new Error("Session file does not start with a session header.");
	}
	const updated = JSON.stringify({ ...header, cwd: targetCwd });
	return newline === -1 ? `${updated}\n` : `${updated}${content.slice(newline)}`;
}

/** Serialize an unflushed in-memory session with `targetCwd` in its header. */
export function serializeSession(header: SessionHeader, entries: readonly unknown[], targetCwd: string): string {
	const lines = [JSON.stringify({ ...header, cwd: targetCwd }), ...entries.map((entry) => JSON.stringify(entry))];
	return `${lines.join("\n")}\n`;
}

/** Write `content` atomically to a non-colliding file in `destDir`, preferring `preferredName`. */
async function writeExclusive(destDir: string, preferredName: string, content: string, mode?: number): Promise<string> {
	await mkdir(destDir, { recursive: true });
	const { name, ext } = parse(preferredName);
	for (let attempt = 0; attempt < 100; attempt++) {
		const filename = attempt === 0 ? preferredName : `${name}-${attempt}${ext}`;
		const candidate = join(destDir, filename);
		let handle;
		try {
			handle = await open(candidate, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, mode ?? 0o644);
			await handle.writeFile(content, "utf8");
			return candidate;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
			throw error;
		} finally {
			await handle?.close();
		}
	}
	throw new Error(`Could not allocate a session filename in ${destDir}.`);
}

/**
 * Stage a copy of the current session at `destDir` with `header.cwd` set to `targetCwd`.
 * Leaves the original session untouched so cancellation or switch failure can roll back cleanly.
 */
export async function stageMovedSession(options: {
	oldFile: string;
	destDir: string;
	targetCwd: string;
	fallbackHeader: SessionHeader;
	fallbackEntries: readonly unknown[];
}): Promise<StagedSession> {
	const { oldFile, destDir, targetCwd, fallbackHeader, fallbackEntries } = options;
	let oldExisted = false;
	let mode: number | undefined;
	let content: string;

	try {
		const info = await stat(oldFile);
		oldExisted = true;
		mode = info.mode & 0o777;
		const existing = await readFile(oldFile, "utf8");
		content = existing.trim() ? rewriteSessionHeader(existing, targetCwd) : serializeSession(fallbackHeader, fallbackEntries, targetCwd);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		content = serializeSession(fallbackHeader, fallbackEntries, targetCwd);
	}

	const destPath = await writeExclusive(destDir, basename(oldFile), content, mode);
	const oldSidecar = `${oldFile}${SIDECAR_SUFFIX}`;
	const destSidecar = `${destPath}${SIDECAR_SUFFIX}`;
	let copiedSidecar = false;
	if (oldSidecar !== destSidecar) {
		try {
			await copyFile(oldSidecar, destSidecar);
			copiedSidecar = true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
				await rm(destPath, { force: true });
				throw error;
			}
		}
	}

	return {
		destPath,
		oldExisted,
		oldSidecar: copiedSidecar ? oldSidecar : undefined,
		destSidecar: copiedSidecar ? destSidecar : undefined,
	};
}

export async function completeMove(oldFile: string, staged: StagedSession): Promise<void> {
	if (staged.oldExisted && oldFile !== staged.destPath) {
		await rm(oldFile, { force: true });
	}
	if (staged.oldSidecar && staged.oldSidecar !== staged.destSidecar) {
		await rm(staged.oldSidecar, { force: true });
	}
}

export async function rollbackMove(staged: StagedSession): Promise<void> {
	await rm(staged.destPath, { force: true });
	if (staged.destSidecar) {
		await rm(staged.destSidecar, { force: true });
	}
}

/** Suggest subdirectories matching `prefix`, resolved against `cwd`. */
export async function completeDirectories(prefix: string, cwd: string, prevCwd?: string, home = homedir()): Promise<CompletionItem[] | null> {
	const trimmed = prefix.trimStart();
	const items: CompletionItem[] = [];

	if (prevCwd && (trimmed === "" || trimmed === "-")) {
		items.push({ value: "-", label: "-", description: shortenHome(prevCwd, home) });
	}

	if (trimmed === "~") {
		items.push({ value: "~/", label: "~/", description: home });
		return items;
	}

	const quoted = trimmed.startsWith('"') || trimmed.startsWith("'");
	const quoteChar = quoted ? trimmed[0] : "";
	const raw = quoted ? trimmed.slice(1) : trimmed;

	const lastSlash = raw.lastIndexOf("/");
	const displayDir = lastSlash === -1 ? "" : raw.slice(0, lastSlash + 1);
	const partial = lastSlash === -1 ? raw : raw.slice(lastSlash + 1);

	let fsDir: string;
	if (displayDir === "") {
		fsDir = cwd;
	} else if (displayDir.startsWith("~/")) {
		fsDir = resolve(home, displayDir.slice(2));
	} else {
		fsDir = resolve(cwd, displayDir);
	}

	const entries = await readdir(fsDir, { withFileTypes: true }).catch(() => []);
	const showHidden = partial.startsWith(".");
	const lowerPartial = partial.toLowerCase();
	const matches: string[] = [];

	for (const entry of entries) {
		if (!showHidden && entry.name.startsWith(".")) continue;
		if (!entry.name.toLowerCase().startsWith(lowerPartial)) continue;
		let isDir = entry.isDirectory();
		if (!isDir && entry.isSymbolicLink()) {
			isDir = await stat(join(fsDir, entry.name))
				.then((info) => info.isDirectory())
				.catch(() => false);
		}
		if (isDir) matches.push(entry.name);
	}

	matches.sort((a, b) => {
		const aExact = a.startsWith(partial) ? 0 : 1;
		const bExact = b.startsWith(partial) ? 0 : 1;
		return aExact - bExact || a.localeCompare(b);
	});

	for (const name of matches.slice(0, MAX_COMPLETIONS - items.length)) {
		const pathValue = `${displayDir}${name}/`;
		const value = quoted ? `${quoteChar}${pathValue}${quoteChar}` : pathValue;
		items.push({ value, label: `${name}/` });
	}

	return items.length > 0 ? items : null;
}
