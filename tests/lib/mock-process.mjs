// Starts the mock endpoint as a child process and waits until it answers.
// A start failure gives an error that names the cause: the exit code and the output of the process,
// or the request that failed. The default port is 0: the system selects a free port.
import { spawn } from "node:child_process";
import http from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..", "mock", "server.mjs");

/** GET with its own agent. It does not use a proxy from the environment: the target is this computer. */
function getStatus(url, timeoutMs) {
	return new Promise((resolve, reject) => {
		const request = http.get(url, { agent: new http.Agent(), timeout: timeoutMs }, (response) => {
			response.resume();
			response.on("end", () => resolve(response.statusCode));
		});
		request.on("timeout", () => request.destroy(new Error(`no answer in ${timeoutMs} ms`)));
		request.on("error", (error) => reject(new Error(error.code ? `${error.message || "request error"} [${error.code}]` : error.message)));
	});
}

/**
 * @param {{ port?: number, stateDir: string, env?: Record<string, string>, timeoutMs?: number }} options
 * @returns {Promise<{ port: number, url: string, stop: () => void }>} url ends in /v1
 */
export async function startMock({ port = 0, stateDir, env = {}, timeoutMs = 20000 }) {
	const child = spawn(process.execPath, [SERVER], {
		env: { ...process.env, ...env, MOCK_PORT: String(port), MOCK_STATE_DIR: stateDir },
		stdio: ["ignore", "pipe", "pipe"],
	});
	let stdout = "";
	let stderr = "";
	child.stderr.on("data", (data) => {
		stderr = (stderr + data).slice(-3000);
	});
	const output = () => (stderr.trim() ? `\n--- output of the mock endpoint process ---\n${stderr.trim()}` : "");
	// 'close' comes after the process ended and its output is complete.
	const stopped = new Promise((resolve) => child.once("close", (code, signal) => resolve(code ?? signal)));
	const listening = new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`The mock endpoint did not report its port in ${timeoutMs} ms.${output()}`)), timeoutMs);
		const settle = (action) => {
			clearTimeout(timer);
			action();
		};
		child.stdout.on("data", (data) => {
			stdout += data;
			const found = stdout.match(/mock on (\d+)/);
			if (found) settle(() => resolve(Number(found[1])));
		});
		child.once("error", (error) => settle(() => reject(new Error(`The mock endpoint process did not start: ${error.message}`))));
		child.once("close", (code, signal) =>
			settle(() => {
				const inUse = /EADDRINUSE/.test(stderr);
				reject(new Error(inUse
					? `The mock endpoint did not start: port ${port} is in use by another program. Remove MOCK_PORT, and the system selects a free port.`
					: `The mock endpoint stopped at start (exit ${code ?? signal}).${output()}`));
			}),
		);
	});

	const actual = await listening;
	const url = `http://127.0.0.1:${actual}/v1`;
	try {
		const status = await getStatus(`${url}/models`, 10000);
		if (status !== 200) throw new Error(`HTTP ${status}`);
	} catch (error) {
		// Give a process that stopped on the request a moment to end, so its output is complete.
		const exit = await Promise.race([stopped, new Promise((resolve) => setTimeout(() => resolve(undefined), 1500))]);
		child.kill();
		if (exit !== undefined) throw new Error(`The mock endpoint stopped at its first request (exit ${exit}).${output()}`);
		throw new Error(
			`The mock endpoint listens on port ${actual}, but a request to ${url}/models failed (${error.message}). ` +
				`A security program or a proxy setting of this computer can stop connections to 127.0.0.1.${output()}`,
		);
	}
	return { port: actual, url, stop: () => child.kill() };
}

/** A port on which no program listens at this moment. */
export function closedPort() {
	return new Promise((resolve, reject) => {
		const server = http.createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			server.close(() => resolve(port));
		});
	});
}
