// Unit tests of the mock endpoint start. They do not need pi. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { startMock } from "../lib/mock-process.mjs";

const dirs: string[] = [];
const stops: Array<() => void> = [];
after(() => {
	for (const stop of stops) stop();
	for (const dir of dirs) rmSync(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
});

function stateDir(withMapping = true): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-model-harness-unit-"));
	dirs.push(dir);
	if (withMapping) writeFileSync(join(dir, "mapping.json"), JSON.stringify({ "big-latest": "moonshotai/Kimi-K3.1-Pro" }));
	return dir;
}

/** Another program that uses a port and answers 404, as an unknown local service does. */
function otherProgram(port: number): Promise<number | undefined> {
	return new Promise((resolve) => {
		const server = createServer((_request, response) => {
			response.writeHead(404);
			response.end("other program");
		});
		server.once("error", () => resolve(undefined)); // the port is in use already: that is the same condition
		server.listen(port, "127.0.0.1", () => {
			stops.push(() => server.close());
			resolve((server.address() as { port: number }).port);
		});
	});
}

test("the mock endpoint starts on a free port and answers the model list", async () => {
	const mock = await startMock({ stateDir: stateDir() });
	stops.push(mock.stop);
	assert.ok(mock.port > 0);
	const body = (await (await fetch(`${mock.url}/models`)).json()) as { data: Array<{ id: string }> };
	assert.equal(body.data[0].id, "big-latest");
});

test("the mock endpoint does not need port 8765: it starts when another program uses that port", async () => {
	await otherProgram(8765);
	const mock = await startMock({ stateDir: stateDir() });
	stops.push(mock.stop);
	assert.notEqual(mock.port, 8765);
});

test("two mock endpoints run at the same time on different ports", async () => {
	const [a, b] = await Promise.all([startMock({ stateDir: stateDir() }), startMock({ stateDir: stateDir() })]);
	stops.push(a.stop, b.stop);
	assert.notEqual(a.port, b.port);
});

test("a requested port that another program uses gives an error that names the port and the cause", async () => {
	const port = await otherProgram(0);
	await assert.rejects(startMock({ port, stateDir: stateDir() }), (error: Error) => {
		assert.match(error.message, new RegExp(`port ${port} is in use`, "i"));
		assert.match(error.message, /MOCK_PORT/);
		return true;
	});
});

test("a mock endpoint that stops at its first request gives an error with the output of the process", async () => {
	// No mapping.json in the state directory: the process stops when it reads the file for the first request.
	await assert.rejects(startMock({ stateDir: stateDir(false) }), (error: Error) => {
		assert.match(error.message, /mapping\.json/);
		return true;
	});
});
