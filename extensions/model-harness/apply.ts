/**
 * Functions that apply a profile to this pi process: the process depth, the active tools and the environment variables.
 * The tool records let the extension undo its changes of the tools after /reload, --continue, /resume, a fork and tree navigation.
 * This file has no pi import. Node.js can load it directly (tests and scripts).
 */
import type { Profile } from "./profile.ts";

/** What the extension did to the tools: the base tools, and the list that it set. */
export interface ToolRecord {
	base: string[];
	applied: string[];
}

/** The customType of the session entry that holds a ToolRecord. */
export const TOOL_RECORD_TYPE = "model-harness-tools";

export interface ProcessState {
	depth: number; // 0: a person started this pi process. 1 or more: a pi process started it (a subagent).
	exported: string[]; // names of the environment variables that the active profile set in this process
	lastTools?: ToolRecord; // what the extension set last in this process
}

const STATE_KEY = Symbol.for("pi-model-harness.process-state");

/**
 * The state that must stay when pi loads the extension again in the same process (/new, /resume, /fork, /reload).
 * The first call reads the depth that the parent process left in the environment, then writes depth + 1 for the
 * child processes of this process. Later calls give the same object.
 */
export function processState(env: Record<string, string | undefined> = process.env, store: object = globalThis): ProcessState {
	const holder = store as Record<symbol, ProcessState | undefined>;
	let state = holder[STATE_KEY];
	if (!state) {
		const depth = Number(env.MODEL_HARNESS_DEPTH ?? "0") || 0;
		env.MODEL_HARNESS_DEPTH = String(depth + 1);
		state = { depth, exported: [] };
		holder[STATE_KEY] = state;
	}
	return state;
}

/** The pi command-line flags that limit the tools. */
export const TOOL_FLAGS: string[] = ["--tools", "-t", "--no-tools", "-nt", "--exclude-tools", "-xt", "--no-builtin-tools", "-nbt"];

/**
 * The active tools for a profile. baseTools: the tools that pi and the person selected, without the changes of a profile.
 * knownTools: every tool that pi has. No name is in the list two times.
 */
export function computeTools(options: { baseTools: string[]; knownTools: string[]; profile: Profile; role: "main" | "subagent"; cliRestrictsTools: boolean }): string[] {
	const { profile, cliRestrictsTools } = options;
	const known = new Set(options.knownTools);
	const disable = new Set(profile.tools?.disable ?? []);
	if (options.role === "subagent") disable.add("subagent"); // one level of delegation only
	// Command-line tool flags win: with such a flag the profile does not add tools.
	const enable = cliRestrictsTools ? [] : (profile.tools?.enable ?? []).filter((t) => known.has(t));
	const kept = options.baseTools.filter((t) => !disable.has(t));
	return [...new Set([...kept, ...enable])];
}

/** true when the two lists have the same names. The order does not matter. */
export function sameTools(a: string[], b: string[]): boolean {
	const left = new Set(a);
	const right = new Set(b);
	return left.size === right.size && [...left].every((t) => right.has(t));
}

const isNameList = (value: unknown): value is string[] => Array.isArray(value) && value.every((t) => typeof t === "string");

/** The records in session entries, newest first. An entry with another customType, or with data of the wrong form, is skipped. */
export function recordsOf(entries: ReadonlyArray<{ type: string; customType?: string; data?: unknown }>): ToolRecord[] {
	const records: ToolRecord[] = [];
	for (const entry of entries) {
		if (entry.type !== "custom" || entry.customType !== TOOL_RECORD_TYPE) continue;
		const data = entry.data as Partial<ToolRecord> | undefined;
		if (isNameList(data?.base) && isNameList(data.applied)) records.unshift({ base: data.base, applied: data.applied });
	}
	return records;
}

/**
 * The tools before the extension changed them. record: what the extension set last (undefined: nothing).
 * The changes of the record are undone: a tool that the record added (in applied, not in base) is removed,
 * and a tool that the record removed (in base, not in applied) is put back. Every other difference stays:
 * a tool that pi or a person added stays, and a tool of the base that a person removed stays removed.
 * Result: the tools of record.base that the record removed or that are active, in the order of record.base;
 * then the active tools that are not in record.base and that the record did not add, in their order.
 */
export function restoreBase(active: string[], record: ToolRecord | undefined): string[] {
	if (!record) return [...active];
	const base = new Set(record.base);
	const applied = new Set(record.applied);
	const on = new Set(active);
	const kept = record.base.filter((t) => on.has(t) || !applied.has(t)); // active, or removed by the record: put back
	const others = active.filter((t) => !base.has(t) && !applied.has(t)); // a tool that the record added is not in this list
	return [...new Set([...kept, ...others])];
}

/** Sets the environment variables of the profile, and removes the variables that the earlier profile set. */
export function exportEnv(profile: Profile, state: ProcessState, env: Record<string, string | undefined> = process.env): void {
	const values = profile.env ?? {};
	for (const name of state.exported) delete env[name];
	state.exported = Object.keys(values);
	for (const name of state.exported) env[name] = values[name];
}
