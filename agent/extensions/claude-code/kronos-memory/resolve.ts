import { kronosMemory } from "../memory.ts";

const dir = await kronosMemory(process.cwd());
if (!dir) {
	console.error("Claude memory sharing is off for this project.");
	process.exitCode = 1;
} else {
	console.log(dir);
}
