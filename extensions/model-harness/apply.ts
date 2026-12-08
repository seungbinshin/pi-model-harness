/**
 * Functions that apply a profile to this pi process: the process depth, the active tools and the environment variables.
 * This file has no pi import. Node.js can load it directly (tests and scripts).
 */
import type { Profile } from "./profile.ts";

export interface ProcessState {
	depth: number; // 0: a person started this pi process. 1 or more: a pi process started it (a subagent).
	exported: string[]; // names of the environment variables that the active profile set in this process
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
 * The active tools for a profile. baseTools: the active tools before the first profile. knownTools: every tool that pi has.
 * No name is in the list two times.
 */
export function computeTools(options: { baseTools: string[]; knownTools: string[]; profile: Profile; role: "main" | "subagent"; cliRestrictsTools: boolean }): string[] {
	const { profile, cliRestrictsTools } = options;
	const known = new Set(options.knownTools);
	const disable = new Set(profile.tools?.disable ?? []);
	if (options.role === "subagent") disable.add("subagent"); // one level of delegation only
	// Command-line tool flags win: with such a flag the profile does not add tools, and parallel_execute stays when the flags give it.
	// Without a flag, parallel_execute comes only from tools.enable: baseTools can have it from the profile of an earlier session in this process.
	const enable = cliRestrictsTools ? [] : (profile.tools?.enable ?? []).filter((t) => known.has(t));
	const kept = options.baseTools.filter((t) => !disable.has(t) && (cliRestrictsTools || t !== "parallel_execute"));
	return [...new Set([...kept, ...enable])];
}

/** Sets the environment variables of the profile, and removes the variables that the earlier profile set. */
export function exportEnv(profile: Profile, state: ProcessState, env: Record<string, string | undefined> = process.env): void {
	const values = profile.env ?? {};
	for (const name of state.exported) delete env[name];
	state.exported = Object.keys(values);
	for (const name of state.exported) env[name] = values[name];
}
