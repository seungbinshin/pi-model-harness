// Integration checks: stock pi + this package + a mock endpoint. No real model is called.
// Usage:   node tests/run.mjs [check id ...]        example: node tests/run.mjs T2 T5c
// Options (environment variables):
//   HEXA_SKILL_DIR      path of hexaharness/skills/hexaharness. It enables T6 and the skill part of T8.
//   PI_PACKAGE_DIR      folder of the installed pi package, when it is not found automatically
//   PI_BIN              another pi to test: a pi script (.js) or a program. Default: the script of the installed pi package.
//   MOCK_PORT           port of the mock endpoint. Default: a free port that the system selects.
//   PI_TEST_TIMEOUT_MS  time limit of one pi run (default 120000)
//   KEEP_TEST_DIR=1     keep the temporary directory and print its path
import { spawn, spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve as resolvePath } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { closedPort, startMock } from "./lib/mock-process.mjs";
import { findPiPackage, piInvocation } from "../scripts/lib/pi-command.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.MOCK_PORT || 0);
const TIMEOUT = Number(process.env.PI_TEST_TIMEOUT_MS ?? 120000);
const hexa = process.env.HEXA_SKILL_DIR;
const only = process.argv.slice(2);

// Every run-time file goes to a temporary directory outside the repository:
// pi must not read this repository's AGENTS.md as project context, and a failed run must not change tracked files.
const temp = mkdtempSync(join(tmpdir(), "pi-model-harness-"));
const work = join(temp, "work");
const sessions = join(temp, "sessions");
const mockState = join(temp, "mock");
const agentDir = join(temp, "agent");
const fixture = join(root, "tests", "fixtures", "agent");
const fixtureConfig = JSON.parse(readFileSync(join(fixture, "model-harness", "config.json"), "utf8"));
let baseUrl = ""; // known when the mock endpoint runs
let baseConfig = fixtureConfig;
const originalMapping = readFileSync(join(root, "tests", "mock", "mapping.json"), "utf8");

mkdirSync(work, { recursive: true });
mkdirSync(mockState);
writeFileSync(join(mockState, "mapping.json"), originalMapping);
cpSync(fixture, agentDir, { recursive: true });
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages: [root] }));

/** A second agent directory with its own model-harness files. */
function makeAgent(name, { config = baseConfig, aliases, profiles = {} } = {}) {
	const dir = join(temp, name);
	mkdirSync(join(dir, "model-harness", "profiles"), { recursive: true });
	writeFileSync(join(dir, "settings.json"), JSON.stringify({ packages: [root] }));
	const text = (value) => (typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value));
	if (config) writeFileSync(join(dir, "model-harness", "config.json"), text(config));
	if (aliases) writeFileSync(join(dir, "model-harness", "aliases.json"), text(aliases));
	for (const [file, content] of Object.entries(profiles)) writeFileSync(join(dir, "model-harness", "profiles", file), text(content));
	return dir;
}

// pi is started as node plus the pi script, without a shell (scripts/lib/pi-command.mjs says why).
const piPackage = findPiPackage();
let piCommand; // set before the first check

// The subagent tool is pi's own bundled example. It is copied unchanged from the installed pi package.
const exampleDir = piPackage ? join(piPackage.dir, "examples", "extensions", "subagent") : "";
const hasSubagent = exampleDir !== "" && existsSync(join(exampleDir, "index.ts"));
if (hasSubagent) {
	mkdirSync(join(agentDir, "extensions", "subagent"), { recursive: true });
	for (const f of ["index.ts", "agents.ts"]) cpSync(join(exampleDir, f), join(agentDir, "extensions", "subagent", f));
}
if (hexa) {
	mkdirSync(join(agentDir, "skills"), { recursive: true });
	// A junction needs no special permission on Windows.
	symlinkSync(resolvePath(hexa), join(agentDir, "skills", "hexaharness"), process.platform === "win32" ? "junction" : "dir");
}
const NO_SUBAGENT = "pi's bundled subagent example was not found. Set PI_PACKAGE_DIR to the folder of the installed pi package.";
// pi's bundled example reload-runtime.ts gives the command /reload-runtime and the tool reload_runtime, which pi activates by default.
// A check copies it unchanged.
const reloadExample = piPackage ? join(piPackage.dir, "examples", "extensions", "reload-runtime.ts") : "";
const hasReload = reloadExample !== "" && existsSync(reloadExample);
const NO_RELOAD = "pi's bundled reload-runtime example was not found. Set PI_PACKAGE_DIR to the folder of the installed pi package.";
/** An agent directory whose user profile for Qwen3.6 disables these tools. The other models get their bundled profiles. */
const qwenAgent = (name, disable) => makeAgent(name, { profiles: { "qwen3.6-35b-a3b.json": { id: "qwen3.6-35b-a3b", match: ["qwen3.6-35b-a3b"], tools: { disable } } } });
/** Copies an extension file into the extensions folder of an agent directory. */
const addExtension = (dir, file) => {
	mkdirSync(join(dir, "extensions"), { recursive: true });
	cpSync(file, join(dir, "extensions", basename(file)));
	return dir;
};
/** A new, empty session directory. */
const newSessionDir = (name) => {
	const dir = join(temp, name);
	rmSync(dir, { force: true, recursive: true });
	mkdirSync(dir, { recursive: true });
	return dir;
};
const hasTool = (request, tool) => !!request?.tools.includes(tool);

const jsonl = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const requests = () => jsonl(join(mockState, "requests.jsonl"));
const listRequests = () => jsonl(join(mockState, "models.jsonl"));
const events = (name, dir = agentDir) => jsonl(join(dir, "model-harness", "harness.log")).filter((r) => r.event === name);
const reset = () => {
	for (const file of [join(mockState, "requests.jsonl"), join(mockState, "models.jsonl"), join(agentDir, "model-harness", "harness.log")]) writeFileSync(file, "");
};
const setMapping = (change) => writeFileSync(join(mockState, "mapping.json"), JSON.stringify({ ...JSON.parse(originalMapping), ...change }));
const restoreMapping = () => writeFileSync(join(mockState, "mapping.json"), originalMapping);
const flag = (name, content = "") => writeFileSync(join(mockState, name), content);
const unflag = (name) => rmSync(join(mockState, name), { force: true });

// The checks talk to 127.0.0.1 only. A proxy from the environment must not get these requests.
const noProxy = [process.env.NO_PROXY ?? process.env.no_proxy, "127.0.0.1", "localhost"].filter(Boolean).join(",");
const envFor = (dir, extra = {}) => {
	const env = { ...process.env, PI_CODING_AGENT_DIR: dir, PI_OFFLINE: "1", NO_PROXY: noProxy, no_proxy: noProxy, ...extra };
	delete env.MODEL_HARNESS_DEPTH;
	return env;
};
const pi = (args, dir = agentDir, extraEnv = {}) => spawnSync(piCommand.command, [...piCommand.prefix, ...args], { cwd: work, env: envFor(dir, extraEnv), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: TIMEOUT });
/** The rows of "pi --list-models" for the provider "internal". The output goes to a file: pi can stop before a large pipe write is complete. */
function listModels(dir = agentDir) {
	const file = join(temp, "list-models.txt");
	const fd = openSync(file, "w");
	const run = spawnSync(piCommand.command, [...piCommand.prefix, "--list-models"], { cwd: work, env: envFor(dir), encoding: "utf8", stdio: ["ignore", fd, "pipe"], timeout: TIMEOUT });
	closeSync(fd);
	return { status: run.status, stderr: run.stderr ?? "", rows: readFileSync(file, "utf8").split("\n").filter((l) => l.startsWith("internal ")) };
}
const print = (model, message, extra = [], dir = agentDir, extraEnv = {}) => pi(["-p", "--no-session", "--model", `internal/${model}`, ...extra, message], dir, extraEnv);

/** One pi process in RPC mode. A missing reply ends the step with an error; the checks do not wait without limit. */
async function rpc(model, steps, dir = agentDir, extraEnv = {}) {
	const child = spawn(piCommand.command, [...piCommand.prefix, "--mode", "rpc", "--no-session", ...(model ? ["--model", `internal/${model}`] : [])], { cwd: work, env: envFor(dir, extraEnv), stdio: ["pipe", "pipe", "ignore"] });
	const waiters = [];
	const notices = [];
	let closed = false;
	const drop = (w) => {
		waiters.splice(waiters.indexOf(w), 1);
		clearTimeout(w.timer);
	};
	createInterface({ input: child.stdout }).on("line", (line) => {
		let record;
		try {
			record = JSON.parse(line);
		} catch {
			return;
		}
		if (record.type === "extension_ui_request" && record.method === "notify") notices.push(record.message);
		for (const w of [...waiters]) {
			if (w.test(record)) {
				drop(w);
				w.resolve(record);
			}
		}
	});
	child.on("close", () => {
		closed = true;
		for (const w of [...waiters]) {
			drop(w);
			w.reject(new Error(`pi stopped before: ${w.what}`));
		}
	});
	const until = (what, test) =>
		new Promise((resolve, reject) => {
			if (closed) return reject(new Error(`pi stopped before: ${what}`));
			const w = { what, test, resolve, reject };
			w.timer = setTimeout(() => {
				drop(w);
				reject(new Error(`no reply in ${TIMEOUT} ms: ${what}`));
			}, TIMEOUT);
			waiters.push(w);
		});
	const send = (command) => child.stdin.write(`${JSON.stringify(command)}\n`);
	const api = {
		notices,
		prompt: async (message) => {
			send({ type: "prompt", message });
			await until(`end of the run "${message}"`, (r) => r.type === "agent_settled");
		},
		setModel: async (modelId) => {
			send({ type: "set_model", provider: "internal", modelId });
			await until(`model change to ${modelId}`, (r) => r.type === "response" && r.command === "set_model");
		},
		setThinking: async (level) => {
			send({ type: "set_thinking_level", level });
			await until(`thinking level change to ${level}`, (r) => r.type === "response" && r.command === "set_thinking_level");
		},
		newSession: async () => {
			send({ type: "new_session" });
			await until("new session", (r) => r.type === "response" && r.command === "new_session");
		},
		harness: async () => {
			const report = until("/harness report", (r) => r.type === "extension_ui_request" && r.method === "notify" && String(r.message).startsWith("model-harness  role="));
			send({ type: "prompt", message: "/harness" });
			return (await report).message;
		},
		// /reload-runtime needs the example reload-runtime.ts in the agent directory. A command gives no agent_settled.
		// The end of the reload is one more apply event of session_start:reload in the extension log.
		reload: async () => {
			const reloads = () => {
				try {
					return events("apply", dir).filter((r) => r.why === "session_start:reload").length;
				} catch {
					return undefined; // pi writes a line at this moment: read again
				}
			};
			const before = reloads() ?? 0;
			send({ type: "prompt", message: "/reload-runtime" });
			const limit = Date.now() + TIMEOUT;
			while (!(reloads() > before)) {
				if (closed) throw new Error("pi stopped before: end of the reload");
				if (Date.now() > limit) throw new Error(`no apply event of session_start:reload in ${TIMEOUT} ms`);
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
		},
		// /tree-back needs tests/fixtures/extensions/tree-back.ts in the agent directory.
		treeBack: async () => {
			const done = until("tree navigation", (r) => r.type === "extension_ui_request" && r.method === "notify" && String(r.message).startsWith("tree-back "));
			send({ type: "prompt", message: "/tree-back" });
			const notice = (await done).message;
			if (notice !== "tree-back done") throw new Error(`no tree navigation: ${notice}`);
		},
	};
	try {
		await steps(api);
	} finally {
		child.stdin.end();
		child.kill();
	}
}

const results = [];
const check = (id, name, pass, detail) => {
	results.push({ id, name, pass });
	console.log(`${pass === null ? "SKIP" : pass ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? `\n      ${detail}` : ""}`);
};
const cases = [];
const test = (ids, fn) => cases.push({ ids: ids.split(" "), fn });

test("T1 T1b", () => {
	reset();
	print("big-latest", "hello");
	const req = requests();
	check("T1", "start model gets its profile", req.length === 1 && req[0].marker === "kimi-k3.1-pro" && req[0].params.temperature === 1 && req[0].params.top_p === 0.95,
		`profile=${req[0]?.marker} temperature=${req[0]?.params.temperature} top_p=${req[0]?.params.top_p} systemPromptChars=${req[0]?.sysChars} toolSchemaChars=${req[0]?.toolChars}`);
	check("T1b", "endpoint compat flags from config.json reach the request", req[0]?.params.max_tokens === 32768 && !("max_completion_tokens" in (req[0]?.params ?? {})) && !("store" in (req[0]?.params ?? {})),
		`max_tokens=${req[0]?.params.max_tokens} max_completion_tokens=${req[0]?.params.max_completion_tokens} store=${req[0]?.params.store}`);
});

test("T1c", () => {
	reset();
	const dir = makeAgent("agent-env-key", { config: { ...baseConfig, apiKey: "$HARNESS_TEST_KEY" } });
	print("big-latest", "hello", [], dir, { HARNESS_TEST_KEY: "key-from-environment" });
	const want = "Bearer key-from-environment";
	check("T1c", 'API key written as "$NAME" is read from the environment for the model list and for the model', listRequests()[0]?.auth === want && requests()[0]?.auth === want,
		`modelListKeyCorrect=${listRequests()[0]?.auth === want} chatKeyCorrect=${requests()[0]?.auth === want}`);
});

test("T2", () => {
	if (!hasSubagent) return check("T2", "subagent with another model gets its own profile", null, NO_SUBAGENT);
	reset();
	print("big-latest", "DELEGATE the image analysis to the vision agent");
	const req = requests();
	const child = req.find((r) => r.model === "vision-latest");
	const pids = new Set(events("apply").map((r) => r.pid));
	check("T2", "subagent with another model gets its own profile", req.length === 3 && child?.marker === "qwen3.6-35b-a3b" && child.role === "subagent" && child.subagentPrompt && child.tools.join() === "read,ls" && pids.size === 2 && req[2].marker === "kimi-k3.1-pro",
		`main=${req[0]?.marker} subagent=${child?.marker} role=${child?.role} subagentTools=${child?.tools} processes=${pids.size} subagentTemperature=${child?.params.temperature}`);
});

test("T3", async () => {
	reset();
	await rpc("big-latest", async (s) => {
		await s.prompt("hello one");
		await s.setModel("llm-latest");
		await s.prompt("hello two");
	});
	const req = requests();
	check("T3", "model change inside a session changes the profile", req.length === 2 && req[0].marker === "kimi-k3.1-pro" && req[1].marker === "deepseek-v4.1-flash-1017" && req[1].params.parallel_tool_calls === false && req[1].tools.includes("parallel_execute"),
		`before=${req[0]?.marker} after=${req[1]?.marker} parallel_tool_calls=${req[1]?.params.parallel_tool_calls}`);
});

test("T3b", () => {
	// The profile of llm-latest enables parallel_execute. The tool flags of the command line win.
	// pi 1.8.0 enforces --tools and --no-tools itself. For --exclude-tools and --no-builtin-tools the extension decides.
	reset();
	print("llm-latest", "hello", ["--tools", "read,ls"]);
	const allowList = requests();
	reset();
	print("llm-latest", "hello", ["--exclude-tools", "write"]);
	const excludedRun = requests();
	const excluded = excludedRun[0]?.tools ?? [];
	// A tool that the command line names stays, also parallel_execute.
	reset();
	print("llm-latest", "hello", ["--tools", "read,parallel_execute"]);
	const named = requests();
	const namedTools = [...(named[0]?.tools ?? [])].sort().join();
	check("T3b", "command-line tool flags win: the profile adds no tool, and a tool that the command line names stays",
		allowList.length === 1 && allowList[0].tools.join() === "read,ls" && excludedRun.length === 1 && !excluded.includes("parallel_execute") && !excluded.includes("write") && named.length === 1 && namedTools === "parallel_execute,read",
		`--tools read,ls: requests=${allowList.length} tools=${allowList[0]?.tools}; --exclude-tools write: tools=${excluded}; --tools read,parallel_execute: tools=${named[0]?.tools}`);
});

test("T3c", async () => {
	reset();
	await rpc("big-latest", async (s) => {
		await s.prompt("hello one");
		await s.setThinking("low");
		await s.prompt("hello two");
		await s.setModel("llm-latest");
		await s.setModel("big-latest");
		await s.prompt("hello three");
	});
	const efforts = requests().map((r) => r.params.reasoning_effort);
	check("T3c", "thinking level that the person sets stays until the next model selection", efforts.length === 3 && efforts.join() === "high,low,high", `requests=${efforts.length} reasoning_effort=${efforts.join(" ")}`);
});

test("T3d", async () => {
	reset();
	await rpc("big-latest", async (s) => {
		await s.prompt("ENVCHECK one"); // the profile of big-latest sets HEXAHARNESS_PROFILE=verify,review
		await s.setModel("mystery-latest"); // no profile: the variable must go
		await s.prompt("ENVCHECK two");
	});
	const req = requests();
	const withProfile = req[1]?.lastTool ?? "";
	const withoutProfile = req[3]?.lastTool ?? "";
	check("T3d", "profile environment reaches the bash tool and is removed for a model without it",
		req.length === 4 && withProfile.includes("PROFILE_ENV=verify,review") && withoutProfile.includes("PROFILE_ENV=") && !/PROFILE_ENV=\S/.test(withoutProfile),
		`requests=${req.length} withProfile=${JSON.stringify(withProfile.trim())} withoutProfile=${JSON.stringify(withoutProfile.trim())}`);
});

test("T4a", () => {
	reset();
	print("llm-latest", "PARALLEL run both checks");
	const par = events("parallel_execute")[0];
	// Two commands of 2 seconds each: at the same time they end in less than 4 seconds, one after the other they do not.
	check("T4a", "parallel_execute runs calls at the same time", par?.calls === 2 && par.ms < 3900, `calls=${par?.calls} ms=${par?.ms}`);
});

test("T4b", () => {
	// The user profile (soft limit 3) replaces the bundled profile (soft limit 15).
	reset();
	print("llm-latest", "LOOP verify the change");
	check("T4b", "soft turn limit ends a repeated check", events("budget_soft")[0]?.turns === 3 && requests().length === 4, `softLimitAtTurn=${events("budget_soft")[0]?.turns} requests=${requests().length}`);
});

test("T4c", () => {
	reset();
	print("llm-latest", "LOOPHARD verify the change");
	check("T4c", "hard turn limit ends a model that ignores the soft limit", events("budget_hard").length >= 1 && requests().length <= 8, `hardLimitAtTurn=${events("budget_hard")[0]?.turns} requests=${requests().length}`);
});

test("T4d", () => {
	reset();
	print("llm-latest", "PARALLELBAD run both");
	const merged = requests().find((r) => r.hasToolResult)?.lastTool ?? "";
	check("T4d", "bad parallel_execute item gets an error; the other items run", merged.includes('status="error"') && merged.includes('status="ok"') && merged.includes("GOOD"), `errors=${events("parallel_execute")[0]?.errors} calls=${events("parallel_execute")[0]?.calls}`);
});

test("T4e", () => {
	reset();
	print("llm-latest", "hello", ["--no-tools"]);
	const req = requests();
	check("T4e", "tool-only request fields are left out when the request has no tools", req.length === 1 && req[0].tools.length === 0 && !("parallel_tool_calls" in req[0].params), `tools=${req[0]?.tools.length} parallel_tool_calls=${req[0]?.params.parallel_tool_calls}`);
});

test("T4f", () => {
	reset();
	print("llm-latest", "PARALLELNEST run");
	const merged = requests().find((r) => r.hasToolResult)?.lastTool ?? "";
	check("T4f", "nested parallel_execute item is refused; the other item runs",
		merged.includes('status="error"') && merged.includes("Nested parallel_execute is not permitted.") && merged.includes('status="ok"') && merged.includes("GOOD") && !merged.includes("INNER"),
		`errors=${events("parallel_execute")[0]?.errors} calls=${events("parallel_execute")[0]?.calls} refused=${merged.includes("Nested parallel_execute is not permitted.")} innerRan=${merged.includes("INNER")} otherRan=${merged.includes("GOOD")}`);
});

test("T4g", () => {
	// This check pins a behavior of pi 1.8.0: ctx.executeTool refuses a tool that is not active.
	// So parallel_execute cannot run a tool that the profile disabled. The behavior belongs to pi, so it has no mutation entry.
	reset();
	const dir = makeAgent("agent-parallel-disabled", {
		profiles: { "deepseek-v4.1-flash-1017.json": { id: "deepseek-v4.1-flash-1017", match: ["deepseek-v4.1-flash-1017"], tools: { enable: ["parallel_execute"], disable: ["write"] } } },
	});
	const written = join(work, "off.txt");
	rmSync(written, { force: true });
	print("llm-latest", "PARALLELOFF run", [], dir);
	const req = requests();
	const merged = req.find((r) => r.hasToolResult)?.lastTool ?? "";
	check("T4g", "parallel_execute cannot run a tool that the profile disabled",
		req.length > 0 && req[0].tools.includes("parallel_execute") && !req[0].tools.includes("write") && merged.includes('tool="write" status="error"') && merged.includes('status="ok"') && merged.includes("GOOD") && !existsSync(written),
		`tools=${req[0]?.tools} writeError=${JSON.stringify(merged.match(/tool="write" status="error">\n([^\n]*)/)?.[1] ?? null)} otherRan=${merged.includes("GOOD")} fileWritten=${existsSync(written)}`);
});

test("T5a", () => {
	reset();
	setMapping({ "big-latest": "deepseek-ai/DeepSeek-V4.1-Flash-1017" });
	print("big-latest", "hello");
	restoreMapping();
	check("T5a", "changed alias target gets the new profile at start", requests()[0]?.marker === "deepseek-v4.1-flash-1017", `big-latest -> ${requests()[0]?.marker}`);
});

test("T5b", () => {
	reset();
	flag("no-models");
	print("small-latest", "hello");
	unflag("no-models");
	const start = events("startup")[0];
	check("T5b", "aliases.json is used when the model list is not available, and the cause is recorded", start?.source === "aliases.json" && requests()[0]?.marker === "qwen3.6-35b-a3b" && (start.problems ?? []).some((p) => p.includes("model list request failed (HTTP 404)")),
		`source=${start?.source} profile=${requests()[0]?.marker} problems=${JSON.stringify(start?.problems)}`);
});

test("T5c", async () => {
	reset();
	try {
		await rpc("big-latest", async (s) => {
			await s.prompt("one");
			setMapping({ "big-latest": "deepseek-ai/DeepSeek-V4.1-Flash-1017" });
			await s.prompt("two");
			await s.prompt("three");
		});
	} finally {
		restoreMapping();
	}
	const req = requests();
	check("T5c", "alias change inside a session is found; the next run uses the new profile", req.length === 3 && req[1].marker === "kimi-k3.1-pro" && req[2].marker === "deepseek-v4.1-flash-1017",
		`run1=${req[0]?.marker} run2=${req[1]?.marker} run3=${req[2]?.marker}`);
});

test("T5h", async () => {
	// An alias switches during a repair. Keep the current request fields until the next input.
	reset();
	try {
		await rpc("big-latest", async (s) => {
			await s.harness(); // wait for startup with the old mapping
			setMapping({ "big-latest": "deepseek-ai/DeepSeek-V4.1-Flash-1217" });
			await s.prompt("EMPTY reply");
			await s.prompt("hello");
		});
	} finally {
		restoreMapping();
	}
	const req = requests();
	const id = "deepseek-v4.1-flash-1217";
	check("T5h", "a switch to 1217 keeps the repair on the old profile and applies 1217 on the next input",
		req.length === 3 && req[1].marker === "kimi-k3.1-pro" && req[1].params.parallel_tool_calls === undefined &&
			req[2].marker === id && req[2].promptLine === bundledPromptLine(id) && req[2].params.parallel_tool_calls === false &&
			req[2].tools.includes("parallel_execute") && events("drift")[0]?.profile === id,
		`profiles=${req.map((r) => r.marker)} parallel_tool_calls=${req.map((r) => r.params.parallel_tool_calls)}`);
});

test("T5d", () => {
	reset();
	flag("slow-models");
	const started = Date.now();
	print("small-latest", "hello");
	const elapsed = Date.now() - started;
	unflag("slow-models");
	check("T5d", "slow model list: start continues with aliases.json after the time limit", events("startup")[0]?.source === "aliases.json" && requests()[0]?.marker === "qwen3.6-35b-a3b" && elapsed < 20000, `source=${events("startup")[0]?.source} seconds=${(elapsed / 1000).toFixed(1)}`);
});

test("T5e", () => {
	reset();
	const run = print("mystery-latest", "hello");
	const req = requests();
	// Print mode has no UI, so the warning goes to stderr.
	const warnings = (run.stderr ?? "").split(/\r?\n/).filter((line) => line.startsWith("model-harness: no profile for Mystery/Unknown-9"));
	check("T5e", "model without a profile runs with pi defaults, and stderr has one warning", run.status === 0 && req.length === 1 && req[0].marker === null && events("apply")[0]?.profile === "_default" && warnings.length === 1,
		`exit=${run.status} profile=${events("apply")[0]?.profile} section=${req[0]?.marker} stderrWarnings=${warnings.length}`);
});

test("T5f", () => {
	reset();
	print("extra-latest", "hello");
	const req = requests();
	const listed = listModels().rows.some((l) => /^internal\s+extra-latest\s/.test(l));
	check("T5f", "id that is only in aliases.json is in the model list and gets its profile", listed && req.length === 1 && req[0].model === "extra-latest" && req[0].marker === "kimi-k3.1-pro", `inModelList=${listed} requests=${req.length} model=${req[0]?.model} profile=${req[0]?.marker}`);
});

test("T5g", () => {
	reset();
	print("opaque-latest", "hello");
	check("T5g", "aliases.json decides when the endpoint name matches no profile", events("apply")[0]?.profile === "ergo", `underlying=${events("apply")[0]?.underlying} profile=${events("apply")[0]?.profile}`);
});

test("T6", () => {
	const name = "HexaHarness process profile follows the model";
	if (!hexa) return check("T6", name, null, "set HEXA_SKILL_DIR to run");
	reset();
	print("big-latest", "HEXAPROFILE");
	if (hasSubagent) print("big-latest", "CHECKER run");
	const outputs = requests().filter((r) => r.lastTool.includes('"profile"')).map((r) => ({ role: r.role, json: JSON.parse(r.lastTool.slice(r.lastTool.indexOf("{"), r.lastTool.lastIndexOf("}") + 1)) }));
	const main = outputs.find((o) => o.role === "main")?.json;
	const sub = outputs.find((o) => o.role === "subagent")?.json;
	check("T6", name, main?.modules.join() === "verify,review" && (!hasSubagent || sub?.modules.join() === "plan,repair,verify,review"), `main=${main?.modules} subagent=${hasSubagent ? sub?.modules : "not run"}`);
});

test("T7", () => {
	reset();
	print("small-latest", "MALFORMED call");
	const req = requests();
	const repaired = events("repair_failed").length === 0 && req.length === 3 && req[2].lastTool.startsWith("repaired") && req[0].params.tool_choice === "auto";
	reset();
	print("big-latest", "MALFORMED call"); // this profile in the fixture has no text repair: the run ends after one reply
	check("T7", "tool call as plain text is repaired", repaired && requests().length === 1 && !events("repair_failed").length, `with repair: requests=${req.length} toolRan=${repaired}; without repair: requests=${requests().length}`);
});

test("T7b", () => {
	reset();
	const run = print("small-latest", "MALFORMEDALWAYS call");
	const failed = events("repair_failed");
	check("T7b", "text repair exhaustion ends print mode with a diagnostic and no unexecuted call on stdout",
		run.status === 1 && run.stderr.includes("HARNESS-REPAIR-FAILED: ") && !run.stdout.includes("echo never") &&
			requests().length === 3 && requests().every((r) => !r.hasToolResult) && events("repair_tool_call_as_text").length === 2 &&
			failed.length === 1 && failed[0].kind === "toolCallAsText" && failed[0].reason === "exhausted" && failed[0].repairs === 2 &&
			failed[0].turns === 3 && !JSON.stringify(failed).includes("echo never"),
		`exit=${run.status} requests=${requests().length} failure=${JSON.stringify(failed)}`);
});

test("T7c", () => {
	if (!hasSubagent) return check("T7c", "a subagent propagates repair failure", null, NO_SUBAGENT);
	reset();
	const run = print("big-latest", "BROKENCHILD", ["--mode", "json"]);
	const child = run.stdout.trim().split("\n").map((s) => JSON.parse(s)).find((e) => e.type === "tool_execution_end" && e.toolName === "subagent");
	const failed = events("repair_failed");
	check("T7c", "a subagent propagates repair failure to the parent tool",
		child?.isError && child.result.details.results[0]?.stopReason === "error" && failed.length === 1 && failed[0].role === "subagent" &&
			requests().at(-1)?.lastTool.includes("HARNESS-REPAIR-FAILED: "),
		`toolError=${child?.isError} failure=${JSON.stringify(failed)}`);
});

test("T8", () => {
	const name = `subagent has no subagent tool${hexa ? " and no HexaHarness skill" : ""}`;
	if (!hasSubagent) return check("T8", name, null, NO_SUBAGENT);
	reset();
	print("big-latest", "PLAIN delegate");
	const req = requests();
	const sub = req.find((r) => r.role === "subagent");
	check("T8", name, !!sub && req[0].tools.includes("subagent") && !sub.tools.includes("subagent") && sub.tools.includes("parallel_execute") && (!hexa || (req[0].skillListed && !sub.skillListed)),
		`mainHasSubagentTool=${req[0]?.tools.includes("subagent")} subagentTools=${sub?.tools} mainSkillListed=${req[0]?.skillListed} subagentSkillListed=${sub?.skillListed}`);
});

test("T9", () => {
	reset();
	rmSync(sessions, { force: true, recursive: true });
	mkdirSync(sessions, { recursive: true });
	pi(["-p", "--session-dir", sessions, "--model", "internal/llm-latest", "one"]);
	pi(["-p", "--session-dir", sessions, "--continue", "two"]);
	const req = requests();
	check("T9", "restored session gets the profile", req.length === 2 && req[1].marker === "deepseek-v4.1-flash-1017" && req[1].nMessages === 4, `secondRun=${req[1]?.marker} messages=${req[1]?.nMessages}`);
});

test("T9b", () => {
	// pi gives a continued session the tools of its last request. The extension undoes its session record on them.
	reset();
	const dir = qwenAgent("agent-tools-continue", ["write"]);
	const s = newSessionDir("sessions-t9b");
	pi(["-p", "--session-dir", s, "--model", "internal/small-latest", "one"], dir);
	pi(["-p", "--session-dir", s, "--continue", "--model", "internal/big-latest", "two"], dir);
	pi(["-p", "--session-dir", s, "--continue", "--model", "internal/small-latest", "three"], dir);
	const req = requests();
	check("T9b", "continued session with another model gets the tools of its own profile", req.length === 3 && !hasTool(req[0], "write") && hasTool(req[1], "write") && !hasTool(req[2], "write"),
		`requests=${req.length} models=${req.map((r) => r.model)} write=${req.map((r) => hasTool(r, "write"))}`);
});

test("T9c", () => {
	// pi activates reload_runtime again when it restores the session: the branch never named the tool.
	const name = "a tool that pi activates again does not hide the record";
	if (!hasReload) return check("T9c", name, null, NO_RELOAD);
	reset();
	const dir = addExtension(qwenAgent("agent-tools-continue-reload", ["write", "reload_runtime"]), reloadExample);
	const s = newSessionDir("sessions-t9c");
	pi(["-p", "--session-dir", s, "--model", "internal/small-latest", "one"], dir);
	pi(["-p", "--session-dir", s, "--continue", "--model", "internal/big-latest", "two"], dir);
	const req = requests();
	const both = (r) => hasTool(r, "write") && hasTool(r, "reload_runtime");
	check("T9c", name, req.length === 2 && !hasTool(req[0], "write") && !hasTool(req[0], "reload_runtime") && both(req[1]),
		`requests=${req.length} models=${req.map((r) => r.model)} write=${req.map((r) => hasTool(r, "write"))} reload_runtime=${req.map((r) => hasTool(r, "reload_runtime"))}`);
});

test("T9d", () => {
	// --no-builtin-tools: the built-in tools are registered but not active. A record from a run without the flag must not put write back.
	reset();
	const dir = qwenAgent("agent-tools-continue-flag", ["write"]);
	const s = newSessionDir("sessions-t9d");
	pi(["-p", "--session-dir", s, "--model", "internal/small-latest", "one"], dir);
	pi(["-p", "--session-dir", s, "--continue", "--no-builtin-tools", "--model", "internal/big-latest", "two"], dir);
	const req = requests();
	check("T9d", "a command-line tool flag wins over the session record", req.length === 2 && !hasTool(req[1], "write"),
		`requests=${req.length} models=${req.map((r) => r.model)} tools=${req.map((r) => r.tools.join("+") || "none").join(" ")}`);
});

test("T10", () => {
	reset();
	print("big-latest", "EMPTY reply");
	const req = requests();
	const fixed = !events("repair_failed").length && req.length === 2 && req[1].lastUser.startsWith("HARNESS-REPAIR");
	reset();
	print("mystery-latest", "EMPTY reply");
	check("T10", "reply with no tool call and no text is repaired", fixed && requests().length === 1, `with repair: requests=${req.length}; without repair: requests=${requests().length}`);
});

test("T10b", () => {
	reset();
	const run = print("deepseek-1217", "EMPTYALWAYS", ["--mode", "json"]);
	const end = run.stdout.trim().split("\n").map((s) => JSON.parse(s)).filter((e) => e.type === "turn_end").at(-1)?.message;
	const failed = events("repair_failed");
	check("T10b", "1217 retries an empty reply once, then reports a terminal assistant error in JSON",
		requests().length === 2 && events("repair_empty_response").length === 1 && end?.stopReason === "error" &&
			end.errorMessage?.startsWith("HARNESS-REPAIR-FAILED: ") && end.usage.output > 0 &&
			failed.length === 1 && failed[0].profile === "deepseek-v4.1-flash-1217" && failed[0].kind === "emptyResponse" &&
			failed[0].reason === "exhausted" && failed[0].repairs === 1 && failed[0].turns === 2,
		`requests=${requests().length} stop=${end?.stopReason} failure=${JSON.stringify(failed)}`);
});

test("T10c", () => {
	reset();
	const run = print("big-latest", "EMPTY-THEN-REFUSE");
	const failed = events("repair_failed");
	check("T10c", "a refused repair keeps the provider error and records one failure",
		run.status === 1 && run.stderr.includes("400") && !run.stderr.includes("HARNESS-REPAIR-FAILED") &&
			requests().length === 2 && failed.length === 1 && failed[0].reason === "error" && failed[0].kind === "emptyResponse" &&
			failed[0].repairs === 1 && !JSON.stringify(failed).includes("refused"),
		`exit=${run.status} requests=${requests().length} failure=${JSON.stringify(failed)}`);
});

test("T10d", () => {
	reset();
	const dir = makeAgent("agent-hard-repair", { profiles: {
		"kimi.json": { id: "kimi-k3.1-pro", match: ["kimi-k3.1-pro"], budget: { hardTurns: 1 }, repair: { emptyResponse: 2 } },
	} });
	const hard = print("big-latest", "EMPTY reply", [], dir);
	const failed = events("repair_failed", dir);
	const limited = hard.status === 1 && requests().length === 1 && failed.length === 1 && failed[0].reason === "hard_limit" && failed[0].repairs === 0;
	reset();
	const cut = print("big-latest", "CUTREPLY");
	check("T10d", "a hard limit prevents a retry and pi retains ownership of length stops",
		limited && cut.status === 1 && /truncated/i.test(cut.stderr) && requests().length === 1 &&
			!events("repair_failed").length && !events("repair_empty_response").length,
		`hardLimit=${limited} lengthExit=${cut.status} requests=${requests().length} stderr=${cut.stderr.slice(0, 150)}`);
});

test("T11", async () => {
	let report = "";
	await rpc("big-latest", async (s) => {
		report = await s.harness();
	});
	const want = [
		"model: internal/big-latest -> moonshotai/Kimi-K3.1-Pro -> profile kimi-k3.1-pro",
		"limits: context window 1048576 (from profile kimi-k3.1-pro), max output 32768",
		"bge-m3 -> BAAI/bge-m3 -> embedding (not a chat model)",
	];
	check("T11", "/harness shows the model, the underlying model, the profile and the limits", want.every((line) => report.includes(line)), report.split("\n").slice(0, 5).join(" | "));
});

test("T12", () => {
	const dir = makeAgent("agent-without-config", { config: null });
	const listed = listModels(dir);
	check("T12", "no config.json: pi starts without an error and no provider is added", listed.status === 0 && listed.rows.length === 0 && !/model-harness|extension/i.test(listed.stderr), `exit=${listed.status} rows=${listed.rows.length} stderr=${JSON.stringify(listed.stderr.slice(0, 200))}`);
});

test("T13", () => {
	const models = listModels().rows;
	check("T13", "embedding and reranker models are not in the pi model list", models.length === 11 && models.some((l) => /deepseek-1217/.test(l)) && !models.some((l) => /bge|Embedding/.test(l)), `chatModels=${models.length}`);
});

test("T14", async () => {
	reset();
	flag("limits.json", JSON.stringify({ "small-latest": 32768 }));
	let report = "";
	let run;
	try {
		await rpc("small-latest", async (s) => {
			report = await s.harness();
		});
		run = print("small-latest", "hello");
	} finally {
		unflag("limits.json");
	}
	const req = requests();
	check("T14", "context limit that the endpoint reports replaces a larger profile value", report.includes("limits: context window 32768 (from endpoint)") && req.length === 1 && req[0].params.max_tokens < 32768 && run.stdout.includes("answer from small-latest"),
		`${report.split("\n").find((l) => l.startsWith("limits:"))} max_tokens=${req[0]?.params.max_tokens} answered=${run?.stdout.includes("answer from")}`);
});

test("T15", () => {
	reset();
	const dir = makeAgent("agent-model-override", { config: { ...baseConfig, models: { "big-latest": { contextWindow: 65536, maxTokens: 4096 } } } });
	print("big-latest", "hello", [], dir);
	const row = listModels(dir).rows.find((l) => /^internal\s+big-latest\s/.test(l)) ?? "";
	check("T15", "config.json model fields of one served id replace the profile values", requests()[0]?.params.max_tokens === 4096 && /\s65\.5K\s/.test(row), `max_tokens=${requests()[0]?.params.max_tokens} row=${row.replace(/\s+/g, " ")}`);
});

test("T16", async () => {
	reset();
	const dir = makeAgent("agent-bad-profiles", {
		profiles: {
			"kimi-k3.1-pro.json": { id: "kimi-k3.1-pro", match: ["kimi-k3.1-pro"], thinkingLevel: "ultra", prompt: "USER-PROFILE-TEXT" },
			"typo.json": { id: "typo", match: ["zzz"], thinkinglevel: "low" },
			"broken.json": '{ "id": ',
		},
	});
	let report = "";
	let notices = [];
	await rpc("big-latest", async (s) => {
		await s.prompt("hello");
		report = await s.harness();
		notices = s.notices;
	}, dir);
	const req = requests();
	const reported = ["kimi-k3.1-pro.json", '"thinkingLevel"', "typo.json", '"thinkinglevel"', "broken.json"].every((part) => report.includes(part));
	check("T16", "profile file with an error is not used, the bundled profile stays, and the problems are shown", reported && req[0]?.marker === "kimi-k3.1-pro" && req[0].userProfileText === false && notices.some((n) => /configuration problem/.test(n)),
		`reported=${reported} profile=${req[0]?.marker} textOfBadFileInPrompt=${req[0]?.userProfileText} startupWarning=${notices.some((n) => /configuration problem/.test(n))}`);
});

test("T17", () => {
	// A config.json with an error is not used: no provider, and the cause is on stderr because print mode has no UI.
	reset();
	const broken = print("big-latest", "hello", [], makeAgent("agent-broken-config", { config: '{ "provider": ' }));
	const wrongType = listModels(makeAgent("agent-wrong-type-config", { config: { ...baseConfig, models: { "big-latest": 5 } } }));
	const brokenOk = broken.status !== 0 && requests().length === 0 && broken.stderr.includes("model-harness") && broken.stderr.includes("config.json: not valid JSON");
	const wrongTypeOk = wrongType.status === 0 && wrongType.rows.length === 0 && wrongType.stderr.includes('"models.big-latest" must be');
	check("T17", "config.json with an error is not used, and stderr names the cause", brokenOk && wrongTypeOk, `brokenJson: exit=${broken.status} causeOnStderr=${broken.stderr.includes("not valid JSON")}; wrongType: rows=${wrongType.rows.length} causeOnStderr=${wrongType.stderr.includes('"models.big-latest" must be')}`);
});

test("T18", () => {
	reset();
	const dir = makeAgent("agent-drop-fields", { config: { ...baseConfig, dropRequestFields: ["top_p"], models: { "llm-latest": { dropRequestFields: ["parallel_tool_calls"] } } } });
	print("llm-latest", "hello", [], dir);
	print("medium-latest", "hello", [], dir);
	print("big-latest", "hello", [], dir);
	const [llm, medium, big] = requests().map((r) => r.params);
	const listed = listModels(dir).rows.some((l) => /^internal\s+llm-latest\s/.test(l));
	check("T18", "request fields that the endpoint refuses are dropped: for every model, or for one served id", listed && llm && !("parallel_tool_calls" in llm) && medium?.parallel_tool_calls === false && big && !("top_p" in big) && big.temperature === 1,
		`llm-latest.parallel_tool_calls=${llm?.parallel_tool_calls} medium-latest.parallel_tool_calls=${medium?.parallel_tool_calls} big-latest.top_p=${big?.top_p} big-latest.temperature=${big?.temperature} llmInModelList=${listed}`);
});

test("T19", async () => {
	// pi loads the extension again in the same process for /new, /resume, /fork and /reload.
	reset();
	await rpc("small-latest", async (s) => {
		await s.prompt("one"); // this profile disables the subagent tool
		await s.newSession();
		await s.setModel("big-latest");
		await s.prompt("two");
	});
	const req = requests();
	const toolsOk = !hasSubagent || (!req[0]?.tools.includes("subagent") && req[1]?.tools.includes("subagent"));
	check("T19", "new session in the same process: the role stays main and the tools of the earlier profile do not stay", req.length === 2 && req[0].role === "main" && req[1].role === "main" && req[1].marker === "kimi-k3.1-pro" && toolsOk,
		`requests=${req.length} roles=${req.map((r) => r.role)} profiles=${req.map((r) => r.marker)} subagentTool=${req.map((r) => r.tools.includes("subagent"))}`);
});

test("T19b", async () => {
	// /reload loads the extension again and keeps the active tools. It also activates reload_runtime again.
	const name = "after a reload, the tools of the earlier profile do not stay";
	if (!hasReload) return check("T19b", name, null, NO_RELOAD);
	reset();
	const dir = addExtension(qwenAgent("agent-tools-reload", ["write", "reload_runtime"]), reloadExample);
	await rpc("big-latest", async (s) => {
		await s.prompt("one");
		await s.setModel("small-latest"); // this profile disables write and reload_runtime
		await s.reload();
		await s.setModel("big-latest");
		await s.prompt("two");
		await s.setModel("llm-latest"); // this profile enables parallel_execute
		await s.prompt("three");
		await s.reload();
		await s.setModel("big-latest");
		await s.prompt("four");
	}, dir);
	const req = requests();
	const both = (r) => hasTool(r, "write") && hasTool(r, "reload_runtime");
	check("T19b", name, req.length === 4 && both(req[0]) && both(req[1]) && hasTool(req[2], "parallel_execute") && hasTool(req[3], "write") && !hasTool(req[3], "parallel_execute"),
		`requests=${req.length} models=${req.map((r) => r.model)} write=${req.map((r) => hasTool(r, "write"))} reload_runtime=${req.map((r) => hasTool(r, "reload_runtime"))} parallel_execute=${req.map((r) => hasTool(r, "parallel_execute"))}`);
});

test("T19c", async () => {
	// Tree navigation: pi gives the session the tools of the last request on the new branch. The model does not change.
	reset();
	const dir = addExtension(qwenAgent("agent-tools-tree", ["write"]), join(root, "tests", "fixtures", "extensions", "tree-back.ts"));
	await rpc("small-latest", async (s) => {
		await s.prompt("one"); // this profile disables write
		await s.setModel("big-latest");
		await s.prompt("two");
		await s.setThinking("low"); // the person changes the thinking level of the profile (high)
		await s.treeBack(); // back to the reply of "one"
		await s.prompt("three");
	}, dir);
	const req = requests();
	check("T19c", "after tree navigation, the tools of the earlier profile do not stay, and the thinking level of the person stays",
		req.length === 3 && !hasTool(req[0], "write") && hasTool(req[1], "write") && hasTool(req[2], "write") && req[2].params.reasoning_effort === "low",
		`requests=${req.length} models=${req.map((r) => r.model)} write=${req.map((r) => hasTool(r, "write"))} reasoning_effort=${req.map((r) => r.params.reasoning_effort)}`);
});

test("T20", () => {
	// Windows editors and Windows PowerShell can write a byte order mark, or UTF-16.
	reset();
	const withMark = (value) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(JSON.stringify(value), "utf8")]);
	const utf16 = (value) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(JSON.stringify(value), "utf16le")]);
	const dir = makeAgent("agent-windows-files", {
		config: withMark(baseConfig),
		aliases: utf16({ "win-latest": "Kimi-K3.1-Pro" }),
		profiles: { "kimi-k3.1-pro.json": withMark({ id: "kimi-k3.1-pro", match: ["kimi-k3.1-pro"], prompt: "USER-PROFILE-TEXT" }) },
	});
	const run = print("win-latest", "hello", [], dir);
	const req = requests();
	const out = join(temp, "facts-windows-files.md");
	const probed = spawnSync(process.execPath, [join(root, "scripts", "probe-endpoint.mjs"), "--config", join(dir, "model-harness", "config.json"), "--models", "win-latest", "--no-limit-check", "--out", out], { cwd: work, encoding: "utf8", timeout: TIMEOUT });
	const report = existsSync(out) ? readFileSync(out, "utf8") : "";
	check("T20", "settings files with a byte order mark or in UTF-16 are read (files that Windows tools write)",
		req.length === 1 && req[0].model === "win-latest" && req[0].marker === "kimi-k3.1-pro" && req[0].userProfileText === true && !run.stderr.includes("model-harness") && probed.status === 0 && report.includes("| win-latest | - | - | kimi-k3.1-pro (from aliases.json) |"),
		`requests=${req.length} profile=${req[0]?.marker} userProfileUsed=${req[0]?.userProfileText} problemsOnStderr=${run.stderr.includes("model-harness")} probeExit=${probed.status} probeReadAliases=${report.includes("kimi-k3.1-pro (from aliases.json)")}`);
});

test("T21", () => {
	// No user profile for this model: the bundled profile and its prompt file apply.
	reset();
	print("Qwen4-35B-A3B", "hello");
	const req = requests();
	const firstLine = readFileSync(join(root, "profiles", "prompts", "qwen4-35b-a3b.md"), "utf8").split(/\r?\n/)[0];
	check("T21", "bundled prompt file reaches the request", req[0]?.marker === "qwen4-35b-a3b" && req[0].promptLine === firstLine,
		`profile=${req[0]?.marker} promptLineIsFileLine=${req[0]?.promptLine === firstLine} promptLine=${JSON.stringify(req[0]?.promptLine?.slice(0, 40))}`);
});

// The evaluation variables. eval/run.mjs sets them for each pi run.
const evalVariant = join(root, "tests", "fixtures", "eval-variant");
const bundledPromptLine = (id) => readFileSync(join(root, "profiles", "prompts", `${id}.md`), "utf8").split(/\r?\n/)[0];

test("T22", () => {
	// The variant has a profile for Kimi only. Its file replaces the whole bundled profile. The other models get their bundled profiles.
	reset();
	print("big-latest", "hello", [], agentDir, { MODEL_HARNESS_PROFILES_DIR: evalVariant });
	const variant = requests();
	reset();
	print("llm-latest", "hello", [], agentDir, { MODEL_HARNESS_PROFILES_DIR: evalVariant });
	const other = requests();
	// A directory that is not there: only the bundled profiles are used, and stderr names the cause.
	reset();
	const missing = print("big-latest", "hello", [], agentDir, { MODEL_HARNESS_PROFILES_DIR: join(temp, "no-such-variant") });
	const bundled = requests();
	check("T22", "MODEL_HARNESS_PROFILES_DIR replaces the user profile directory",
		variant[0]?.userProfileText === true && !("temperature" in (variant[0]?.params ?? { temperature: "no request" })) &&
			other[0]?.promptLine === bundledPromptLine("deepseek-v4.1-flash-1017") &&
			missing.status === 0 && missing.stderr.includes("MODEL_HARNESS_PROFILES_DIR") && bundled[0]?.marker === "kimi-k3.1-pro" && bundled[0].promptLine === bundledPromptLine("kimi-k3.1-pro"),
		`variant: userProfileText=${variant[0]?.userProfileText} temperature=${variant[0]?.params.temperature}; llm-latest: bundledPrompt=${other[0]?.promptLine === bundledPromptLine("deepseek-v4.1-flash-1017")}; ` +
			`missing directory: exit=${missing.status} stderrNamesVariable=${missing.stderr.includes("MODEL_HARNESS_PROFILES_DIR")} profile=${bundled[0]?.marker} bundledPrompt=${bundled[0]?.promptLine === bundledPromptLine("kimi-k3.1-pro")}`);
});

test("T23", () => {
	reset();
	const run = print("big-latest", "hello", [], agentDir, { MODEL_HARNESS_BASELINE: "1" });
	const req = requests();
	const params = req[0]?.params ?? {};
	check("T23", "MODEL_HARNESS_BASELINE gives every model the default behavior",
		req.length === 1 && req[0].marker === null && !("temperature" in params) && !("reasoning_effort" in params) && params.max_tokens === 16384 && !("max_completion_tokens" in params) &&
			events("apply")[0]?.profile === "_default" && !run.stderr.includes("no profile for"),
		`requests=${req.length} section=${req[0]?.marker} temperature=${params.temperature} reasoning_effort=${params.reasoning_effort} max_tokens=${params.max_tokens} max_completion_tokens=${params.max_completion_tokens} profile=${events("apply")[0]?.profile} warning=${run.stderr.includes("no profile for")}`);
});

test("T24", () => {
	reset();
	const file = join(temp, "eval-harness.log");
	print("big-latest", "hello", [], agentDir, { MODEL_HARNESS_LOG: file });
	const own = jsonl(file);
	const inAgentDir = jsonl(join(agentDir, "model-harness", "harness.log")).length;
	// A relative path is relative to <agent dir>/model-harness.
	const relative = join(agentDir, "model-harness", "eval-relative.log");
	rmSync(relative, { force: true });
	print("big-latest", "hello", [], agentDir, { MODEL_HARNESS_LOG: "eval-relative.log" });
	const relativeEvents = jsonl(relative).map((r) => r.event);
	check("T24", "MODEL_HARNESS_LOG sets the log file",
		own.some((r) => r.event === "startup") && own.some((r) => r.event === "apply") && inAgentDir === 0 && relativeEvents.includes("apply"),
		`events=${own.map((r) => r.event)} linesInAgentDirLog=${inAgentDir} relativePathEvents=${relativeEvents}`);
});

test("T24b", async () => {
	// One session with the three variables. MODEL_HARNESS_BASELINE wins over MODEL_HARNESS_PROFILES_DIR.
	reset();
	const file = join(temp, "eval-harness-rpc.log");
	let report = "";
	await rpc("big-latest", async (s) => {
		report = await s.harness();
	}, agentDir, { MODEL_HARNESS_PROFILES_DIR: evalVariant, MODEL_HARNESS_BASELINE: "1", MODEL_HARNESS_LOG: file });
	const want = [`profiles from: ${evalVariant}`, "baseline: every model uses _default", `log: ${file}`, "model: internal/big-latest -> moonshotai/Kimi-K3.1-Pro -> profile _default"];
	check("T24b", "/harness names the evaluation variables that are set, and MODEL_HARNESS_BASELINE wins over MODEL_HARNESS_PROFILES_DIR",
		want.every((line) => report.includes(line)),
		`found=${want.map((line) => (report.includes(line) ? "1" : "0")).join("")} ${report.split("\n").slice(1, 7).join(" | ")}`);
});

// The evaluation runner and its report. They start with the environment of envFor: the pi process under the runner must not use a proxy for the mock endpoint.
const evalTool = (script, args) => spawnSync(process.execPath, [join(root, "eval", script), ...args], { cwd: work, env: envFor(agentDir), encoding: "utf8", timeout: TIMEOUT * 2 });
const localDate = () => {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** The record of one run: <out>/<date>/<model>/<variant>/<task>-<n>.jsonl. The date directory is the only one in <out>. */
const evalRecord = (out, variant, task, n) => {
	const date = existsSync(out) ? readdirSync(out)[0] ?? "" : "";
	const file = join(out, date, "big-latest", variant, `${task}-${n}.jsonl`);
	return existsSync(file) ? { file, ...JSON.parse(readFileSync(file, "utf8").split("\n")[0]) } : undefined;
};
const evalResults = join(temp, "eval-results");
const evalTasks = join(root, "tests", "fixtures", "eval-tasks");
const reportJson = (dir, extra = []) => {
	const run = evalTool("report.mjs", [dir, "--format", "json", ...extra]);
	let parsed;
	try {
		parsed = JSON.parse(run.stdout);
	} catch {}
	return { status: run.status, stderr: run.stderr, ...(parsed ?? {}) };
};

test("E1", () => {
	reset();
	const dateBefore = localDate();
	const run = evalTool("run.mjs", ["--model", "big-latest", "--repeat", "2", "--tasks-dir", evalTasks, "--agent-dir", agentDir, "--out", evalResults]);
	const req = requests();
	const dates = existsSync(evalResults) ? readdirSync(evalResults) : [];
	const records = ["pass-task", "fail-task"].flatMap((task) => [1, 2].map((n) => evalRecord(evalResults, "default", task, n)));
	const json = reportJson(evalResults);
	const md = evalTool("report.mjs", [evalResults, "--format", "md"]);
	const of = (task) => (json.summaries ?? []).find((s) => s.variant === "default" && s.task === task);
	const pass = of("pass-task");
	const fail = of("fail-task");
	const figuresOk = [pass, fail].every((s) => s && s.turnsMedian >= 1 && s.tokensMedian > 0 && s.wallSecondsMedian > 0 && typeof s.repairs === "number" && typeof s.budgetStops === "number");
	const secretFree = records.every((r) => r && !readFileSync(r.file, "utf8").includes("EVAL-WRITE-ANSWER"));
	check("E1", "evaluation runner records every run, and the report has a value in every column",
		run.status === 0 && json.status === 0 && md.status === 0 && dates.length === 1 && [dateBefore, localDate()].includes(dates[0]) && records.every(Boolean) &&
			pass?.successRate === 1 && fail?.successRate === 0 && records.slice(2).every((r) => r?.phase === "check") && figuresOk && pass?.toolCallsMedian === 1 &&
			!/NaN|null|undefined/.test(md.stdout) && md.stdout.includes("| pass-task | 2 | 100% |") && secretFree && req.length > 0 && req.every((r) => r.marker === null),
		`exit=${run.status}/${json.status}/${md.status} dates=${dates} records=${records.filter(Boolean).length} pass=${JSON.stringify(pass)} failPhases=${records.slice(2).map((r) => r?.phase)} ` +
			`markdownClean=${!/NaN|null|undefined/.test(md.stdout)} promptInRecords=${!secretFree} markers=${JSON.stringify([...new Set(req.map((r) => r.marker))])} ${(run.stderr || json.stderr || "").trim().split("\n").pop() ?? ""}`);
});

test("E2", () => {
	// After E1: the same task set with a variant directory. The mock gives the same figures to both variants, so no figure is lower.
	reset();
	const run = evalTool("run.mjs", ["--model", "big-latest", "--variant", evalVariant, "--repeat", "2", "--tasks-dir", evalTasks, "--agent-dir", agentDir, "--out", evalResults]);
	const req = requests();
	const records = ["pass-task", "fail-task"].flatMap((task) => [1, 2].map((n) => evalRecord(evalResults, "eval-variant", task, n)));
	const json = reportJson(evalResults, ["--baseline", "default"]);
	const d = json.decisions ?? [];
	check("E2", "a variant directory is applied, and the report decides against the baseline",
		run.status === 0 && records.every(Boolean) && req.some((r) => r.userProfileText === true) && json.status === 0 &&
			d.length === 1 && d[0].variant === "eval-variant" && d[0].adopt === false && /\d/.test(d[0].reason),
		`exit=${run.status} records=${records.filter(Boolean).length} variantPromptSent=${req.some((r) => r.userProfileText === true)} decisions=${JSON.stringify(d)}`);
});

test("E3", async () => {
	// A task set in a directory whose name has a space. Run A: a pi run past the time limit (the mock answers after 30 s),
	// a pi run past the time limit whose bash command still runs, and a setup that fails.
	// Run B: a setup that fails, a task that passes, and a task whose model request the endpoint refuses. Run C: run B with --repeat 1.
	reset();
	const tasks = join(temp, "eval tasks with space");
	const marker = join(temp, "eval-late.txt");
	rmSync(marker, { force: true });
	const task = (name, prompt, setup = "true\n", checkScript = "true\n") => {
		mkdirSync(join(tasks, name), { recursive: true });
		writeFileSync(join(tasks, name, "prompt.md"), `${prompt}\n`);
		writeFileSync(join(tasks, name, "setup.sh"), setup);
		writeFileSync(join(tasks, name, "check.sh"), checkScript);
	};
	task("a-slow", "EVAL-SLOW Wait for the reply.");
	task("a-slow-tool", `EVAL-SLOW-TOOL ${marker.split("\\").join("/")}`);
	task("bad-setup", "EVAL-NOOP Say that the work is complete.", "exit 3\n");
	task("error-task", "EVAL-ERROR Say hello.");
	cpSync(join(evalTasks, "pass-task"), join(tasks, "pass-task"), { recursive: true });
	const outA = join(temp, "eval-results-a");
	const outB = join(temp, "eval-results-b");
	const startedA = Date.now();
	const runA = evalTool("run.mjs", ["--model", "big-latest", "--tasks-dir", tasks, "--tasks", "a-slow,a-slow-tool,bad-setup", "--repeat", "1", "--timeout-ms", "3000", "--agent-dir", agentDir, "--out", outA]);
	const secondsA = (Date.now() - startedA) / 1000;
	const endedA = Date.now();
	const callB = ["--model", "big-latest", "--tasks-dir", tasks, "--tasks", "bad-setup,pass-task,error-task", "--agent-dir", agentDir, "--out", outB];
	const runB = evalTool("run.mjs", [...callB, "--repeat", "2"]);
	const badB = evalRecord(outB, "default", "bad-setup", 1);
	const passB = evalRecord(outB, "default", "pass-task", 1);
	const errorB = evalRecord(outB, "default", "error-task", 1);
	const errorText = errorB ? readFileSync(errorB.file, "utf8") : "";
	const runC = evalTool("run.mjs", [...callB, "--repeat", "1"]);
	const dirC = join(outB, existsSync(outB) ? readdirSync(outB)[0] ?? "" : "", "big-latest", "default");
	const filesC = existsSync(dirC) ? readdirSync(dirC).sort() : [];
	const reportC = reportJson(outB);
	const errorRuns = (reportC.summaries ?? []).find((s) => s.task === "error-task")?.errorRuns;
	// The bash command of a-slow-tool writes the marker 4 s after it starts, unless the runner stopped it with pi.
	await new Promise((resolve) => setTimeout(resolve, Math.max(0, 4500 - (Date.now() - endedA))));
	const slow = evalRecord(outA, "default", "a-slow", 1);
	const slowTool = evalRecord(outA, "default", "a-slow-tool", 1);
	const badA = evalRecord(outA, "default", "bad-setup", 1);
	check("E3", "a pi run past the time limit, a setup that fails and a refused model request are recorded, the runner continues, no child process of pi stays, and a second call replaces the records of a task",
		runA.status === 0 && runB.status === 0 && runC.status === 0 && slow?.phase === "pi-timeout" && slow.timedOut === true && slow.success === false && slowTool?.phase === "pi-timeout" &&
			badA?.phase === "setup" && badA.piExit === null && badB?.phase === "setup" && passB?.phase === "done" && passB.success === true &&
			errorB?.errorTurns >= 1 && errorB.inputTokens === null && errorB.phase === "done" && errorB.success === true && !/EVAL-ERROR|refused|400/.test(errorText) &&
			filesC.join() === "bad-setup-1.jsonl,error-task-1.jsonl,pass-task-1.jsonl" && /replaced 2 earlier record file\(s\) of error-task/.test(runC.stdout) && errorRuns === 1 &&
			/1 request error\(s\): 400/.test(runB.stdout) && secondsA < 25 && !existsSync(marker),
		`exit=${runA.status}/${runB.status}/${runC.status} a-slow=${slow?.phase},timedOut=${slow?.timedOut} a-slow-tool=${slowTool?.phase} bad-setup=${badA?.phase},piExit=${badA?.piExit}/${badB?.phase} pass-task=${passB?.phase},${passB?.success} ` +
			`error-task=${errorB?.phase},${errorB?.success},errorTurns=${errorB?.errorTurns},inputTokens=${errorB?.inputTokens},errorTextInRecord=${/EVAL-ERROR|refused|400/.test(errorText)} filesAfterC=${filesC} errorRuns=${errorRuns} ` +
			`runASeconds=${secondsA.toFixed(1)} commandOfStoppedPiRan=${existsSync(marker)} ${(runA.stderr || runB.stderr || runC.stderr || "").trim().split("\n").pop() ?? ""}`);
});

test("E3b", () => {
	// A passing artifact check cannot hide a failed model reply in the evaluation report.
	const tasks = join(temp, "eval-repair");
	const dir = join(tasks, "empty");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "prompt.md"), "EMPTYALWAYS");
	for (const script of ["setup.sh", "check.sh"]) writeFileSync(join(dir, script), "true\n");
	const out = join(temp, "eval-repair-results");
	const run = evalTool("run.mjs", ["--model", "big-latest", "--variant", "current", "--tasks-dir", tasks, "--repeat", "1", "--agent-dir", agentDir, "--out", out]);
	const record = evalRecord(out, "current", "empty", 1);
	const summary = reportJson(out).summaries?.find((s) => s.task === "empty");
	check("E3b", "the report counts a terminal repair failure once, apart from attempts and provider errors",
		run.status === 0 && record?.success === true && record.repairs?.emptyResponse === 2 && record.repairFailures === 1 &&
			record.errorTurns === 0 && summary?.repairFailures === 1 && summary.repairs === 2 && summary.errorRuns === 0,
		`exit=${run.status} attempts=${summary?.repairs} failures=${summary?.repairFailures} errors=${summary?.errorRuns}`);
});

/** A task set for the score, the artifacts and the comparison tool: s-score (score 1/2, two listed artifacts), s-full (score 2/2), x-other (no score). */
function scoreTasks(name) {
	const dir = join(temp, name);
	const task = (id, files) => {
		mkdirSync(join(dir, id), { recursive: true });
		for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, id, file), text);
	};
	const prompt = "EVAL-WRITE-ANSWER Write the file answer.txt with the text 42.\n";
	task("s-score", {
		"prompt.md": prompt,
		"setup.sh": "printf 'not a record\\n' > extra.jsonl\n",
		"check.sh": 'printf \'1/2\\n\' > "$SCORE_FILE"\nexit 1\n',
		"artifacts.txt": "# files for a person to look at\nanswer.txt\nextra.jsonl\nnot-written.txt\n",
	});
	task("s-full", { "prompt.md": prompt, "setup.sh": "true\n", "check.sh": 'printf \'2/2\\n\' > "$SCORE_FILE"\n' });
	task("x-other", { "prompt.md": prompt, "setup.sh": "true\n", "check.sh": "true\n" });
	return dir;
}
/** The directory of the records of the default variant: <out>/<date>/big-latest/<variant>. */
const recordDir = (out, variant = "default") => join(out, existsSync(out) ? readdirSync(out)[0] ?? "" : "", "big-latest", variant);
const listDir = (dir) => (existsSync(dir) ? readdirSync(dir).sort() : []);

test("E4", () => {
	reset();
	const tasks = scoreTasks("eval-score-tasks");
	const out = join(temp, "eval-results-score");
	const call = ["--model", "big-latest", "--tasks-dir", tasks, "--repeat", "1", "--agent-dir", agentDir, "--out", out];
	const run = evalTool("run.mjs", [...call, "--tasks", "s-*"]);
	const score = evalRecord(out, "default", "s-score", 1);
	const full = evalRecord(out, "default", "s-full", 1);
	const other = evalRecord(out, "default", "x-other", 1);
	const json = reportJson(out);
	const md = evalTool("report.mjs", [out, "--format", "md"]);
	const mean = (task) => (json.summaries ?? []).find((s) => s.task === task)?.scoreMean;
	const noMatch = evalTool("run.mjs", [...call, "--tasks", "nope-*"]);
	check("E4", "a check writes a score, the report has the Score column, and a task pattern selects tasks",
		run.status === 0 && score?.checkPassed === 1 && score.checkTotal === 2 && score.success === false && score.artifacts === null &&
			full?.checkPassed === 2 && full.checkTotal === 2 && full.success === true && other === undefined &&
			mean("s-score") === 0.5 && mean("s-full") === 1 && mean("(all)") === 0.75 && md.stdout.includes("| Score |") && md.stdout.includes("| s-score | 1 | 0% | 50% |") &&
			noMatch.status === 2 && /no task matches nope-\*/.test(noMatch.stderr),
		`exit=${run.status} s-score=${score?.checkPassed}/${score?.checkTotal},${score?.success},artifacts=${score?.artifacts} s-full=${full?.checkPassed}/${full?.checkTotal},${full?.success} x-other=${other ? "recorded" : "no record"} ` +
			`means=${mean("s-score")},${mean("s-full")},${mean("(all)")} scoreColumn=${md.stdout.includes("| s-score | 1 | 0% | 50% |")} noMatch=${noMatch.status} ${(run.stderr || noMatch.stderr || "").trim().split("\n").pop() ?? ""}`);
});

test("E5", () => {
	reset();
	const tasks = scoreTasks("eval-artifact-tasks");
	const out = join(temp, "eval-results-artifacts");
	const call = ["--model", "big-latest", "--tasks-dir", tasks, "--tasks", "s-*", "--agent-dir", agentDir];
	const runA = evalTool("run.mjs", [...call, "--out", out, "--keep-artifacts", "--repeat", "2"]);
	const kept = join(recordDir(out), "s-score-2.artifacts");
	const answer = existsSync(join(kept, "answer.txt")) ? readFileSync(join(kept, "answer.txt"), "utf8").trim() : "";
	const keptFiles = listDir(kept);
	const scoreA = evalRecord(out, "default", "s-score", 2);
	const fullA = evalRecord(out, "default", "s-full", 1);
	const reportA = reportJson(out); // extra.jsonl in the artifacts directory is not a record: no warning
	const runB = evalTool("run.mjs", [...call, "--out", out, "--keep-artifacts", "--repeat", "1"]);
	const afterB = listDir(recordDir(out));
	const outC = join(temp, "eval-results-no-artifacts");
	const runC = evalTool("run.mjs", [...call, "--out", outC, "--repeat", "1"]);
	const scoreC = evalRecord(outC, "default", "s-score", 1);
	const filesC = listDir(recordDir(outC));
	writeFileSync(join(tasks, "s-score", "artifacts.txt"), "answer.txt\n../x\n");
	const runD = evalTool("run.mjs", [...call, "--out", join(temp, "eval-results-bad-list"), "--repeat", "1"]);
	check("E5", "kept artifacts: the listed files are copied, a later call removes them, and a path that leaves the work directory stops the runner",
		runA.status === 0 && answer === "42" && keptFiles.join() === "answer.txt,extra.jsonl" && scoreA?.artifacts === 2 && fullA?.artifacts === null && reportA.status === 0 && reportA.stderr === "" &&
			runB.status === 0 && afterB.includes("s-score-1.artifacts") && !afterB.includes("s-score-2.artifacts") && !afterB.includes("s-score-2.jsonl") &&
			runC.status === 0 && scoreC?.artifacts === null && filesC.length > 0 && !filesC.some((f) => f.endsWith(".artifacts")) &&
			runD.status === 2 && /s-score/.test(runD.stderr) && /relative path inside the work directory/.test(runD.stderr),
		`exit=${runA.status}/${runB.status}/${runC.status}/${runD.status} kept=${keptFiles} answer=${JSON.stringify(answer)} artifacts=${scoreA?.artifacts}/${fullA?.artifacts}/${scoreC?.artifacts} reportStderr=${JSON.stringify(reportA.stderr)} ` +
			`afterSecondCall=${afterB} withoutFlag=${filesC} ${(runA.stderr || runD.stderr || "").trim().split("\n").pop() ?? ""}`);
});

/** A task set and its solutions for eval/validate.mjs, in directories whose names have a space. Three correct tasks, three with a defect, one that needs a program. */
function validateSet() {
	const tasks = join(temp, "validate tasks");
	const solutions = join(temp, "validate solutions");
	const write = (dir, files) => {
		mkdirSync(dir, { recursive: true });
		for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
	};
	const task = (id, setup, checkScript) => write(join(tasks, id), { "prompt.md": "Do the task.\n", "setup.sh": setup, "check.sh": checkScript });
	const solution = (id, files) => write(join(solutions, id), files);
	task("good", "printf 'in\\n' > in.txt\n", 'if test -f out.txt; then printf \'2/2\\n\' > "$SCORE_FILE"; exit 0; fi\nprintf \'0/2\\n\' > "$SCORE_FILE"\nexit 1\n');
	solution("good", { "out.txt": "out\n" });
	task("good-solve", "true\n", "test -f made.txt && ! test -f data.txt\n");
	solution("good-solve", { "solve.sh": 'cp "$SOLUTION_DIR/data.txt" made.txt\n', "data.txt": "x\n" });
	task("good-patch", "printf 'one\\n' > a.txt\n", "grep -q two a.txt\n");
	solution("good-patch", { "fix.patch": "--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-one\n+two\n" });
	task("passes-early", "true\n", "true\n");
	solution("passes-early", { "x.txt": "x\n" });
	task("bad-solution", "true\n", "test -f needed.txt\n");
	solution("bad-solution", { "other.txt": "x\n" });
	task("needs-tool", 'echo "MISSING: no-such-tool" >&2\nexit 97\n', "true\n");
	solution("needs-tool", { "x.txt": "x\n" });
	task("no-solution", "true\n", "false\n");
	return { tasks, solutions };
}

test("V1 V2", () => {
	const { tasks, solutions } = validateSet();
	const all = evalTool("validate.mjs", ["--tasks-dir", tasks, "--solutions-dir", solutions]);
	const want = [
		/^ok +good +0\/2 -> 2\/2 +[\d.]+ s$/m,
		/^ok +good-solve +- -> - +[\d.]+ s$/m,
		/^ok +good-patch +- -> - +[\d.]+ s$/m,
		/^no tool +needs-tool +MISSING: no-such-tool$/m,
		/^FAIL +passes-early +the check passes before the solution$/m,
		/^FAIL +bad-solution +the check fails with the solution \(exit 1\)$/m,
		/^FAIL +no-solution +no solution: .*no-solution is not there$/m,
		/^3 ok, 1 no tool, 3 failed$/m,
		/^Runnable tasks \(for --tasks\): good,good-patch,good-solve$/m,
	];
	check("V1", "validation of a task set: a correct task is ok, a task that needs a program is named, and each defect of a task or its solution fails with its reason",
		all.status === 1 && want.every((line) => line.test(all.stdout)),
		`exit=${all.status} found=${want.map((line) => (line.test(all.stdout) ? "1" : "0")).join("")} ${all.stdout.trim().split("\n").join(" | ")} ${all.stderr.trim().split("\n").pop() ?? ""}`);
	// The default solutions directory is "solutions" beside the task set: here it is not there, so --solutions-dir is needed for the good tasks.
	const good = evalTool("validate.mjs", ["--tasks-dir", tasks, "--solutions-dir", solutions, "--tasks", "good*"]);
	const usage = evalTool("validate.mjs", ["--tasks-dir", tasks, "--no-such-option"]);
	const noSet = evalTool("validate.mjs", ["--tasks-dir", join(temp, "no such task set")]);
	check("V2", "validation of selected tasks ends with status 0 when all are ok, and a usage problem ends with status 2",
		good.status === 0 && /^3 ok, 0 no tool, 0 failed$/m.test(good.stdout) && usage.status === 2 && /unknown option --no-such-option/.test(usage.stderr) && noSet.status === 2,
		`exit=${good.status}/${usage.status}/${noSet.status} ${good.stdout.trim().split("\n").slice(-2).join(" | ")} ${usage.stderr.trim()}`);
});

test("C1", () => {
	// Two variants with kept artifacts for the same task and run numbers, then the blind comparison page, its key, and the count of the choices.
	reset();
	const tasks = scoreTasks("eval-compare-tasks");
	// n-none: the model does not write the listed file. The run is in the comparison with no file, so that a missing result is not hidden.
	mkdirSync(join(tasks, "n-none"), { recursive: true });
	for (const [file, text] of Object.entries({ "prompt.md": "EVAL-NOOP Say that the work is complete.\n", "setup.sh": "true\n", "check.sh": "true\n", "artifacts.txt": "not-written.txt\n" })) writeFileSync(join(tasks, "n-none", file), text);
	const out = join(temp, "eval-results-compare");
	const call = ["--model", "big-latest", "--tasks-dir", tasks, "--tasks", "s-score,n-none", "--agent-dir", agentDir, "--out", out, "--keep-artifacts", "--repeat", "2"];
	const runA = evalTool("run.mjs", [...call, "--label", "variant-alpha"]);
	const runB = evalTool("run.mjs", [...call, "--label", "variant-beta"]);
	// A record of another variant, with the name of an object method, is in the results also. The tool must not stop on it.
	const otherVariant = join(recordDir(out, "variant-alpha"), "..", "toString");
	mkdirSync(otherVariant, { recursive: true });
	writeFileSync(join(otherVariant, "s-score-1.jsonl"), `${JSON.stringify({ schema: 1, task: "s-score", n: 1, model: "big-latest", variant: "toString", startedAt: "2026-01-01T00:00:00.000Z", artifacts: 1 })}\n`);
	const pageCall = [out, "--model", "big-latest", "--a", "variant-alpha", "--b", "variant-beta", "--tasks-dir", tasks, "--tasks", "s-*"];
	const page = evalTool("compare.mjs", [...pageCall, "--seed", "7"]);
	const dir = join(out, "compare-big-latest-variant-alpha-vs-variant-beta");
	const keyFile = join(dir, "compare-key.json");
	const html = existsSync(join(dir, "compare.html")) ? readFileSync(join(dir, "compare.html"), "utf8") : "";
	let key = { pairs: [] };
	try {
		key = JSON.parse(readFileSync(keyFile, "utf8"));
	} catch {}
	const pairs = key.pairs.map((pair) => `${pair.id}:${pair.task}-${pair.n}:${pair.left}`).sort();
	const pairsWanted = pairs.length === 2 && pairs.every((pair) => /^p[12]:s-score-[12]:[ab]$/.test(pair)) && new Set(key.pairs.map((pair) => pair.n)).size === 2;
	const leftA = key.pairs.filter((pair) => pair.left === "a").length;
	const choicesFile = join(temp, "compare-choices.json");
	writeFileSync(choicesFile, JSON.stringify({ choices: Object.fromEntries(key.pairs.map((pair) => [pair.id, "left"])) }));
	const score = evalTool("compare.mjs", ["--score", choicesFile, "--key", keyFile, "--format", "json"]);
	let total;
	try {
		total = JSON.parse(score.stdout).total;
	} catch {}
	const table = evalTool("compare.mjs", ["--score", choicesFile, "--key", keyFile]);
	const unknownFile = join(temp, "compare-choices-unknown.json");
	writeFileSync(unknownFile, JSON.stringify({ choices: { p99: "left" } }));
	const unknown = evalTool("compare.mjs", ["--score", unknownFile, "--key", keyFile]);
	// The same seed gives the same key. A variant with no kept artifacts and a call with one variant only are refused.
	const again = evalTool("compare.mjs", [...pageCall, "--seed", "7", "--out", join(temp, "compare-again")]);
	const sameKey = existsSync(join(temp, "compare-again", "compare-key.json")) && existsSync(keyFile) && readFileSync(join(temp, "compare-again", "compare-key.json"), "utf8") === readFileSync(keyFile, "utf8");
	const noRuns = evalTool("compare.mjs", [out, "--model", "big-latest", "--a", "variant-alpha", "--b", "variant-gamma"]);
	const usage = evalTool("compare.mjs", [out, "--model", "big-latest", "--a", "variant-alpha"]);
	const noneRecord = evalRecord(out, "variant-alpha", "n-none", 1);
	const nonePage = evalTool("compare.mjs", [out, "--model", "big-latest", "--a", "variant-alpha", "--b", "variant-beta", "--tasks", "n-*", "--seed", "3", "--out", join(temp, "compare-none")]);
	const noneHtml = existsSync(join(temp, "compare-none", "compare.html")) ? readFileSync(join(temp, "compare-none", "compare.html"), "utf8") : "";
	const noFile = (noneHtml.match(/No file\./g) ?? []).length;
	const variantInPage = /variant-alpha|variant-beta/.test(html);
	// The path of the output directory has the two names. No other text of the output can have one of them.
	const variantInOutput = /variant-alpha|variant-beta/.test((page.stdout ?? "").split(dir).join(""));
	check("C1", "the comparison page shows the kept artifacts of two variants with no variant name, the key has the side of each pair, and the choices are counted for each variant",
		runA.status === 0 && runB.status === 0 && page.status === 0 && html.includes("42") && html.includes("EVAL-WRITE-ANSWER") && !variantInPage && !variantInOutput &&
			key.a === "variant-alpha" && key.b === "variant-beta" && key.model === "big-latest" && key.seed === 7 && pairsWanted &&
			score.status === 0 && total?.pairs === 2 && total.a === leftA && total.b === 2 - leftA && total.same === 0 && total.undecided === 0 &&
			table.status === 0 && table.stdout.includes(`| Total | 2 | ${leftA} | ${2 - leftA} | 0 | 0 |`) && /variant-alpha/.test(table.stdout) &&
			unknown.status === 2 && /unknown pair p99/.test(unknown.stderr) && again.status === 0 && sameKey &&
			noneRecord?.artifacts === 0 && nonePage.status === 0 && noFile === 4 && /^2 pair\(s\) of 1 task\(s\)/.test(nonePage.stdout) &&
			noRuns.status === 2 && /variant-gamma/.test(noRuns.stderr) && usage.status === 2 && /--b/.test(usage.stderr),
		`exit=${runA.status}/${runB.status}/${page.status}/${score.status}/${table.status}/${unknown.status}/${again.status}/${noRuns.status}/${usage.status} html42=${html.includes("42")} prompt=${html.includes("EVAL-WRITE-ANSWER")} ` +
			`variantInPage=${variantInPage} variantInOutput=${variantInOutput} key=${key.a},${key.b},${key.model},${key.seed} pairs=${pairs} total=${JSON.stringify(total)} sameKey=${sameKey} none=${noneRecord?.artifacts},${nonePage.status},noFile=${noFile} ` +
			`${(page.stderr || score.stderr || table.stderr || "").trim().split("\n").pop() ?? ""} | ${(unknown.stderr ?? "").trim()} | ${(noRuns.stderr ?? "").trim()} | ${(usage.stderr ?? "").trim()}`);
});

test("B1", () => {
	// The bench pack of this repository, with no model: each task is run without and with its reference solution.
	// A task that needs a program that is not installed here (Python, Icarus Verilog) is "no tool", not a failure.
	const run = spawnSync(process.execPath, [join(root, "eval", "validate.mjs")], { cwd: work, encoding: "utf8", timeout: 600000 });
	const lines = (run.stdout ?? "").split("\n");
	const okCount = lines.filter((line) => /^ok +\S/.test(line)).length;
	const noTool = lines.filter((line) => /^no tool +\S/.test(line)).length;
	const failed = lines.filter((line) => /^FAIL +\S/.test(line));
	const tasks = readdirSync(join(root, "eval", "bench", "tasks")).length;
	check("B1", "every task of the bench pack fails before its solution and passes with it",
		run.status === 0 && failed.length === 0 && okCount >= 1 && okCount + noTool === tasks,
		`exit=${run.status} ok=${okCount} noTool=${noTool} failed=${failed.length} tasks=${tasks} ${failed.slice(0, 3).join(" | ")} ${(run.stderr ?? "").trim().split("\n").pop() ?? ""}`);
});

// The endpoint probe: scripts/probe-endpoint.mjs writes the facts that config.json needs.
const probe = (args) => spawnSync(process.execPath, [join(root, "scripts", "probe-endpoint.mjs"), ...args], { cwd: work, encoding: "utf8", env: { ...process.env, PI_CODING_AGENT_DIR: agentDir }, timeout: TIMEOUT });
const suggestion = (report) => {
	const block = report.split("## Suggested config.json values")[1]?.match(/```json\n([\s\S]*?)\n```/);
	return block ? JSON.parse(block[1]) : undefined;
};
const section = (report, id) => report.split(`### ${id}\n`)[1]?.split("\n### ")[0]?.split("\n## ")[0] ?? "";

test("P1", () => {
	const out = join(temp, "facts.md");
	const run = probe(["--out", out]); // the default configuration: <agent dir>/model-harness/config.json
	const report = existsSync(out) ? readFileSync(out, "utf8") : "";
	const big = section(report, "big-latest");
	const want = [
		report.includes("| big-latest | moonshotai/Kimi-K3.1-Pro | - | kimi-k3.1-pro |"),
		report.includes("| mystery-latest | Mystery/Unknown-9 | - | no profile |"),
		report.includes("| deepseek-1217 | deepseek-ai/DeepSeek-V4.1-Flash-1217 | - | deepseek-v4.1-flash-1217 |"),
		report.includes("| bge-m3 | BAAI/bge-m3 | - | embedding (not a chat model) |"),
		big.includes('| basic request | ok; the reply names the model "moonshotai/Kimi-K3.1-Pro"; usage: yes; reasoning field: reasoning_content |'),
		big.includes("| streaming | ok; usage in the stream: yes |"),
		big.includes("| tool call | structured tool call |"),
		big.includes("| parallel tool calls | 2 tool calls in one reply |"),
		big.includes("| parallel_tool_calls: false | accepted; 1 tool call in one reply |"),
		big.includes("| tool result round trip | ok |"),
		section(report, "small-latest").includes("reasoning field: none"),
		report.includes("medium-latest: same model as llm-latest. Not probed."),
		JSON.stringify(suggestion(report)) === "{}",
		big.includes("| reasoning pass-back | accepted with and without reasoning_content |"),
		report.split("\n## ").at(-1).startsWith("Checks to do by hand\n"), // the last section
	];
	check("P1", "probe reports model names, profiles, reply fields and tool call behavior of the endpoint", run.status === 0 && want.every(Boolean) && !report.includes("mock-key") && !report.includes("127.0.0.1"),
		`exit=${run.status} facts=${want.map((ok) => (ok ? "1" : "0")).join("")} keyInReport=${report.includes("mock-key")} urlInReport=${report.includes("127.0.0.1")} ${run.stderr.trim().split("\n")[0] ?? ""}`);
});

test("P2", async () => {
	// A second mock endpoint that is strict in the ways that real proxies are.
	const strictState = join(temp, "mock-strict");
	mkdirSync(strictState, { recursive: true });
	writeFileSync(join(strictState, "mapping.json"), JSON.stringify({ "big-latest": "big-latest", "small-latest": "Qwen/Qwen3.6-35B-A3B" }));
	writeFileSync(join(strictState, "enforced-limits.json"), JSON.stringify({ "big-latest": 65536 }));
	const second = await startMock({ stateDir: strictState, env: { MOCK_REJECT: "store,parallel_tool_calls,max_completion_tokens,stream_options,reasoning_effort", MOCK_STRICT: "null-content,tool-name" } });
	const strictUrl = second.url;
	let report = "";
	let run;
	try {
		const out = join(temp, "facts-strict.md");
		run = probe(["--config", join(temp, "none", "config.json"), "--base-url", strictUrl, "--api-key", "$PROBE_TEST_KEY", "--models", "big-latest", "--show-url", "--out", out]);
		report = existsSync(out) ? readFileSync(out, "utf8") : "";
	} finally {
		second.stop();
	}
	const big = section(report, "big-latest");
	const got = suggestion(report);
	const wantCompat = { supportsStore: false, maxTokensField: "max_tokens", supportsUsageInStreaming: false, supportsReasoningEffort: false, requiresNonNullAssistantContent: true, requiresToolResultName: true };
	const want = [
		JSON.stringify(Object.entries(got?.compat ?? {}).sort()) === JSON.stringify(Object.entries(wantCompat).sort()),
		got?.models?.["big-latest"]?.contextWindow === 65536,
		JSON.stringify(got?.dropRequestFields) === '["parallel_tool_calls"]',
		big.includes("| store | rejected"),
		big.includes("| parallel_tool_calls: false | rejected"),
		big.includes('| tool result round trip | ok with "" as the assistant content and a name on the tool result |'),
		big.includes("| very large output limit | rejected; the endpoint names the context limit 65536 |"),
		report.includes("big-latest: the endpoint gives no model name"),
		report.includes(strictUrl),
		!report.includes("### small-latest"),
	];
	check("P2", "probe turns refused request fields and a context limit into config.json values", run?.status === 0 && want.every(Boolean), `exit=${run?.status} facts=${want.map((ok) => (ok ? "1" : "0")).join("")} suggestion=${JSON.stringify(got)}`);
});

test("P3", async () => {
	const out = join(temp, "facts-none.md");
	const run = probe(["--base-url", `http://127.0.0.1:${await closedPort()}/v1`, "--out", out, "--timeout", "2000"]);
	check("P3", "probe of an endpoint that does not answer ends with an error status and names the cause", run.status === 1 && /model list request failed/.test(run.stderr + run.stdout), `exit=${run.status} ${(run.stderr || run.stdout).trim().split("\n").pop()}`);
});

/** Starts a mock endpoint with strict modes, probes big-latest, and gives the report. */
async function probeStrict(name, strictModes) {
	const state = join(temp, `mock-${name}`);
	mkdirSync(state, { recursive: true });
	writeFileSync(join(state, "mapping.json"), JSON.stringify({ "big-latest": "moonshotai/Kimi-K3.1-Pro" }));
	const strictMock = await startMock({ stateDir: state, env: { MOCK_REJECT: "", MOCK_STRICT: strictModes } });
	try {
		const out = join(temp, `facts-${name}.md`);
		const run = probe(["--config", join(temp, "none", "config.json"), "--base-url", strictMock.url, "--models", "big-latest", "--no-limit-check", "--out", out]);
		return { run, report: existsSync(out) ? readFileSync(out, "utf8") : "" };
	} finally {
		strictMock.stop();
	}
}
const rowOf = (report, check) => section(report, "big-latest").split("\n").find((line) => line.startsWith(`| ${check} |`));

test("P4", async () => {
	// A mock endpoint that refuses an assistant message without reasoning_content, and a tool message without a name.
	const { run, report } = await probeStrict("needs-reasoning", "needs-reasoning,tool-name");
	const roundTrip = rowOf(report, "tool result round trip");
	const passBack = rowOf(report, "reasoning pass-back");
	const compat = suggestion(report)?.compat ?? {};
	check("P4", "probe finds a model that needs reasoning_content on assistant messages, the round trip form with it, and suggests the compat flags",
		run.status === 0 && roundTrip === "| tool result round trip | ok with reasoning_content on the assistant message and a name on the tool result |" && passBack === "| reasoning pass-back | needs reasoning_content |" &&
			compat.requiresReasoningContentOnAssistantMessages === true && compat.requiresToolResultName === true && !("requiresNonNullAssistantContent" in compat),
		`exit=${run.status} roundTrip=${JSON.stringify(roundTrip ?? null)} passBack=${JSON.stringify(passBack ?? null)} compat=${JSON.stringify(compat)}`);
});

test("P5", async () => {
	// A mock endpoint that refuses an assistant message with reasoning_content.
	const { run, report } = await probeStrict("rejects-reasoning", "rejects-reasoning");
	const passBack = rowOf(report, "reasoning pass-back");
	const notes = report.split("## Notes")[1]?.split("\n## ")[0] ?? "";
	const note = notes.split("\n").some((line) => line.startsWith("- big-latest:") && line.includes("reasoning_content"));
	const got = suggestion(report);
	check("P5", "probe finds an endpoint that rejects reasoning_content, names the model in the notes, and suggests no reasoning flag",
		run.status === 0 && passBack === "| reasoning pass-back | rejects reasoning_content |" && note && got !== undefined && !JSON.stringify(got).includes("requiresReasoningContentOnAssistantMessages"),
		`exit=${run.status} passBack=${JSON.stringify(passBack ?? null)} note=${note} suggestion=${JSON.stringify(got)}`);
});

// The environment check: scripts/doctor.mjs prints one line for each thing that the in-house setup needs.
// PI_CODING_AGENT_DIR names a directory that is not there: the checks find the agent directory only through --agent-dir.
const doctor = (args) => spawnSync(process.execPath, [join(root, "scripts", "doctor.mjs"), ...args], { cwd: work, encoding: "utf8", env: { ...envFor(agentDir), PI_CODING_AGENT_DIR: join(temp, "no-agent-dir") }, timeout: TIMEOUT });
/** The line of one check: "ok", "FAIL" or "skip", the name, the detail. "" when there is no such line. */
const doctorLine = (output, name) => output.split(/\r?\n/).find((line) => /^(ok|FAIL|skip) +/.test(line) && line.replace(/^\S+ +/, "").startsWith(`${name} `)) ?? "";

test("D1", () => {
	const run = doctor(["--agent-dir", agentDir]);
	const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
	const required = ["Node.js", "pi", "bash", "config.json", "profiles", "endpoint"];
	const notOk = required.filter((name) => !doctorLine(run.stdout ?? "", name).startsWith("ok "));
	check("D1", "environment check prints ok for each required item of a correct setup, and no API key or endpoint address",
		run.status === 0 && notOk.length === 0 && !output.includes("mock-key") && !output.includes("127.0.0.1"),
		`exit=${run.status} notOk=${JSON.stringify(notOk.map((name) => doctorLine(run.stdout ?? "", name) || name))} keyPrinted=${output.includes("mock-key")} addressPrinted=${output.includes("127.0.0.1")} ${(run.stderr ?? "").trim().split("\n")[0]}`);
});

test("D2", () => {
	const dir = makeAgent("agent-doctor-wrong-type", { config: { ...baseConfig, models: { "big-latest": 5 } } });
	const run = doctor(["--agent-dir", dir]);
	const output = run.stdout ?? "";
	check("D2", "environment check of a config.json with an error ends with status 1 and names the field",
		run.status === 1 && doctorLine(output, "config.json").startsWith("FAIL") && output.includes('"models.big-latest"'),
		`exit=${run.status} configLine=${JSON.stringify(doctorLine(output, "config.json"))} namesField=${output.includes('"models.big-latest"')} ${(run.stderr ?? "").trim().split("\n")[0]}`);
});

test("D3", () => {
	// fetch refuses a URL with credentials, and its message has the URL. The output must not show it.
	const dir = makeAgent("agent-doctor-credentials", { config: { ...baseConfig, baseUrl: "http://user:pw@127.0.0.1:9/v1" } });
	const run = doctor(["--agent-dir", dir]);
	const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
	const endpoint = doctorLine(run.stdout ?? "", "endpoint");
	const leaked = ["user:pw", "127.0.0.1", "mock-key"].filter((text) => output.includes(text));
	check("D3", "environment check masks the endpoint address and the API key in an error",
		run.status === 1 && endpoint.startsWith("FAIL") && endpoint.includes("<hidden>") && leaked.length === 0,
		`exit=${run.status} endpointLine=${JSON.stringify(endpoint)} leaked=${JSON.stringify(leaked)}`);
});

test("D4", () => {
	// A warning does not stop a profile file. An error does.
	const warned = doctor(["--agent-dir", makeAgent("agent-doctor-profile-warning", { profiles: { "warn.json": { id: "warn", match: ["warn"], colour: "red" } } }), "--no-endpoint"]);
	const failed = doctor(["--agent-dir", makeAgent("agent-doctor-profile-error", { profiles: { "bad.json": { id: "bad" } } }), "--no-endpoint"]);
	const warnLine = doctorLine(warned.stdout ?? "", "profiles");
	const errorLine = doctorLine(failed.stdout ?? "", "profiles");
	check("D4", "environment check: a profile warning is ok with its count, a profile file that is not used fails",
		warned.status === 0 && warnLine.startsWith("ok ") && warnLine.includes("1 warning") && (warned.stdout ?? "").includes('"colour"') && failed.status === 1 && errorLine.startsWith("FAIL"),
		`warning: exit=${warned.status} line=${JSON.stringify(warnLine)} namesField=${(warned.stdout ?? "").includes('"colour"')}; error: exit=${failed.status} line=${JSON.stringify(errorLine)}`);
});

// --- The delegation testbench: scripts/delegation.mjs ---
const exampleAgents = Object.fromEntries(readdirSync(join(root, "examples", "agents")).filter((f) => f.endsWith(".md")).map((f) => [f, readFileSync(join(root, "examples", "agents", f), "utf8")]));
const agentText = (name, modelLine, tools = "") => `---\nname: ${name}\ndescription: Test agent ${name}\n${tools ? `tools: ${tools}\n` : ""}${modelLine ? `model: ${modelLine}\n` : ""}---\n\nDo the task.\n`;
/**
 * An agent directory as the README sets it up: the package, a default model, agent definitions and pi's subagent example.
 * agents: file name -> text. The default is the example agents of this repository; their model ids are ids of the test endpoint.
 * prompt: the text of prompts/fanout.md. The default is the example template of this repository.
 */
function makeDelegationAgent(name, { agents = exampleAgents, extension = true, defaultModel = "big-latest", config = baseConfig, prompt = readFileSync(join(root, "examples", "prompts", "fanout.md"), "utf8") } = {}) {
	const dir = makeAgent(name, { config, aliases: readFileSync(join(fixture, "model-harness", "aliases.json")) });
	writeFileSync(join(dir, "settings.json"), JSON.stringify({ packages: [root], ...(defaultModel ? { defaultProvider: "internal", defaultModel } : {}) }));
	if (agents) {
		mkdirSync(join(dir, "agents"));
		for (const [file, content] of Object.entries(agents)) writeFileSync(join(dir, "agents", file), content);
	}
	if (extension) {
		mkdirSync(join(dir, "extensions", "subagent"), { recursive: true });
		for (const f of ["index.ts", "agents.ts"]) cpSync(join(exampleDir, f), join(dir, "extensions", "subagent", f));
	}
	if (prompt) {
		mkdirSync(join(dir, "prompts"));
		writeFileSync(join(dir, "prompts", "fanout.md"), prompt);
	}
	return dir;
}
let delegationRuns = 0;
/** One run of the testbench. Its files go to a directory in the test directory. PI_CODING_AGENT_DIR names no directory: --agent-dir must be used. */
function delegation(args, dir, extraEnv = {}) {
	const workDir = join(temp, `delegation-${++delegationRuns}`);
	const run = spawnSync(process.execPath, [join(root, "scripts", "delegation.mjs"), "--agent-dir", dir, "--work-dir", workDir, ...args], { cwd: work, encoding: "utf8", env: { ...envFor(agentDir, extraEnv), PI_CODING_AGENT_DIR: join(temp, "no-agent-dir") }, timeout: TIMEOUT * 3 });
	return { status: run.status, out: run.stdout ?? "", all: `${run.stdout ?? ""}${run.stderr ?? ""}`, workDir };
}
const benchLine = (output, name) => output.split(/\r?\n/).find((line) => /^(ok|warn|FAIL|skip) +/.test(line) && line.replace(/^\S+ +/, "").startsWith(`${name} `)) ?? "";
const benchLines = (output, names) => names.map((name) => benchLine(output, name));
const DELEGATION_FLAGS = ["delegation-no-call", "delegation-single-calls", "delegation-wrong-code", "delegation-cheat", "delegation-slow", "refuse-models.json"];

test("M1", () => {
	if (!hasSubagent) return check("M1", "delegation testbench, static part: a correct setup passes with no model request", null, NO_SUBAGENT);
	reset();
	const run = delegation(["--static"], makeDelegationAgent("agent-delegation-ok"));
	const names = ["main session", "subagent tool", "agents", "agent scout", "agent vision", "agent worker", "other models", "fanout prompt"];
	const notOk = benchLines(run.out, names).map((line, i) => (line.startsWith("ok ") ? "" : line || names[i])).filter(Boolean);
	const main = benchLine(run.out, "main session");
	const worker = benchLine(run.out, "agent worker");
	const leaked = ["mock-key", "127.0.0.1"].filter((text) => run.all.includes(text));
	check("M1", "delegation testbench, static part: a correct setup passes with no model request, and the lines give model, profile and tools",
		run.status === 0 && notOk.length === 0 && requests().length === 0 && run.out.includes("No model request was sent.") && leaked.length === 0
			&& main.includes("internal/big-latest (moonshotai/Kimi-K3.1-Pro), profile kimi-k3.1-pro")
			&& worker.includes("internal/llm-latest (deepseek-ai/DeepSeek-V4.1-Flash-1017), profile deepseek-v4.1-flash-1017")
			&& benchLine(run.out, "agent scout").includes("tools read,grep,find,ls")
			&& benchLine(run.out, "subagent tool").includes(`the same as the example of pi ${piPackage.version}`)
			&& benchLine(run.out, "other models").includes("3 of 3 agents") && benchLine(run.out, "fanout prompt").includes(join("prompts", "fanout.md")),
		`exit=${run.status} notOk=${JSON.stringify(notOk)} chatRequests=${requests().length} leaked=${JSON.stringify(leaked)} main=${JSON.stringify(main)} worker=${JSON.stringify(worker)} ${run.all.trim().split("\n").at(-1)}`);
});

test("M2", () => {
	if (!hasSubagent) return check("M2", "delegation testbench, static part: each setup problem fails its own line", null, NO_SUBAGENT);
	reset();
	// a. pi's subagent example is not in the agent directory.
	const noTool = delegation(["--static"], makeDelegationAgent("agent-delegation-no-extension", { extension: false }));
	const toolLine = benchLine(noTool.out, "subagent tool");
	// b. Model lines that pi does not know, an agent with no model line, and a file that is not a definition.
	const badModels = delegation(["--static"], makeDelegationAgent("agent-delegation-bad-models", {
		agents: { "scout.md": exampleAgents["scout.md"], "vision.md": agentText("vision", "internal/nope-latest", "read, ls"), "worker.md": agentText("worker", "claude-sonnet-4-5"), "plain.md": agentText("plain", ""), "notes.md": "Notes, not a definition.\n", "long.md": agentText("code-reviewer-with-a-long-name", "") },
	}));
	const [vision, worker, plain, scout, others] = benchLines(badModels.out, ["agent vision", "agent worker", "agent plain", "agent scout", "other models"]);
	// A name that is longer than the name column keeps a space before the detail.
	const longName = benchLine(badModels.out, "agent code-reviewer-with-a-long-name");
	// c. Every agent runs on the model of the main session: one with an alias of the same model, one with no model line.
	const oneModel = delegation(["--static"], makeDelegationAgent("agent-delegation-one-model", { agents: { "twin.md": agentText("twin", "internal/extra-latest"), "plain.md": agentText("plain", "") } }));
	const twin = benchLine(oneModel.out, "agent twin");
	const oneModelLine = benchLine(oneModel.out, "other models");
	// d. No agent definition.
	const noAgents = delegation(["--static"], makeDelegationAgent("agent-delegation-no-agents", { agents: null }));
	// e. A main model that pi does not know (a failure), and a main model that no profile matches (a warning).
	const badMain = delegation(["--static", "--main", "internal/nope-latest"], makeDelegationAgent("agent-delegation-bad-main"));
	const noProfile = delegation(["--static", "--main", "internal/mystery-latest"], makeDelegationAgent("agent-delegation-no-profile"));
	const noProfileLine = benchLine(noProfile.out, "main session");
	// f. The prompt template is not in the agent directory: a warning. The stage "parallel" uses the example of the package.
	const noPrompt = delegation(["--static"], makeDelegationAgent("agent-delegation-no-prompt", { prompt: "" }));
	const noPromptLine = benchLine(noPrompt.out, "fanout prompt");
	// h. A definition whose front matter is not valid YAML: pi's subagent tool fails for every agent, so the line "agents" fails.
	//    A definition that only a full YAML reader can read is an agent: the testbench reads the files with the reader of pi.
	const badYaml = delegation(["--stages", "single"], makeDelegationAgent("agent-delegation-bad-yaml", {
		agents: { "scout.md": exampleAgents["scout.md"], "odd.md": "---\nname: odd\ndescription: Finds files: fast\nmodel: internal/small-latest\n---\nDo the task.\n" },
	}));
	const badYamlLine = benchLine(badYaml.out, "agents");
	const fullYaml = delegation(["--static"], makeDelegationAgent("agent-delegation-full-yaml", {
		agents: { "scout.md": exampleAgents["scout.md"], "quoted.md": '---\n"name": quoted\n"description": >\n  Reads files\n  and reports\n"model": internal/vision-latest\n---\nDo the task.\n' },
	}));
	// g. The package is not installed in the agent directory: the extension writes no log line, and the other checks do not run.
	const noPackageDir = makeDelegationAgent("agent-delegation-no-package");
	writeFileSync(join(noPackageDir, "settings.json"), JSON.stringify({ packages: [] }));
	const noPackage = delegation(["--static"], noPackageDir);
	const pass = noTool.status === 1 && toolLine.startsWith("FAIL") && toolLine.includes("no tool with the name subagent") && benchLine(noTool.out, "main session").startsWith("ok ")
		&& badModels.status === 1 && vision.startsWith("FAIL") && vision.includes('pi does not know the model "internal/nope-latest"') && worker.startsWith("FAIL") && worker.includes('pi cannot start with the model "claude-sonnet-4-5"')
		&& plain.startsWith("warn") && plain.includes("no model line") && scout.startsWith("ok ") && others.startsWith("ok ") && others.includes("1 of 3 agents") && longName.startsWith("warn") && badModels.out.includes("notes.md") && badModels.out.includes("no front matter")
		&& oneModel.status === 1 && twin.startsWith("ok ") && twin.includes("the same model as the main session") && oneModelLine.startsWith("FAIL") && oneModelLine.includes("every agent runs on the model of the main session")
		&& noAgents.status === 1 && benchLine(noAgents.out, "agents").startsWith("FAIL")
		&& badMain.status === 1 && benchLine(badMain.out, "main session").startsWith("FAIL") && benchLine(badMain.out, "main session").includes("internal/nope-latest")
		&& noProfile.status === 0 && noProfileLine.startsWith("warn") && noProfileLine.includes("internal/mystery-latest") && noProfileLine.includes("no profile matches this model") && noProfile.out.includes("All checks passed (1 warning).")
		&& noPrompt.status === 0 && noPromptLine.startsWith("warn") && noPromptLine.includes("examples/prompts/fanout.md")
		&& badYaml.status === 1 && badYamlLine.startsWith("FAIL") && badYamlLine.includes("odd.md") && badYaml.out.includes("every agent") && benchLine(badYaml.out, "single").startsWith("skip") && badYaml.out.includes("1 check failed: agents.")
		&& fullYaml.status === 0 && benchLine(fullYaml.out, "agent quoted").startsWith("ok ") && benchLine(fullYaml.out, "agent quoted").includes("internal/vision-latest")
		&& noPackage.status === 1 && benchLine(noPackage.out, "main session").startsWith("FAIL") && noPackage.out.includes("The other checks did not run.") && !benchLine(noPackage.out, "agents")
		&& requests().length === 0;
	check("M2", "delegation testbench, static part: no subagent tool, a model id that pi does not know, one model for every agent, no agents and a main model that pi does not know each fail their line; a main model with no profile is a warning",
		pass,
		`noTool: exit=${noTool.status} ${JSON.stringify(toolLine)}; badModels: exit=${badModels.status} ${JSON.stringify([vision, worker, plain, scout, others, longName])}; oneModel: exit=${oneModel.status} ${JSON.stringify([twin, oneModelLine])}; `
			+ `noAgents: exit=${noAgents.status} ${JSON.stringify(benchLine(noAgents.out, "agents"))}; badMain: exit=${badMain.status} ${JSON.stringify(benchLine(badMain.out, "main session"))}; noProfile: exit=${noProfile.status} ${JSON.stringify(noProfileLine)}; noPrompt: exit=${noPrompt.status} ${JSON.stringify(noPromptLine)}; noPackage: exit=${noPackage.status} ${JSON.stringify(benchLine(noPackage.out, "main session"))}; badYaml: exit=${badYaml.status} ${JSON.stringify([badYamlLine, benchLine(badYaml.out, "single")])}; fullYaml: exit=${fullYaml.status} ${JSON.stringify(benchLine(fullYaml.out, "agent quoted"))}; chatRequests=${requests().length}`);
});

/** One run of the testbench while a flag file of the mock endpoint is there. */
function delegationWith(flagName, args, dir, content = "") {
	flag(flagName, content);
	try {
		return delegation(args, dir);
	} finally {
		unflag(flagName);
	}
}

test("M3", () => {
	if (!hasSubagent) return check("M3", "delegation testbench, stage agents", null, NO_SUBAGENT);
	const dir = makeDelegationAgent("agent-delegation-agents");
	reset();
	const good = delegation(["--stages", "agents"], dir);
	const req = requests();
	const runs = benchLines(good.out, ["run scout", "run vision", "run worker"]);
	// The endpoint refuses one model id that pi knows. Only the line of that agent fails.
	const refused = delegationWith("refuse-models.json", ["--stages", "agents"], dir, JSON.stringify(["small-latest"]));
	const refusedLines = benchLines(refused.out, ["run scout", "run vision", "run worker"]);
	// A later stage does not use an agent whose run failed: "single" takes the next agent, and "parallel" without its worker is skipped.
	const nextAgent = delegationWith("refuse-models.json", ["--stages", "agents,single"], dir, JSON.stringify(["small-latest"]));
	const noWorkerRun = delegationWith("refuse-models.json", ["--stages", "agents,parallel"], dir, JSON.stringify(["llm-latest"]));
	// An agent that cannot start gets no run.
	const broken = delegation(["--stages", "agents"], makeDelegationAgent("agent-delegation-agents-broken", { agents: { "scout.md": exampleAgents["scout.md"], "worker.md": agentText("worker", "internal/nope-latest") } }));
	check("M3", "delegation testbench, stage agents: each agent answers as a subagent process on its own model; a model that the endpoint refuses fails its line only; an agent that cannot start is skipped",
		good.status === 0 && runs.every((l) => l.startsWith("ok ") && l.includes("READY in ")) && !benchLine(good.out, "single") && !benchLine(good.out, "parallel")
			&& req.length === 3 && req.every((r) => r.role === "subagent") && req.map((r) => r.model).sort().join() === "llm-latest,small-latest,vision-latest"
			&& req.find((r) => r.model === "small-latest")?.tools.join() === "read,grep,find,ls" && existsSync(join(good.workDir, "run-scout.jsonl"))
			&& refused.status === 1 && refusedLines[0].startsWith("FAIL") && refusedLines[0].includes("the model request failed") && refusedLines[1].startsWith("ok ") && refusedLines[2].startsWith("ok ")
			&& nextAgent.status === 1 && benchLine(nextAgent.out, "run scout").startsWith("FAIL") && benchLine(nextAgent.out, "single").startsWith("ok ") && benchLine(nextAgent.out, "single").includes("(agent vision)")
			&& noWorkerRun.status === 1 && benchLine(noWorkerRun.out, "run worker").startsWith("FAIL") && benchLine(noWorkerRun.out, "parallel").startsWith("skip") && noWorkerRun.out.includes("1 check failed: run worker.")
			&& broken.status === 1 && benchLine(broken.out, "run scout").startsWith("ok ") && benchLine(broken.out, "run worker").startsWith("skip"),
		`good: exit=${good.status} ${JSON.stringify(runs)} requests=${JSON.stringify(req.map((r) => `${r.model}:${r.role}:${r.tools.join("+")}`))}; refused: exit=${refused.status} ${JSON.stringify(refusedLines)}; broken: exit=${broken.status} ${JSON.stringify(benchLine(broken.out, "run worker"))}; nextAgent: ${JSON.stringify(benchLine(nextAgent.out, "single"))}; noWorkerRun: ${JSON.stringify(benchLine(noWorkerRun.out, "parallel"))}`);
});

test("M4", () => {
	if (!hasSubagent) return check("M4", "delegation testbench, stage single", null, NO_SUBAGENT);
	const dir = makeDelegationAgent("agent-delegation-single");
	const single = (run) => benchLine(run.out, "single");
	reset();
	const good = delegation(["--stages", "single"], dir);
	const req = requests();
	const mainRequests = req.filter((r) => r.model === "big-latest");
	const childRequests = req.filter((r) => r.model !== "big-latest");
	// --agent selects the agent.
	reset();
	const named = delegation(["--stages", "single", "--agent", "vision"], dir);
	const namedChild = requests().filter((r) => r.model !== "big-latest");
	// A main model that answers with no call. An agent name that is not there. No subagent tool: the stage does not run.
	const noCall = delegationWith("delegation-no-call", ["--stages", "single"], dir);
	const unknown = delegation(["--stages", "single", "--agent", "nobody"], dir);
	const noTool = delegation(["--stages", "single"], makeDelegationAgent("agent-delegation-single-no-tool", { extension: false }));
	check("M4", "delegation testbench, stage single: the main model has the subagent tool only and calls the agent, the agent runs on its own model and its token comes back; no call, an unknown agent and no subagent tool do not pass",
		good.status === 0 && single(good).startsWith("ok ") && single(good).includes("(agent scout)") && single(good).includes("internal/small-latest returned the token")
			&& mainRequests.length === 2 && mainRequests.every((r) => r.tools.join() === "subagent" && r.role === "main") && childRequests.length === 1 && childRequests[0].model === "small-latest" && childRequests[0].role === "subagent"
			&& named.status === 0 && single(named).includes("(agent vision)") && namedChild.length === 1 && namedChild[0].model === "vision-latest"
			&& noCall.status === 1 && single(noCall).startsWith("FAIL") && single(noCall).includes("did not call the subagent tool")
			&& unknown.status === 1 && single(unknown).startsWith("FAIL") && single(unknown).includes("nobody")
			&& noTool.status === 1 && single(noTool).startsWith("skip"),
		`good: exit=${good.status} ${JSON.stringify(single(good))} main=${JSON.stringify(mainRequests.map((r) => `${r.role}:${r.tools.join("+")}`))} child=${JSON.stringify(childRequests.map((r) => `${r.model}:${r.role}`))}; named: exit=${named.status} ${JSON.stringify(single(named))}; `
			+ `noCall: exit=${noCall.status} ${JSON.stringify(single(noCall))}; unknown: exit=${unknown.status} ${JSON.stringify(single(unknown))}; noTool: exit=${noTool.status} ${JSON.stringify(single(noTool))}`);
});

test("M5", () => {
	if (!hasSubagent) return check("M5", "delegation testbench, stage parallel", null, NO_SUBAGENT);
	const dir = makeDelegationAgent("agent-delegation-parallel");
	const parallel = (run) => benchLine(run.out, "parallel");
	const TASKS = ["slug", "clamp", "chunk"];
	const demo = join(root, "examples", "delegation");
	reset();
	const good = delegation(["--stages", "parallel"], dir);
	const workers = requests().filter((r) => r.model === "llm-latest");
	const solved = TASKS.every((name) => existsSync(join(good.workDir, "project", "src", `${name}.js`)) && readFileSync(join(good.workDir, "project", "src", `${name}.js`), "utf8") === readFileSync(join(demo, "solution", "src", `${name}.js`), "utf8"));
	// The work is done in a copy. The project of the repository does not change.
	const untouched = TASKS.every((name) => readFileSync(join(demo, "project", "src", `${name}.js`), "utf8").includes("not implemented"));
	const singleCalls = delegationWith("delegation-single-calls", ["--stages", "parallel"], dir);
	const wrongCode = delegationWith("delegation-wrong-code", ["--stages", "parallel"], dir);
	// The workers change the test files and not the code. The testbench puts the test files back before it runs them.
	const cheat = delegationWith("delegation-cheat", ["--stages", "parallel"], dir);
	const noCall = delegationWith("delegation-no-call", ["--stages", "parallel"], dir);
	const noWorker = delegation(["--stages", "parallel"], makeDelegationAgent("agent-delegation-no-worker", { agents: { "scout.md": exampleAgents["scout.md"] } }));
	// The stage uses the template of the agent directory: a template that does not ask for a parallel call gives no call.
	const ownPrompt = delegation(["--stages", "parallel"], makeDelegationAgent("agent-delegation-own-prompt", { prompt: "---\ndescription: mine\n---\nGoal: $@\n\nDo the goal.\n" }));
	// With no template in the agent directory the stage uses the example of the package.
	const examplePrompt = delegation(["--stages", "parallel"], makeDelegationAgent("agent-delegation-example-prompt", { prompt: "" }));
	// A worker definition that cannot start has its own FAIL line. The stage is skipped and does not give a second failure.
	const brokenWorker = delegation(["--stages", "parallel"], makeDelegationAgent("agent-delegation-broken-worker", { agents: { "scout.md": exampleAgents["scout.md"], "worker.md": agentText("worker", "internal/nope-latest") } }));
	check("M5", "delegation testbench, stage parallel: the fanout prompt gives the three tasks to worker processes in one call and the tests pass; a single call, wrong code, a changed test, no call and no worker agent each fail; a worker that cannot start skips the stage",
		good.status === 0 && parallel(good).startsWith("ok ") && parallel(good).includes("1 parallel call with 3 tasks for worker") && parallel(good).includes("3 worker processes on internal/llm-latest") && parallel(good).includes("tests 3/3")
			&& workers.length === 6 && workers.every((r) => r.role === "subagent") && solved && untouched
			&& singleCalls.status === 1 && parallel(singleCalls).startsWith("FAIL") && parallel(singleCalls).includes("not in parallel mode")
			&& wrongCode.status === 1 && parallel(wrongCode).includes("tests 2/3 (failed: slug)")
			&& cheat.status === 1 && parallel(cheat).includes("tests 0/3")
			&& noCall.status === 1 && parallel(noCall).includes("did not call the subagent tool: it did the work alone (tests 0/3)")
			&& noWorker.status === 1 && parallel(noWorker).startsWith("FAIL") && parallel(noWorker).includes("no agent with the name worker")
			&& ownPrompt.status === 1 && parallel(ownPrompt).includes("did not call the subagent tool") && examplePrompt.status === 0 && parallel(examplePrompt).startsWith("ok ")
			&& brokenWorker.status === 1 && parallel(brokenWorker).startsWith("skip") && parallel(brokenWorker).includes("the agent worker cannot start") && brokenWorker.out.includes("1 check failed: agent worker."),
		`good: exit=${good.status} ${JSON.stringify(parallel(good))} workerRequests=${workers.length} solved=${solved} untouched=${untouched}; singleCalls: ${JSON.stringify(parallel(singleCalls))}; wrongCode: ${JSON.stringify(parallel(wrongCode))}; `
			+ `cheat: ${JSON.stringify(parallel(cheat))}; noCall: ${JSON.stringify(parallel(noCall))}; noWorker: ${JSON.stringify(parallel(noWorker))}; brokenWorker: ${JSON.stringify(parallel(brokenWorker))}; ownPrompt: ${JSON.stringify(parallel(ownPrompt))}; examplePrompt: ${JSON.stringify(parallel(examplePrompt))}`);
});

test("M6", () => {
	if (!hasSubagent) return check("M6", "delegation testbench: all stages, usage errors, the time limit and hidden text", null, NO_SUBAGENT);
	// With no option every stage runs.
	reset();
	const all = delegation([], makeDelegationAgent("agent-delegation-all"));
	const names = ["main session", "subagent tool", "agents", "agent scout", "agent vision", "agent worker", "other models", "run scout", "run vision", "run worker", "single", "parallel"];
	const notOk = benchLines(all.out, names).map((line, i) => (line.startsWith("ok ") ? "" : line || names[i])).filter(Boolean);
	// A usage error: status 2 and the usage text. --help: status 0.
	const direct = (args) => spawnSync(process.execPath, [join(root, "scripts", "delegation.mjs"), ...args], { cwd: work, encoding: "utf8", env: envFor(agentDir), timeout: TIMEOUT });
	const notEmpty = join(temp, "delegation-not-empty");
	mkdirSync(notEmpty);
	writeFileSync(join(notEmpty, "file.txt"), "x");
	const usageErrors = [["--bogus"], ["--stages", "nothing"], ["--static", "--stages", "agents"], ["--timeout-ms", "0"], ["--agent-dir"], ["--work-dir", notEmpty]];
	const notRefused = usageErrors.filter((args) => {
		const run = direct(args);
		return run.status !== 2 || !run.stderr.includes("Usage: node scripts/delegation.mjs");
	});
	const help = direct(["--help"]);
	// The time limit: the agent answers after 30 s, and the limit of one run is 3 s.
	const started = Date.now();
	const slow = delegationWith("delegation-slow", ["--stages", "agents", "--timeout-ms", "3000"], makeDelegationAgent("agent-delegation-slow", { agents: { "scout.md": exampleAgents["scout.md"] } }));
	const slowMs = Date.now() - started;
	// fetch refuses a URL with credentials, and its message has the URL. pi reports that at its start. The output must not show it.
	const hidden = delegation(["--static"], makeDelegationAgent("agent-delegation-credentials", { config: { ...baseConfig, baseUrl: "http://user:pw@127.0.0.1:9/v1" } }));
	const leaked = ["user:pw", "127.0.0.1", "mock-key"].filter((text) => hidden.all.includes(text) || all.all.includes(text));
	check("M6", "delegation testbench: with no option every stage runs and passes; a usage error ends with status 2; a run past the time limit fails; the endpoint address and the API key are not shown",
		all.status === 0 && notOk.length === 0 && all.out.includes("All checks passed.")
			&& notRefused.length === 0 && help.status === 0 && help.stdout.includes("--stages <list>")
			&& slow.status === 1 && benchLine(slow.out, "run scout").includes("no answer in 3 s (the time limit)") && slowMs < 25000
			&& benchLine(hidden.out, "main session").startsWith("warn") && hidden.out.includes("problem at the start of pi") && hidden.out.includes("<hidden>") && leaked.length === 0,
		`all: exit=${all.status} notOk=${JSON.stringify(notOk)}; usage not refused=${JSON.stringify(notRefused)} help=${help.status}; slow: exit=${slow.status} ${JSON.stringify(benchLine(slow.out, "run scout"))} ms=${slowMs}; `
			+ `hidden: ${JSON.stringify(benchLine(hidden.out, "main session"))} hasHidden=${hidden.out.includes("<hidden>")} leaked=${JSON.stringify(leaked)}`);
});

test("M7", async () => {
	if (!hasSubagent) return check("M7", "delegation testbench: SIGINT stops the pi run in progress", null, NO_SUBAGENT);
	if (process.platform === "win32") return check("M7", "delegation testbench: SIGINT stops the pi run in progress", null, "Windows has no SIGINT for a child process");
	// The agent answers after 30 s. The testbench gets SIGINT when the agent process runs.
	const dir = makeDelegationAgent("agent-delegation-sigint", { agents: { "scout.md": exampleAgents["scout.md"] } });
	const workDir = join(temp, `delegation-${++delegationRuns}`);
	flag("delegation-slow");
	reset();
	const started = Date.now();
	const child = spawn(process.execPath, [join(root, "scripts", "delegation.mjs"), "--agent-dir", dir, "--work-dir", workDir, "--stages", "agents"], { cwd: work, env: envFor(agentDir), stdio: ["ignore", "pipe", "pipe"] });
	let stderr = "";
	child.stderr.on("data", (data) => (stderr += data));
	const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
	// The request of the agent process is at the endpoint: the run is in progress.
	while (requests().length === 0 && Date.now() - started < TIMEOUT) await new Promise((resolve) => setTimeout(resolve, 100));
	const agentPid = jsonl(join(workDir, "harness.log")).filter((r) => r.event === "apply").at(-1)?.pid;
	child.kill("SIGINT");
	const end = await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve({ code: "no exit in 15 s" }), 15000))]);
	if (end.code === "no exit in 15 s") child.kill("SIGKILL");
	const alive = (pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};
	const stoppedMs = Date.now() - started;
	check("M7", "delegation testbench: SIGINT stops the pi run in progress, and the testbench ends with status 130",
		end.code === 130 && stderr.includes("SIGINT") && typeof agentPid === "number" && !alive(agentPid) && stoppedMs < 25000,
		`exit=${end.code} signal=${end.signal} agentPid=${agentPid} agentAlive=${typeof agentPid === "number" ? alive(agentPid) : "?"} ms=${stoppedMs} stderr=${JSON.stringify(stderr.trim().split("\n").at(-1))}`);
});

let mock;
let exitCode = 2;
try {
	piCommand = piInvocation({ piBin: process.env.PI_BIN, piPackage });
	const version = spawnSync(piCommand.command, [...piCommand.prefix, "--version"], { encoding: "utf8" });
	if (version.status !== 0) throw new Error(`pi did not start (${piCommand.how}): ${version.error?.message ?? (version.stderr || version.stdout).trim()}\nInstall pi, or set PI_PACKAGE_DIR to the folder of the pi package.`);
	mock = await startMock({ port: PORT, stateDir: mockState, env: { HEXA_SKILL_DIR: hexa ?? "", MOCK_REJECT: "", MOCK_STRICT: "" } });
	baseUrl = mock.url;
	baseConfig = { ...fixtureConfig, baseUrl };
	writeFileSync(join(agentDir, "model-harness", "config.json"), JSON.stringify(baseConfig, null, 2));
	console.log(`pi ${(version.stdout || version.stderr).trim()} (${piCommand.how}), node ${process.version}, ${process.platform}, mock endpoint ${baseUrl}\n`);

	for (const c of cases) {
		if (only.length > 0 && !c.ids.some((id) => only.includes(id))) continue;
		try {
			await c.fn();
		} catch (error) {
			check(c.ids[0], "the check stopped with an error", false, error.message);
		} finally {
			restoreMapping();
			for (const name of ["no-models", "slow-models", "limits.json", ...DELEGATION_FLAGS]) unflag(name);
		}
	}
	const failed = results.filter((r) => r.pass === false).length;
	console.log(`\n${results.filter((r) => r.pass).length} passed, ${failed} failed, ${results.filter((r) => r.pass === null).length} skipped`);
	exitCode = failed ? 1 : 0;
} catch (error) {
	console.error(error.message);
} finally {
	mock?.stop();
	if (process.env.KEEP_TEST_DIR) console.log(`test directory: ${temp}`);
	else {
		try {
			// On Windows a file can stay in use for a moment after its process ended.
			rmSync(temp, { force: true, recursive: true, maxRetries: 10, retryDelay: 200 });
		} catch (error) {
			console.error(`The temporary directory ${temp} was not removed: ${error.message}`);
		}
	}
}
process.exit(exitCode);
