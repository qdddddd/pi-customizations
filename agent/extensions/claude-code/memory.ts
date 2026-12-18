import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { claudeDir, encodeProject } from "./transcript.ts";

const projects = ["kronos", "Kronos-live-dashboard", "AlphaForge-Kronos", "sworks/kronos-pp", "sworks/AlphaForge"];

/** Linked worktrees share the main checkout's Claude project. */
async function checkout(cwd: string): Promise<string | undefined> {
	const git = await promisify(execFile)("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir"], { cwd, timeout: 3000 }).catch(() => undefined);
	if (!git) return undefined;
	const [top, gitDir, common] = git.stdout.trim().split("\n");
	return realpath(gitDir !== common && basename(common) === ".git" ? dirname(common) : top);
}

export async function projectRoot(cwd: string): Promise<string> {
	return (await checkout(cwd)) ?? realpath(cwd);
}

/** Resolve again on skill use. An imported transcript cannot select a memory directory. */
export async function kronosMemory(cwd: string): Promise<string | undefined> {
	const root = await checkout(cwd);
	if (!root || !projects.some((project) => root === join(homedir(), "Projects/ty", project))) return undefined;
	const dir = resolve(claudeDir(), "projects", encodeProject(root), "memory");
	// A symlink to another project's memory would defeat project isolation.
	for (const path of [join(claudeDir(), "projects"), dirname(dir), dir, join(dir, "MEMORY.md")]) {
		const info = await lstat(path).catch((error) => {
			if (error.code !== "ENOENT") throw error;
		});
		if (info?.isSymbolicLink()) return undefined;
	}
	return dir;
}

export function registerMemory(pi: ExtensionAPI) {
	pi.on("resources_discover", async ({ cwd }) => {
		if (await kronosMemory(cwd)) return { skillPaths: [fileURLToPath(new URL("./kronos-memory/SKILL.md", import.meta.url))] };
	});
}
