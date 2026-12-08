// Integration checks: stock pi + this package + a mock endpoint. No real model is called.
// Usage:   node tests/run.mjs [check id ...]        example: node tests/run.mjs T2 T5c
// Options (environment variables):
//   HEXA_SKILL_DIR      path of hexaharness/skills/hexaharness. It enables T6 and the skill part of T8.
//   PI_BIN              pi command (default "pi")
//   PI_PACKAGE_DIR      installed pi package directory, when it is not found automatically (for pi's bundled subagent example)
//   MOCK_PORT           port of the mock endpoint (default 8765)
//   PI_TEST_TIMEOUT_MS  time limit of one pi run (default 120000)
//   KEEP_TEST_DIR=1     keep the temporary directory and print its path
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { closeSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PI = process.env.PI_BIN ?? "pi";
const PORT = Number(process.env.MOCK_PORT ?? 8765);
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
const baseUrl = `http://127.0.0.1:${PORT}/v1`;
const baseConfig = { ...JSON.parse(readFileSync(join(fixture, "model-harness", "config.json"), "utf8")), baseUrl };
const originalMapping = readFileSync(join(root, "tests", "mock", "mapping.json"), "utf8");

mkdirSync(work, { recursive: true });
mkdirSync(mockState);
writeFileSync(join(mockState, "mapping.json"), originalMapping);
cpSync(fixture, agentDir, { recursive: true });
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ packages: [root] }));
writeFileSync(join(agentDir, "model-harness", "config.json"), JSON.stringify(baseConfig, null, 2));

/** A second agent directory with its own model-harness files. */
function makeAgent(name, { config = baseConfig, aliases, profiles = {} } = {}) {
	const dir = join(temp, name);
	mkdirSync(join(dir, "model-harness", "profiles"), { recursive: true });
	writeFileSync(join(dir, "settings.json"), JSON.stringify({ packages: [root] }));
	const text = (value) => (typeof value === "string" ? value : JSON.stringify(value));
	if (config) writeFileSync(join(dir, "model-harness", "config.json"), text(config));
	if (aliases) writeFileSync(join(dir, "model-harness", "aliases.json"), text(aliases));
	for (const [file, content] of Object.entries(profiles)) writeFileSync(join(dir, "model-harness", "profiles", file), text(content));
	return dir;
}

// The subagent tool is pi's own bundled example. It is copied unchanged from the installed pi package.
function findPiPackage() {
	const candidates = [];
	if (process.env.PI_PACKAGE_DIR) candidates.push(process.env.PI_PACKAGE_DIR);
	try {
		candidates.push(join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "@earendil-works", "pi-coding-agent"));
	} catch {}
	try {
		const bin = realpathSync(execFileSync(process.platform === "win32" ? "where" : "which", [PI], { encoding: "utf8" }).trim().split(/\r?\n/)[0]);
		candidates.push(join(dirname(bin), ".."), join(dirname(bin), "..", ".."));
	} catch {}
	return candidates.find((dir) => existsSync(join(dir, "examples", "extensions", "subagent", "index.ts")));
}
const piPackage = findPiPackage();
if (piPackage) {
	mkdirSync(join(agentDir, "extensions", "subagent"), { recursive: true });
	for (const f of ["index.ts", "agents.ts"]) cpSync(join(piPackage, "examples", "extensions", "subagent", f), join(agentDir, "extensions", "subagent", f));
}
if (hexa) {
	mkdirSync(join(agentDir, "skills"), { recursive: true });
	symlinkSync(hexa, join(agentDir, "skills", "hexaharness"));
}
const NO_SUBAGENT = "pi's bundled subagent example was not found. Set PI_PACKAGE_DIR to the installed pi package directory.";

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

const envFor = (dir, extra = {}) => {
	const env = { ...process.env, PI_CODING_AGENT_DIR: dir, PI_OFFLINE: "1", ...extra };
	delete env.MODEL_HARNESS_DEPTH;
	return env;
};
const pi = (args, dir = agentDir, extraEnv = {}) => spawnSync(PI, args, { cwd: work, env: envFor(dir, extraEnv), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: TIMEOUT });
/** The rows of "pi --list-models" for the provider "internal". The output goes to a file: pi can stop before a large pipe write is complete. */
function listModels(dir = agentDir) {
	const file = join(temp, "list-models.txt");
	const fd = openSync(file, "w");
	const run = spawnSync(PI, ["--list-models"], { cwd: work, env: envFor(dir), encoding: "utf8", stdio: ["ignore", fd, "pipe"], timeout: TIMEOUT });
	closeSync(fd);
	return { status: run.status, stderr: run.stderr ?? "", rows: readFileSync(file, "utf8").split("\n").filter((l) => l.startsWith("internal ")) };
}
const print = (model, message, extra = [], dir = agentDir, extraEnv = {}) => pi(["-p", "--no-session", "--model", `internal/${model}`, ...extra, message], dir, extraEnv);

/** One pi process in RPC mode. A missing reply ends the step with an error; the checks do not wait without limit. */
async function rpc(model, steps, dir = agentDir) {
	const child = spawn(PI, ["--mode", "rpc", "--no-session", ...(model ? ["--model", `internal/${model}`] : [])], { cwd: work, env: envFor(dir), stdio: ["pipe", "pipe", "ignore"] });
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
		newSession: async () => {
			send({ type: "new_session" });
			await until("new session", (r) => r.type === "response" && r.command === "new_session");
		},
		harness: async () => {
			const report = until("/harness report", (r) => r.type === "extension_ui_request" && r.method === "notify" && String(r.message).startsWith("model-harness  role="));
			send({ type: "prompt", message: "/harness" });
			return (await report).message;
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
	if (!piPackage) return check("T2", "subagent with another model gets its own profile", null, NO_SUBAGENT);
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

test("T4a", () => {
	reset();
	print("llm-latest", "PARALLEL run both checks");
	const par = events("parallel_execute")[0];
	check("T4a", "parallel_execute runs calls at the same time", par?.calls === 2 && par.ms < 1800, `calls=${par?.calls} ms=${par?.ms}`);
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
	check("T5e", "model without a profile runs with pi defaults", run.status === 0 && req.length === 1 && req[0].marker === null && events("apply")[0]?.profile === "_default", `exit=${run.status} profile=${events("apply")[0]?.profile} section=${req[0]?.marker}`);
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
	if (piPackage) print("big-latest", "CHECKER run");
	const outputs = requests().filter((r) => r.lastTool.includes('"profile"')).map((r) => ({ role: r.role, json: JSON.parse(r.lastTool.slice(r.lastTool.indexOf("{"), r.lastTool.lastIndexOf("}") + 1)) }));
	const main = outputs.find((o) => o.role === "main")?.json;
	const sub = outputs.find((o) => o.role === "subagent")?.json;
	check("T6", name, main?.modules.join() === "verify,review" && (!piPackage || sub?.modules.join() === "plan,repair,verify,review"), `main=${main?.modules} subagent=${piPackage ? sub?.modules : "not run"}`);
});

test("T7", () => {
	reset();
	print("small-latest", "MALFORMED call");
	const req = requests();
	const repaired = req.length === 3 && req[2].lastTool.startsWith("repaired") && req[0].params.tool_choice === "auto";
	reset();
	print("big-latest", "MALFORMED call"); // this profile in the fixture has no text repair: the run ends after one reply
	check("T7", "tool call as plain text is repaired", repaired && requests().length === 1, `with repair: requests=${req.length} toolRan=${repaired}; without repair: requests=${requests().length}`);
});

test("T7b", () => {
	reset();
	print("small-latest", "MALFORMEDALWAYS call");
	check("T7b", "repair stops at its limit", requests().length === 3 && events("repair_tool_call_as_text").length === 2, `requests=${requests().length} repairs=${events("repair_tool_call_as_text").length}`);
});

test("T8", () => {
	const name = `subagent has no subagent tool${hexa ? " and no HexaHarness skill" : ""}`;
	if (!piPackage) return check("T8", name, null, NO_SUBAGENT);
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

test("T10", () => {
	reset();
	print("big-latest", "EMPTY reply");
	const req = requests();
	const fixed = req.length === 2 && req[1].lastUser.startsWith("HARNESS-REPAIR");
	reset();
	print("mystery-latest", "EMPTY reply");
	check("T10", "reply with no tool call and no text is repaired", fixed && requests().length === 1, `with repair: requests=${req.length}; without repair: requests=${requests().length}`);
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
	check("T13", "embedding and reranker models are not in the pi model list", models.length === 10 && !models.some((l) => /bge|Embedding/.test(l)), `chatModels=${models.length}`);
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
	const toolsOk = !piPackage || (!req[0]?.tools.includes("subagent") && req[1]?.tools.includes("subagent"));
	check("T19", "new session in the same process: the role stays main and the tools of the earlier profile do not stay", req.length === 2 && req[0].role === "main" && req[1].role === "main" && req[1].marker === "kimi-k3.1-pro" && toolsOk,
		`requests=${req.length} roles=${req.map((r) => r.role)} profiles=${req.map((r) => r.marker)} subagentTool=${req.map((r) => r.tools.includes("subagent"))}`);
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
	const strictUrl = `http://127.0.0.1:${PORT + 1}/v1`;
	const second = spawn(process.execPath, [join(root, "tests", "mock", "server.mjs")], {
		env: { ...process.env, MOCK_PORT: String(PORT + 1), MOCK_STATE_DIR: strictState, MOCK_REJECT: "store,parallel_tool_calls,max_completion_tokens,stream_options,reasoning_effort", MOCK_STRICT: "null-content,tool-name" },
		stdio: "ignore",
	});
	let report = "";
	let run;
	try {
		for (let i = 0; i < 50; i++) {
			try {
				if ((await fetch(`${strictUrl}/models`)).ok) break;
			} catch {}
			await new Promise((r) => setTimeout(r, 100));
		}
		const out = join(temp, "facts-strict.md");
		run = probe(["--config", join(temp, "none", "config.json"), "--base-url", strictUrl, "--api-key", "$PROBE_TEST_KEY", "--models", "big-latest", "--show-url", "--out", out]);
		report = existsSync(out) ? readFileSync(out, "utf8") : "";
	} finally {
		second.kill();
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

test("P3", () => {
	const out = join(temp, "facts-none.md");
	const run = probe(["--base-url", `http://127.0.0.1:${PORT + 7}/v1`, "--out", out, "--timeout", "2000"]);
	check("P3", "probe of an endpoint that does not answer ends with an error status and names the cause", run.status === 1 && /model list request failed/.test(run.stderr + run.stdout), `exit=${run.status} ${(run.stderr || run.stdout).trim().split("\n").pop()}`);
});

const mock = spawn(process.execPath, [join(root, "tests", "mock", "server.mjs")], { env: { ...process.env, MOCK_PORT: String(PORT), MOCK_STATE_DIR: mockState, HEXA_SKILL_DIR: hexa ?? "", MOCK_REJECT: "" }, stdio: "ignore" });
let exitCode = 2;
try {
	let ready = false;
	for (let i = 0; i < 50 && !ready; i++) {
		try {
			ready = (await fetch(`${baseUrl}/models`)).ok;
		} catch {}
		if (!ready) await new Promise((r) => setTimeout(r, 100));
	}
	if (!ready) throw new Error(`The mock endpoint did not start on port ${PORT}. If the port is in use, set MOCK_PORT to a free port.`);
	const version = spawnSync(PI, ["--version"], { encoding: "utf8" });
	if (version.status !== 0) throw new Error(`"${PI} --version" did not run. Install pi or set PI_BIN.`);
	console.log(`pi ${(version.stdout || version.stderr).trim()}, node ${process.version}, mock endpoint ${baseUrl}\n`);

	for (const c of cases) {
		if (only.length > 0 && !c.ids.some((id) => only.includes(id))) continue;
		try {
			await c.fn();
		} catch (error) {
			check(c.ids[0], "the check stopped with an error", false, error.message);
		} finally {
			restoreMapping();
			for (const name of ["no-models", "slow-models", "limits.json"]) unflag(name);
		}
	}
	const failed = results.filter((r) => r.pass === false).length;
	console.log(`\n${results.filter((r) => r.pass).length} passed, ${failed} failed, ${results.filter((r) => r.pass === null).length} skipped`);
	exitCode = failed ? 1 : 0;
} catch (error) {
	console.error(error.message);
} finally {
	mock.kill();
	if (process.env.KEEP_TEST_DIR) console.log(`test directory: ${temp}`);
	else rmSync(temp, { force: true, recursive: true });
}
process.exit(exitCode);
