import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import {
	completeDirectories,
	completeMove,
	resolveTarget,
	rewriteSessionHeader,
	rollbackMove,
	stageMovedSession,
	type SessionHeader,
} from "./move.ts";

const HEADER: SessionHeader = {
	type: "session",
	version: 3,
	id: "01a29c3b-f38d-77d4-a183-704ee71a4e62",
	timestamp: "2026-12-22T05:31:44.398Z",
	cwd: "/old/dir",
};

test("resolveTarget handles home, previous dir, relative paths, quotes, and escapes", () => {
	assert.equal(resolveTarget("", "/old/dir", undefined, "/Users/alice"), "/Users/alice");
	assert.equal(resolveTarget("~", "/old/dir", undefined, "/Users/alice"), "/Users/alice");
	assert.equal(resolveTarget("~/proj/sub", "/old/dir", undefined, "/Users/alice"), "/Users/alice/proj/sub");
	assert.equal(resolveTarget("../other", "/old/dir", undefined, "/Users/alice"), "/old/other");
	assert.equal(resolveTarget("-", "/old/dir", "/prev/dir", "/Users/alice"), "/prev/dir");
	assert.throws(() => resolveTarget("-", "/old/dir", undefined, "/Users/alice"), /No previous directory/);
	assert.equal(resolveTarget('"/path/with spaces"', "/old/dir", undefined, "/Users/alice"), "/path/with spaces");
	assert.equal(resolveTarget("my\\ folder/sub", "/old/dir", undefined, "/Users/alice"), "/old/dir/my folder/sub");
});

test("rewriteSessionHeader updates cwd while preserving remaining JSONL lines verbatim", () => {
	const body = '{"type":"message","id":"a1","parentId":null,"message":{"role":"user","content":"hi\\nthere"}}\n';
	const input = `${JSON.stringify(HEADER)}\n${body}`;
	const output = rewriteSessionHeader(input, "/new/dir");
	const [first, ...rest] = output.split("\n");
	assert.deepEqual(JSON.parse(first), { ...HEADER, cwd: "/new/dir" });
	assert.equal(`${rest.join("\n")}`, body);
	assert.throws(() => rewriteSessionHeader('{"type":"message"}\n', "/new/dir"), /session header/);
});

test("stageMovedSession moves persisted file with mode and .acp.json sidecar, and cleans up on complete/rollback", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-cd-test-"));
	try {
		const oldDir = join(root, "old-sessions");
		const destDir = join(root, "new-sessions");
		await mkdir(oldDir, { recursive: true });
		const oldFile = join(oldDir, "2026-12-22T05-31-44_sess.jsonl");
		const line2 = '{"type":"model_change","id":"m1","parentId":null,"provider":"openai","modelId":"gpt-5"}\n';
		await writeFile(oldFile, `${JSON.stringify(HEADER)}\n${line2}`);
		await chmod(oldFile, 0o600);
		await writeFile(`${oldFile}.acp.json`, '{"blocks":[{"id":"b1"}]}');

		// Rollback path leaves original intact and removes staged files.
		const rolled = await stageMovedSession({
			oldFile,
			destDir,
			targetCwd: "/new/dir",
			fallbackHeader: HEADER,
			fallbackEntries: [],
		});
		assert.equal(rolled.destPath, join(destDir, basename(oldFile)));
		assert.equal((await stat(rolled.destPath)).mode & 0o777, 0o600);
		assert.equal(await readFile(`${rolled.destPath}.acp.json`, "utf8"), '{"blocks":[{"id":"b1"}]}');
		await rollbackMove(rolled);
		await assert.rejects(() => stat(rolled.destPath));
		await assert.rejects(() => stat(`${rolled.destPath}.acp.json`));
		assert.ok(await stat(oldFile));

		// Complete path removes original file and sidecar.
		const committed = await stageMovedSession({
			oldFile,
			destDir,
			targetCwd: "/new/dir",
			fallbackHeader: HEADER,
			fallbackEntries: [],
		});
		const lines = (await readFile(committed.destPath, "utf8")).trimEnd().split("\n");
		assert.equal(JSON.parse(lines[0]).cwd, "/new/dir");
		assert.equal(lines[1], line2.trimEnd());
		await completeMove(oldFile, committed);
		await assert.rejects(() => stat(oldFile));
		await assert.rejects(() => stat(`${oldFile}.acp.json`));
		assert.ok(await stat(committed.destPath));
		assert.ok(await stat(`${committed.destPath}.acp.json`));
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test("stageMovedSession avoids overwriting oldFile when destDir equals oldDir (custom --session-dir)", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-cd-custom-"));
	try {
		const oldFile = join(root, "2026-12-22T05-31-44_sess.jsonl");
		await writeFile(oldFile, `${JSON.stringify(HEADER)}\n`);

		const staged = await stageMovedSession({
			oldFile,
			destDir: root,
			targetCwd: "/new/dir",
			fallbackHeader: HEADER,
			fallbackEntries: [],
		});
		assert.notEqual(staged.destPath, oldFile);
		assert.equal(JSON.parse(await readFile(oldFile, "utf8")).cwd, "/old/dir");
		assert.equal(JSON.parse(await readFile(staged.destPath, "utf8")).cwd, "/new/dir");

		await completeMove(oldFile, staged);
		await assert.rejects(() => stat(oldFile));
		assert.ok(await stat(staged.destPath));
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test("stageMovedSession serializes unflushed in-memory sessions when oldFile does not exist yet", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-cd-unflushed-"));
	try {
		const oldFile = join(root, "old", "2026-12-22T05-31-44_fresh.jsonl");
		const destDir = join(root, "new");
		const entries = [{ type: "thinking_level_change", id: "t1", parentId: null, thinkingLevel: "high" }];

		const staged = await stageMovedSession({
			oldFile,
			destDir,
			targetCwd: "/new/dir",
			fallbackHeader: HEADER,
			fallbackEntries: entries,
		});
		assert.equal(staged.oldExisted, false);
		const lines = (await readFile(staged.destPath, "utf8")).trimEnd().split("\n");
		assert.equal(lines.length, 2);
		assert.equal(JSON.parse(lines[0]).cwd, "/new/dir");
		assert.deepEqual(JSON.parse(lines[1]), entries[0]);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test("completeDirectories completes subdirectories, symlinks, hidden dirs, and previous dir", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-cd-comp-"));
	try {
		await mkdir(join(root, "alpha"));
		await mkdir(join(root, "AlphaTwo"));
		await mkdir(join(root, ".hidden"));
		await writeFile(join(root, "a-file.txt"), "x");
		await symlink(join(root, "alpha"), join(root, "alias-dir"));

		const all = await completeDirectories("", root, "/prev/place", "/Users/alice");
		assert.deepEqual(
			all?.map((item) => item.value),
			["-", "alias-dir/", "alpha/", "AlphaTwo/"],
		);

		const hidden = await completeDirectories(".", root, undefined, "/Users/alice");
		assert.deepEqual(
			hidden?.map((item) => item.value),
			[".hidden/"],
		);

		const tilde = await completeDirectories("~", root, undefined, "/Users/alice");
		assert.deepEqual(
			tilde?.map((item) => item.value),
			["~/"],
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
