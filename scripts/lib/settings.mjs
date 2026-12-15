// Shared by the in-house tools (scripts/doctor.mjs, scripts/delegation.mjs): a path that starts at the home directory,
// a settings file, and the text that tool output must not show.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** "~" and "~/x" ("~\x" on Windows) start at the home directory, as in pi. */
export const expandHome = (path) =>
	path === "~" ? homedir() : path.startsWith("~/") || (process.platform === "win32" && path.startsWith("~\\")) ? join(homedir(), path.slice(2)) : path;

/**
 * A settings file: { missing: true }, { value } or { problem }.
 * The message of JSON.parse can have a part of the text, and the text can have the API key or the endpoint address.
 * So a message with a quote character is not shown.
 * @param {string} path
 * @param {(bytes: Uint8Array) => string} decodeText decodeText of extensions/model-harness/profile.ts
 * @returns {{ missing?: true, value?: unknown, problem?: string }}
 */
export function readSettings(path, decodeText) {
	if (!existsSync(path)) return { missing: true };
	try {
		return { value: JSON.parse(decodeText(readFileSync(path))) };
	} catch (error) {
		const message = String(error?.message ?? error);
		return { problem: message.includes('"') ? "not valid JSON" : `not valid JSON (${message})` };
	}
}

/**
 * The text that the output must not show: the API key, the header values, and the address of the endpoint. Longest first.
 * @param {{ apiKey?: unknown, headers?: unknown, baseUrl?: unknown }} config the value of config.json
 * @param {(value: string) => string} envRef envRef of extensions/model-harness/resolve.ts
 * @returns {string[]}
 */
export function secretsOf(config, envRef) {
	const texts = [];
	const add = (value) => {
		if (typeof value === "string" && value.length >= 4) texts.push(value);
	};
	if (typeof config.apiKey === "string") add(envRef(config.apiKey));
	if (typeof config.headers === "object" && config.headers !== null) for (const value of Object.values(config.headers)) if (typeof value === "string") add(envRef(value));
	const url = typeof config.baseUrl === "string" ? /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(config.baseUrl) : null;
	if (url) {
		add(url[0]); // scheme, user, host and port: always 4 characters or more
		add(url[1]); // user, host and port
		add(url[1].replace(/^.*@/, "").replace(/:\d+$/, "")); // the host
	}
	return [...new Set(texts)].sort((a, b) => b.length - a.length);
}

/**
 * The text with each secret replaced by "<hidden>". Give the secrets longest first, as secretsOf does.
 * @param {string} text
 * @param {string[]} secrets
 * @returns {string}
 */
export const hideSecrets = (text, secrets) => secrets.reduce((out, secret) => out.split(secret).join("<hidden>"), text);
