import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerInstructions } from "./context.ts";
import { registerImport } from "./import.ts";
import { registerMemory } from "./memory.ts";

/** Share Claude instructions, session imports and the project-scoped Kronos memory skill. */
export default function (pi: ExtensionAPI) {
	registerMemory(pi);
	registerInstructions(pi);
	registerImport(pi);
}
