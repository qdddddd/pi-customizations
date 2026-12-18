import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { kronosMemory, registerMemory } from "./memory.ts";
import { encodeProject } from "./transcript.ts";

test("only a Kronos checkout and its linked worktrees discover the skill, without a prompt hook", async (t) => {
	const home = await realpath(await mkdtemp(join(tmpdir(), "pi-memory-")));
	t.after(() => rm(home, { recursive: true, force: true }));
	const config = join(home, ".claude");
	for (const [key, value] of Object.entries({ HOME: home, CLAUDE_CONFIG_DIR: config })) {
		const original = process.env[key];
		t.after(() => {
			if (original === undefined) delete process.env[key];
			else process.env[key] = original;
		});
		process.env[key] = value;
	}
	const root = join(home, "Projects/ty/kronos");
	const other = join(home, "elsewhere/kronos");
	const linked = join(home, "linked");
	for (const cwd of [root, other]) execFileSync("git", ["init", "-q", cwd]);
	const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args]);
	git("-c", "user.name=test", "-c", "user.email=test@example.org", "-c", "commit.gpgsign=false", "commit", "-qm", "init", "--allow-empty");
	git("worktree", "add", "-q", "--detach", linked);
	const hooks = new Map();
	registerMemory({ on: (event, handler) => hooks.set(event, handler) } as Parameters<typeof registerMemory>[0]);
	assert.deepEqual([...hooks.keys()], ["resources_discover"]);
	const discover = hooks.get("resources_discover");
	assert.equal(await discover({ cwd: other }), undefined);
	assert.equal(await discover({ cwd: home }), undefined);
	const dir = join(config, "projects", encodeProject(root), "memory");
	assert.equal(await kronosMemory(linked), dir);
	assert.match((await discover({ cwd: root })).skillPaths[0], /kronos-memory\/SKILL.md$/);
	await mkdir(dir, { recursive: true });
	await symlink(join(home, "other-index"), join(dir, "MEMORY.md"));
	assert.equal(await discover({ cwd: linked }), undefined);
});
