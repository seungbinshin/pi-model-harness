#!/usr/bin/env node
// Environment check for pi-model-harness: one line for each thing that the in-house setup needs.
// Each line has the result (ok, FAIL or skip), the name and one detail. The exit status is 1 when a required line fails.
// The script changes no file. It sends one request to the endpoint: the model list. It does not print the API key
// or the endpoint address.
//
// Usage: node scripts/doctor.mjs [options]        (or: npm run doctor -- [options])
//   --agent-dir <dir>  pi agent directory (default: PI_CODING_AGENT_DIR, else ~/.pi/agent)
//   --shell <path>     the bash program (default: bash; on Windows: Git Bash)
//   --no-endpoint      do not send the model list request
//
// Lines (required: yes or no):
//   Node.js       yes  22.19.0 or later
//   pi            yes  the pi package is found, and "pi --version" runs
//   bash          yes  a bash is found, and "bash --version" runs
//   config.json   yes  the file is there and has no error
//   aliases.json  no   the file has no error
//   profiles      yes  every profile file is used (a warning does not fail the line)
//   endpoint      yes  the model list request succeeds (not sent with --no-endpoint)
//   Python        no   python3 or python is 3.12 or later. Only HexaHarness needs Python.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { findBash } from "../eval/lib/shell.mjs";
import { findPiPackage, piInvocation } from "./lib/pi-command.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** true when the parts are equal to the minimum, or the first part that differs is larger. */
const atLeast = (have, minimum) => {
	for (let i = 0; i < minimum.length; i++) if (have[i] !== minimum[i]) return have[i] > minimum[i];
	return true;
};

/**
 * true when the version is 22.19.0 or later.
 * @param {string} version for example process.versions.node
 * @returns {boolean}
 */
export function nodeVersionOk(version) {
	const found = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version);
	return found !== null && atLeast(found.slice(1).map(Number), [22, 19, 0]);
}

/**
 * true when "Python 3.12" or later is in the text that "python --version" prints.
 * @param {string} text
 * @returns {boolean}
 */
export function pythonVersionOk(text) {
	const found = /Python (\d+)\.(\d+)/.exec(text);
	return found !== null && atLeast(found.slice(1).map(Number), [3, 12]);
}

const usage = () => readFileSync(fileURLToPath(import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n");

/** The options of the command line. Throws an Error for an unknown option or a missing value. */
function parseOptions(args) {
	const options = { agentDir: undefined, shell: undefined, endpoint: true, help: false };
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--agent-dir" || arg === "--shell") {
			const value = args[++i];
			if (!value) throw new Error(`${arg} needs a value.`);
			options[arg === "--agent-dir" ? "agentDir" : "shell"] = value;
		} else if (arg === "--no-endpoint") options.endpoint = false;
		else if (arg === "--help" || arg === "-h") options.help = true;
		else throw new Error(`Unknown option: ${arg}`);
	}
	return options;
}

/** "~" and "~/x" ("~\x" on Windows) start at the home directory, as in pi. */
const expandHome = (path) =>
	path === "~" ? homedir() : path.startsWith("~/") || (process.platform === "win32" && path.startsWith("~\\")) ? join(homedir(), path.slice(2)) : path;

/**
 * A settings file: { missing: true }, { value } or { problem }.
 * The message of JSON.parse can have a part of the text, and the text can have the API key or the endpoint address.
 * So a message with a quote character is not shown.
 */
function readSettings(path, decodeText) {
	if (!existsSync(path)) return { missing: true };
	try {
		return { value: JSON.parse(decodeText(readFileSync(path))) };
	} catch (error) {
		const message = String(error?.message ?? error);
		return { problem: message.includes('"') ? "not valid JSON" : `not valid JSON (${message})` };
	}
}

/** The text that the output must not show: the API key, the header values, and the address of the endpoint. Longest first. */
function secretsOf(config, envRef) {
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

const firstLine = (text) => String(text ?? "").trim().split(/\r?\n/)[0];
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** @returns {[string, string]} status and detail */
function checkPi() {
	let invocation;
	try {
		invocation = piInvocation({ piPackage: findPiPackage() });
	} catch (error) {
		return ["FAIL", error.message];
	}
	// PI_OFFLINE=1: pi sends no request to pi.dev.
	const run = spawnSync(invocation.command, [...invocation.prefix, "--version"], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PI_OFFLINE: "1" } });
	const version = firstLine(run.stdout);
	if (run.error || run.status !== 0 || !version) {
		const cause = run.error?.message ?? (firstLine(run.stderr) || `exit ${run.status}`);
		return ["FAIL", `pi did not start (${invocation.how}): ${cause}. Install pi, or set PI_PACKAGE_DIR to the folder of the pi package.`];
	}
	return ["ok", `${version} (${invocation.how})`];
}

/** @returns {[string, string]} status and detail */
function checkBash(explicit) {
	let bash;
	try {
		bash = findBash({ explicit });
	} catch (error) {
		return ["FAIL", error.message];
	}
	const run = spawnSync(bash, ["--version"], { encoding: "utf8", timeout: 10000, windowsHide: true });
	if (run.error || run.status !== 0) return ["FAIL", `${bash} did not run (${run.error?.message ?? `exit ${run.status}`}). Give the path of a bash program with --shell.`];
	return ["ok", `${bash}: ${firstLine(run.stdout)}`];
}

/** @returns {[string, string]} status and detail */
function checkPython() {
	const old = [];
	for (const program of ["python3", "python"]) {
		const run = spawnSync(program, ["--version"], { encoding: "utf8", timeout: 10000, windowsHide: true });
		// Python 2 prints its version to stderr. A program that is not there, or that prints no version, is skipped.
		const version = /Python \d+\.\d+(\.\d+)?/.exec(`${run.stdout ?? ""}${run.stderr ?? ""}`)?.[0];
		if (!version) continue;
		if (pythonVersionOk(version)) return ["ok", `${version} (${program}). Only HexaHarness needs Python.`];
		old.push(`${version} (${program})`);
	}
	if (old.length > 0) return ["FAIL", `${old.join(", ")}. HexaHarness needs Python 3.12 or later.`];
	return ["skip", "no python3 or python program. Only HexaHarness needs Python (3.12 or later)."];
}

/** Runs the checks and prints one line for each. Gives the exit status. */
async function main(args) {
	let options;
	try {
		options = parseOptions(args);
	} catch (error) {
		console.error(`${error.message}\n\n${usage()}`);
		return 2;
	}
	if (options.help) {
		console.log(usage());
		return 0;
	}

	const results = [];
	const hidden = []; // filled when config.json is read
	const hide = (text) => hidden.reduce((out, secret) => out.split(secret).join("<hidden>"), text);
	const line = (status, name, required, detail, more = []) => {
		results.push({ status, name, required });
		console.log(hide(`${status.padEnd(6)}${name.padEnd(14)}${detail}`));
		for (const item of more) console.log(hide(`${" ".repeat(20)}${item}`));
	};
	const report = (name, required, [status, detail]) => line(status, name, required, detail);

	const node = process.versions.node;
	if (!nodeVersionOk(node)) {
		// The other checks load the TypeScript files of the extension. An older Node.js cannot load them.
		line("FAIL", "Node.js", true, `${node}. pi 1.8.0 and this package need Node.js 22.19.0 or later. Install it, then run this check again.`);
		return 1;
	}
	line("ok", "Node.js", true, node);
	const { checkAliases, checkConfig, decodeText, FILE_NOT_USED, loadProfiles } = await import("../extensions/model-harness/profile.ts");
	const { discoverModels, envRef } = await import("../extensions/model-harness/resolve.ts");

	report("pi", true, checkPi());
	report("bash", true, checkBash(options.shell));

	const agentDir = resolvePath(expandHome(options.agentDir ?? (process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"))));
	const userDir = join(agentDir, "model-harness");

	// config.json. The extension does not use a file with an error.
	const configPath = join(userDir, "config.json");
	const config = readSettings(configPath, decodeText);
	let cfg;
	if (typeof config.value === "object" && config.value !== null) hidden.push(...secretsOf(config.value, envRef));
	if (config.missing) line("FAIL", "config.json", true, `not there: ${configPath}. Copy examples/config.example.json to it.`);
	else if (config.problem) line("FAIL", "config.json", true, `${configPath}: ${config.problem}. The extension does not use the file.`);
	else {
		const found = checkConfig(config.value);
		const more = [...found.errors.map((e) => `error: ${e}`), ...found.warnings.map((w) => `warning: ${w}`)];
		if (found.errors.length > 0) line("FAIL", "config.json", true, `${configPath}: ${count(found.errors.length, "error")}. The extension does not use the file.`, more);
		else {
			cfg = config.value;
			line("ok", "config.json", true, `${configPath}${found.warnings.length > 0 ? `, ${count(found.warnings.length, "warning")}` : ""}`, more);
		}
	}

	// aliases.json is optional: it is necessary only for a served id whose model name the endpoint does not give.
	const aliasesPath = join(userDir, "aliases.json");
	const aliases = readSettings(aliasesPath, decodeText);
	if (aliases.missing) line("skip", "aliases.json", false, `no file. It is necessary only for a served id whose model name the endpoint does not give.`);
	else if (aliases.problem) line("FAIL", "aliases.json", false, `${aliasesPath}: ${aliases.problem}. The extension does not use the file.`);
	else {
		const found = checkAliases(aliases.value);
		if (found.errors.length > 0) line("FAIL", "aliases.json", false, `${aliasesPath}: ${count(found.errors.length, "error")}. The extension does not use the file.`, found.errors.map((e) => `error: ${e}`));
		else line("ok", "aliases.json", false, `${aliasesPath}, ${count(Object.keys(aliases.value).length, "served id")}`);
	}

	// The same profile directories as the extension: the bundled profiles, then the user profiles.
	// A problem that ends with FILE_NOT_USED stops a profile file. Any other problem is a warning: the file is used.
	const problems = [];
	const userProfiles = join(userDir, "profiles");
	const profiles = loadProfiles([join(root, "profiles"), userProfiles], problems);
	const notUsed = problems.filter((p) => p.endsWith(FILE_NOT_USED)).length;
	const warnings = problems.length - notUsed;
	const loaded = `${count(profiles.length, "profile")}: the bundled profiles${existsSync(userProfiles) ? ` and ${userProfiles}` : ""}`;
	if (notUsed > 0) line("FAIL", "profiles", true, `${count(notUsed, "profile file")} not used${warnings > 0 ? `, ${count(warnings, "warning")}` : ""}`, problems);
	else line("ok", "profiles", true, `${loaded}${warnings > 0 ? `, ${count(warnings, "warning")}` : ""}`, problems);

	// The same request as the extension at each start, with the same time limit.
	if (!options.endpoint) line("skip", "endpoint", false, "not checked (--no-endpoint)");
	else if (!cfg) line("skip", "endpoint", true, "not checked: no usable config.json");
	else {
		const timeoutMs = cfg.discoveryTimeoutMs ?? 3000;
		const found = await discoverModels(cfg.baseUrl, { apiKey: cfg.apiKey, headers: cfg.headers, timeoutMs });
		if (found.ok) line("ok", "endpoint", true, `the model list has ${count(found.models.length, "served id")}`);
		else line("FAIL", "endpoint", true, `model list request failed (${found.reason})${/timeout/i.test(found.reason) ? `. The time limit is ${timeoutMs} ms ("discoveryTimeoutMs" of config.json)` : ""}.`);
	}

	report("Python", false, checkPython());

	const failed = results.filter((r) => r.required && r.status === "FAIL").map((r) => r.name);
	console.log(failed.length > 0 ? `\n${count(failed.length, "required check")} failed: ${failed.join(", ")}.` : "\nAll required checks passed.");
	return failed.length > 0 ? 1 : 0;
}

/** true when Node.js started this file. A test that imports the file does not run the checks. */
function startedAsProgram() {
	try {
		return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
	} catch {
		return false;
	}
}
if (startedAsProgram()) process.exitCode = await main(process.argv.slice(2));
