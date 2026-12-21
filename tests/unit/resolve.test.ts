// Unit tests of resolve.ts. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadProfiles, type Profile } from "../../extensions/model-harness/profile.ts";
import { discoverModels, envRef, parseModelList, Resolver } from "../../extensions/model-harness/resolve.ts";

const profiles: Profile[] = [
	{ id: "kimi", match: ["kimi-k3.1"] },
	{ id: "qwen", match: ["qwen3.6-35b-a3b"] },
	{ id: "embed", kind: "embedding", match: ["bge-"] },
];
const fallback: Profile = { id: "_default", match: [] };
const served = [{ id: "big", root: "moonshotai/Kimi-K3.1-Pro", limit: 4096 }, { id: "small" }, { id: "opaque", root: "/srv/weights/model-a" }, { id: "vec", root: "BAAI/bge-m3" }, { id: "mystery", root: "Mystery/Unknown-9" }];
const aliases = { small: "Qwen3.6-35B-A3B", opaque: "Kimi-K3.1-Pro", extra: "Kimi-K3.1-Pro" };
const resolver = () => new Resolver({ profiles, fallback, served, aliases });

test("parseModelList reads the id, the root name and the context limit of each entry", () => {
	assert.deepEqual(parseModelList({ data: [{ id: "a", root: "org/M", max_model_len: 32768 }, { id: "b", root: "b", context_length: 0 }, { id: 5 }] }), [{ id: "a", root: "org/M", limit: 32768 }, { id: "b" }]);
	// The limit is the first number above 0 of max_model_len, context_length, context_window.
	assert.deepEqual(parseModelList({ data: [{ id: "c", max_model_len: "large", context_length: 0, context_window: 8192 }] }), [{ id: "c", limit: 8192 }]);
});

test("parseModelList refuses a reply without a data list", () => {
	assert.throws(() => parseModelList({ object: "error" }), /no "data" list/);
});

test("envRef reads $NAME and ${NAME} from the environment and keeps other text", () => {
	assert.equal(envRef("$KEY", { KEY: "v" }), "v");
	assert.equal(envRef("${KEY}", { KEY: "v" }), "v");
	assert.equal(envRef("literal", {}), "literal");
	assert.equal(envRef("$NONE", {}), "");
});

test("discoverModels requests <baseUrl>/models with the headers and the API key from the environment", async () => {
	const before = process.env.KEY;
	process.env.KEY = "v";
	try {
		let url = "";
		let headers: Record<string, string> = {};
		const fetchFn: typeof fetch = async (input, init) => {
			url = String(input);
			headers = init?.headers as Record<string, string>;
			return new Response(JSON.stringify({ object: "list", data: [{ id: "a", root: "org/M" }] }), { status: 200 });
		};
		const found = await discoverModels("http://endpoint.test/v1/", { apiKey: "$KEY", headers: { "x-client": "$KEY" }, fetchFn });
		assert.deepEqual(found, { ok: true, models: [{ id: "a", root: "org/M" }] });
		assert.equal(url, "http://endpoint.test/v1/models");
		assert.equal(headers.authorization, "Bearer v");
		assert.equal(headers["x-client"], "v");
	} finally {
		if (before === undefined) delete process.env.KEY;
		else process.env.KEY = before;
	}
});

test("discoverModels gives the HTTP status when the request fails", async () => {
	const fetchFn: typeof fetch = async () => new Response("not found", { status: 404 });
	assert.deepEqual(await discoverModels("http://endpoint.test/v1", { fetchFn }), { ok: false, reason: "HTTP 404" });
});

test("discoverModels stops a request that gets no reply in its time limit", async () => {
	// The stub gets no reply. It ends when its abort signal fires, as fetch does.
	// Its timer keeps the event loop alive, as the socket of a real request does. Without a time limit, the stub fails after 5 s.
	const fetchFn: typeof fetch = (_input, init) =>
		new Promise((_resolve, reject) => {
			const noAbort = setTimeout(() => reject(new Error("the stub got no abort signal in 5 s")), 5000);
			const signal = init?.signal;
			signal?.addEventListener("abort", () => {
				clearTimeout(noAbort);
				reject(signal.reason);
			}, { once: true });
		});
	const started = Date.now();
	const found = await discoverModels("http://endpoint.test/v1", { timeoutMs: 50, fetchFn });
	assert.equal(found.ok, false);
	assert.ok(Date.now() - started < 2000);
	assert.match(found.ok ? "" : found.reason, /timeout/i);
});

test("Resolver serves the ids of the endpoint list, then the ids that are only in aliases.json", () => {
	const r = resolver();
	assert.deepEqual(r.servedIds(), ["big", "small", "opaque", "vec", "mystery", "extra"]);
	assert.ok(r.has("extra"));
	assert.ok(!r.has("nothing"));
});

test("Resolver: the first name that matches a profile decides: endpoint name, alias target, the id", () => {
	const r = resolver();
	assert.equal(r.profileFor("big").id, "kimi");
	assert.equal(r.underlying("big"), "moonshotai/Kimi-K3.1-Pro");
	assert.equal(r.profileFor("small").id, "qwen");
	assert.equal(r.underlying("small"), "Qwen3.6-35B-A3B");
	assert.equal(r.profileFor("opaque").id, "kimi"); // aliases decide when the endpoint name matches nothing
	assert.equal(r.underlying("opaque"), "Kimi-K3.1-Pro");
	assert.equal(r.profileFor("extra").id, "kimi");
	assert.equal(r.profileFor("mystery").id, "_default");
	assert.equal(r.underlying("mystery"), "Mystery/Unknown-9");
	assert.equal(new Resolver({ profiles, fallback, served: [{ id: "Kimi-K3.1-Pro-batch" }], aliases: {} }).profileFor("Kimi-K3.1-Pro-batch").id, "kimi");
});

test("Resolver gives the context limit of the endpoint and the chat models only", () => {
	const r = resolver();
	assert.equal(r.limitOf("big"), 4096);
	assert.equal(r.limitOf("small"), undefined);
	assert.deepEqual(r.chatModelIds(), ["big", "small", "opaque", "mystery", "extra"]);
});

test("Resolver.noteReported: only a name with another profile changes the profile", () => {
	const r = resolver();
	assert.equal(r.noteReported("small", "Qwen/Qwen3.6-35B-A3B"), false); // the same profile
	assert.equal(r.underlying("small"), "Qwen/Qwen3.6-35B-A3B"); // the name is recorded
	assert.equal(r.noteReported("small", "small"), false);
	assert.equal(r.noteReported("small", "Mystery/Unknown-9"), false); // no profile for the name: nothing changes
	assert.equal(r.profileFor("small").id, "qwen");
	assert.equal(r.noteReported("small", "moonshotai/Kimi-K3.1-Pro"), true);
	assert.equal(r.profileFor("small").id, "kimi");
	assert.equal(r.underlying("small"), "moonshotai/Kimi-K3.1-Pro");
	assert.equal(r.noteReported("small", "moonshotai/Kimi-K3.1-Pro"), false); // recorded already
});

test("Resolver: with no endpoint list, an id that is only in aliases.json is served with the profile of its alias target", () => {
	const offline = new Resolver({ profiles, fallback, served: [], aliases: { extra: "Kimi-K3.1-Pro" } });
	assert.deepEqual(offline.servedIds(), ["extra"]);
	assert.equal(offline.profileFor("extra").id, "kimi");
});

test("DeepSeek Flash 1217 resolves by id, by alias and when the endpoint switches versions", () => {
	const root = join(import.meta.dirname, "..", "..");
	const bundled = loadProfiles([join(root, "profiles")], []);
	const example = JSON.parse(readFileSync(join(root, "examples", "aliases.example.json"), "utf8"));
	const offline = new Resolver({ profiles: bundled, fallback, served: [], aliases: example });
	assert.equal(offline.profileFor("deepseek-1217").id, "deepseek-v4.1-flash-1217");

	const served = [{ id: "llm-latest", root: "deepseek-ai/DeepSeek-V4.1-Flash-1217" }, { id: "DeepSeek-V4.1-Flash-1217" }];
	const live = new Resolver({ profiles: bundled, fallback, served, aliases: example });
	assert.equal(live.profileFor("DeepSeek-V4.1-Flash-1217").id, "deepseek-v4.1-flash-1217");
	assert.equal(offline.profileFor("llm-latest").id, "deepseek-v4.1-flash-1017");
	assert.equal(live.profileFor("llm-latest").id, "deepseek-v4.1-flash-1217");
	assert.ok(live.noteReported("llm-latest", "DeepSeek-V4.1-Flash-1017"));
	assert.equal(live.profileFor("llm-latest").id, "deepseek-v4.1-flash-1017");
	assert.ok(live.noteReported("llm-latest", "DeepSeek-V4.1-Flash-1217"));
	assert.equal(live.profileFor("llm-latest").id, "deepseek-v4.1-flash-1217");
});
