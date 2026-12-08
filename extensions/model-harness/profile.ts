/**
 * Functions of model-harness that do not need pi: model name matching, checks of config.json, aliases.json and
 * profile files, and the profile loader.
 * This file has no pi import. Node.js can load it directly (tests and scripts).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface Config {
	provider: string; // provider id in pi, for example "internal"
	baseUrl: string; // OpenAI-compatible base URL, usually ends in /v1
	apiKey?: string; // literal, or "$NAME" to read an environment variable
	api?: string; // default "openai-completions"
	headers?: Record<string, string>;
	compat?: Record<string, unknown>; // endpoint-wide pi compat flags, merged into each model
	dropRequestFields?: string[]; // request fields that the endpoint refuses; removed from every request to this provider
	// Per served id: pi model fields of this deployment (contextWindow, maxTokens, compat ...), and "dropRequestFields" for this id only.
	models?: Record<string, Record<string, unknown>>;
	log?: string; // log file; a relative path is relative to <agent dir>/model-harness
	discoveryTimeoutMs?: number; // default 3000
	hideSkillsInSubagents?: string[]; // default ["hexaharness"]
}

export interface Profile {
	id: string;
	match: string[]; // model name prefixes; the longest match wins
	kind?: "chat" | "embedding" | "reranker";
	notes?: unknown; // free text for people; not used
	model?: Record<string, unknown>; // pi model fields: reasoning, input, contextWindow, maxTokens, samplingParams, compat ...
	thinkingLevel?: ThinkingLevel;
	tools?: { enable?: string[]; disable?: string[] };
	prompt?: string; // text of the model_harness system prompt section, or the path of an .md file (see loadProfiles)
	subagentPrompt?: string; // added when this process is a subagent; text, or the path of an .md file
	request?: Record<string, unknown>; // fields merged into every provider payload
	budget?: { softTurns?: number; hardTurns?: number };
	// How many times one run asks again: a tool call that arrives as text, or a reply with no tool call and no text.
	repair?: { toolCallAsText?: number; emptyResponse?: number };
	env?: Record<string, string>; // exported to the tools of this process, for example HEXAHARNESS_PROFILE
}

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

export interface Findings {
	errors: string[]; // the file is not used
	warnings: string[]; // the file is used; the named part has no effect or is doubtful
}

export const THINKING_LEVELS: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const KINDS = ["chat", "embedding", "reranker"];
const PROFILE_FIELDS = ["id", "match", "kind", "notes", "model", "thinkingLevel", "tools", "prompt", "subagentPrompt", "request", "budget", "repair", "env"];
const CONFIG_FIELDS = ["provider", "baseUrl", "apiKey", "api", "headers", "compat", "dropRequestFields", "models", "log", "discoveryTimeoutMs", "hideSkillsInSubagents"];

/**
 * The text of a settings file. Windows editors and Windows PowerShell can write a byte order mark,
 * or UTF-16. JSON.parse refuses the mark, so it is removed here.
 */
export function decodeText(bytes: Uint8Array): string {
	const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString("utf16le");
	if (buffer[0] === 0xfe && buffer[1] === 0xff) return Buffer.from(buffer.subarray(2)).swap16().toString("utf16le");
	if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) return buffer.subarray(3).toString("utf8");
	return buffer.toString("utf8");
}

/** "moonshotai/Kimi K3.1-Pro" -> "kimi-k3.1-pro" */
export const normalizeModelName = (name: string): string =>
	name.toLowerCase().replace(/^.*\//, "").replace(/[\s_]+/g, "-");

/** The profile with the longest "match" prefix of the model name. */
export function matchProfile<P extends { match: string[] }>(profiles: P[], name: string | undefined): P | undefined {
	if (!name) return undefined;
	const normalized = normalizeModelName(name);
	let best: P | undefined;
	let bestLength = 0;
	for (const profile of profiles) {
		for (const entry of profile.match) {
			const prefix = normalizeModelName(entry);
			if (prefix && normalized.startsWith(prefix) && prefix.length > bestLength) {
				best = profile;
				bestLength = prefix.length;
			}
		}
	}
	return best;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");
const isTextMap = (value: unknown): boolean => isObject(value) && Object.values(value).every((v) => typeof v === "string");
const isCount = (value: unknown, minimum: number): boolean => Number.isInteger(value) && (value as number) >= minimum;

function unknownFields(value: Record<string, unknown>, known: string[], prefix: string, warnings: string[]) {
	for (const key of Object.keys(value)) {
		if (!known.includes(key)) warnings.push(`unknown field "${prefix}${key}" has no effect`);
	}
}

export function checkProfile(value: unknown): Findings {
	const errors: string[] = [];
	const warnings: string[] = [];
	if (!isObject(value)) return { errors: ["the file must have one JSON object"], warnings };
	const wrong = (field: string, need: string) => errors.push(`"${field}" must be ${need}`);

	if (typeof value.id !== "string" || value.id === "") wrong("id", "a text value");
	if (!isTextList(value.match)) wrong("match", "a list of text values");
	if (value.kind !== undefined && !KINDS.includes(value.kind as string)) wrong("kind", `one of: ${KINDS.join(", ")}`);
	if (value.thinkingLevel !== undefined && !THINKING_LEVELS.includes(value.thinkingLevel as ThinkingLevel)) wrong("thinkingLevel", `one of: ${THINKING_LEVELS.join(", ")}`);
	for (const field of ["prompt", "subagentPrompt"]) if (value[field] !== undefined && typeof value[field] !== "string") wrong(field, "a text value");
	for (const field of ["model", "request"]) if (value[field] !== undefined && !isObject(value[field])) wrong(field, "an object");
	if (value.env !== undefined && !isTextMap(value.env)) wrong("env", "an object with text values");

	if (value.tools !== undefined) {
		if (!isObject(value.tools)) wrong("tools", "an object");
		else {
			for (const field of ["enable", "disable"]) if (value.tools[field] !== undefined && !isTextList(value.tools[field])) wrong(`tools.${field}`, "a list of tool names");
			unknownFields(value.tools, ["enable", "disable"], "tools.", warnings);
		}
	}
	if (value.budget !== undefined) {
		if (!isObject(value.budget)) wrong("budget", "an object");
		else {
			const { softTurns, hardTurns } = value.budget;
			for (const field of ["softTurns", "hardTurns"]) if (value.budget[field] !== undefined && !isCount(value.budget[field], 1)) wrong(`budget.${field}`, "a whole number, 1 or more");
			if (isCount(softTurns, 1) && isCount(hardTurns, 1) && (hardTurns as number) <= (softTurns as number)) warnings.push('"budget.hardTurns" must be larger than "budget.softTurns", or the soft limit has no effect');
			unknownFields(value.budget, ["softTurns", "hardTurns"], "budget.", warnings);
		}
	}
	if (value.repair !== undefined) {
		if (!isObject(value.repair)) wrong("repair", "an object");
		else {
			for (const field of ["toolCallAsText", "emptyResponse"]) if (value.repair[field] !== undefined && !isCount(value.repair[field], 0)) wrong(`repair.${field}`, "a whole number, 0 or more");
			unknownFields(value.repair, ["toolCallAsText", "emptyResponse"], "repair.", warnings);
		}
	}
	unknownFields(value, PROFILE_FIELDS, "", warnings);
	return { errors, warnings };
}

// A value of one line that ends in ".md" is the path of a prompt file. The path can have spaces.
// A value with a line break is prompt text. So prompt text of one line must not end in ".md".
const PROMPT_FILE = /^[^\r\n]*\.md$/i;

/** The text of a prompt file: CRLF line ends become LF, and the text is trimmed. "" if the file cannot be read. */
function readPromptFile(path: string): string {
	try {
		return decodeText(readFileSync(path)).replace(/\r\n/g, "\n").trim();
	} catch {
		return "";
	}
}

/**
 * The profiles of the *.json files in the directories. A directory that is not there is skipped.
 * A later directory replaces a profile with the same id. A file with an error is not used; the cause goes to problems.
 * A "prompt" or "subagentPrompt" of one line that ends in ".md" names a file, and gets the text of that file.
 * A relative path is relative to the directory of the profile file.
 */
export function loadProfiles(dirs: string[], problems: string[]): Profile[] {
	const byId = new Map<string, Profile>();
	for (const dir of dirs) {
		if (!existsSync(dir)) continue;
		for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
			const path = join(dir, file);
			let raw: string;
			try {
				raw = decodeText(readFileSync(path));
			} catch (error) {
				problems.push(`${path}: the file cannot be read (${(error as Error).message}). The file is not used.`);
				continue;
			}
			let value: unknown;
			try {
				value = JSON.parse(raw);
			} catch (error) {
				problems.push(`${path}: not valid JSON (${(error as Error).message}). The file is not used.`);
				continue;
			}
			const found = checkProfile(value);
			for (const warning of found.warnings) problems.push(`${path}: ${warning}`);
			for (const error of found.errors) problems.push(`${path}: ${error}. The file is not used.`);
			if (found.errors.length > 0) continue;
			const profile = { ...(value as Profile) };
			let usable = true;
			for (const field of ["prompt", "subagentPrompt"] as const) {
				const named = profile[field];
				if (named === undefined || !PROMPT_FILE.test(named)) continue;
				const text = readPromptFile(isAbsolute(named) ? named : join(dirname(path), named));
				if (text) profile[field] = text;
				else {
					problems.push(`${path}: "${field}" ends in ".md", so it names a file, and the file "${named}" cannot be read or is empty. Prompt text must not end in ".md". The file is not used.`);
					usable = false;
				}
			}
			if (usable) byId.set(profile.id, profile);
		}
	}
	return [...byId.values()];
}

export function checkConfig(value: unknown): Findings {
	const errors: string[] = [];
	const warnings: string[] = [];
	if (!isObject(value)) return { errors: ["the file must have one JSON object"], warnings };
	const wrong = (field: string, need: string) => errors.push(`"${field}" must be ${need}`);

	if (typeof value.provider !== "string" || value.provider === "") wrong("provider", "a text value, for example \"internal\"");
	if (typeof value.baseUrl !== "string" || !/^https?:\/\//.test(value.baseUrl)) wrong("baseUrl", "a URL that starts with http:// or https://");
	for (const field of ["apiKey", "api", "log"]) if (value[field] !== undefined && typeof value[field] !== "string") wrong(field, "a text value");
	if (value.headers !== undefined && !isTextMap(value.headers)) wrong("headers", "an object with text values");
	if (value.compat !== undefined && !isObject(value.compat)) wrong("compat", "an object");
	if (value.discoveryTimeoutMs !== undefined && !(typeof value.discoveryTimeoutMs === "number" && value.discoveryTimeoutMs > 0)) wrong("discoveryTimeoutMs", "a number of milliseconds, more than 0");
	if (value.hideSkillsInSubagents !== undefined && !isTextList(value.hideSkillsInSubagents)) wrong("hideSkillsInSubagents", "a list of skill names");
	if (value.dropRequestFields !== undefined && !isTextList(value.dropRequestFields)) wrong("dropRequestFields", "a list of request field names");
	if (value.models !== undefined) {
		if (!isObject(value.models)) wrong("models", "an object: served model id -> pi model fields");
		else {
			for (const [id, fields] of Object.entries(value.models)) {
				if (!isObject(fields)) wrong(`models.${id}`, "an object of pi model fields");
				else if (fields.dropRequestFields !== undefined && !isTextList(fields.dropRequestFields)) wrong(`models.${id}.dropRequestFields`, "a list of request field names");
			}
		}
	}
	unknownFields(value, CONFIG_FIELDS, "", warnings);
	return { errors, warnings };
}

export function checkAliases(value: unknown): Findings {
	if (!isObject(value)) return { errors: ["the file must have one JSON object: served model id -> model name"], warnings: [] };
	const errors = Object.entries(value).filter(([, target]) => typeof target !== "string").map(([id]) => `"${id}" must have a text value (the model name)`);
	return { errors, warnings: [] };
}
