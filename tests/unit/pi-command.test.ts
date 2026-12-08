// Unit tests of how the checks start pi. They do not need pi. Run: node --test "tests/unit/*.test.ts"
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { packageCandidates, piInvocation, readPiPackage } from "../../scripts/lib/pi-command.mjs";

const NPM_WINDOWS = "C:\\Users\\a\\AppData\\Roaming\\npm";
const PACKAGE_WINDOWS = `${NPM_WINDOWS}\\node_modules\\@earendil-works\\pi-coding-agent`;
const PACKAGE_POSIX = "/home/u/.npm-global/lib/node_modules/@earendil-works/pi-coding-agent";

test("on Windows pi starts as node plus the pi script, without a shell", () => {
	const got = piInvocation({ platform: "win32", node: "C:\\Program Files\\nodejs\\node.exe", piPackage: { script: `${PACKAGE_WINDOWS}\\dist\\bundle\\cli.js` } });
	assert.equal(got.command, "C:\\Program Files\\nodejs\\node.exe");
	assert.deepEqual(got.prefix, [`${PACKAGE_WINDOWS}\\dist\\bundle\\cli.js`]);
});

test("on Windows a missing pi package is an error that names PI_PACKAGE_DIR", () => {
	assert.throws(() => piInvocation({ platform: "win32" }), /PI_PACKAGE_DIR/);
});

test("on Windows PI_BIN with a .cmd file is an error, because Node.js does not start it without a shell", () => {
	assert.throws(() => piInvocation({ platform: "win32", piBin: `${NPM_WINDOWS}\\pi.cmd` }), /\.cmd/);
});

test("PI_BIN with a script file starts that script with node", () => {
	const got = piInvocation({ platform: "linux", node: "/usr/bin/node", piBin: "/opt/pi/cli.js" });
	assert.deepEqual([got.command, got.prefix], ["/usr/bin/node", ["/opt/pi/cli.js"]]);
});

test("PI_BIN with a program starts that program", () => {
	const got = piInvocation({ platform: "linux", piBin: "/opt/pi/bin/pi" });
	assert.deepEqual([got.command, got.prefix], ["/opt/pi/bin/pi", []]);
});

test("on Linux and macOS a missing pi package falls back to the pi command", () => {
	const got = piInvocation({ platform: "darwin" });
	assert.deepEqual([got.command, got.prefix], ["pi", []]);
});

test("package candidates have the npm layout of Windows: node_modules beside pi.cmd", () => {
	const got = packageCandidates({ commandPaths: [`${NPM_WINDOWS}\\pi.cmd`], p: path.win32 });
	assert.ok(got.includes(PACKAGE_WINDOWS), got.join("\n"));
});

test("package candidates have the directory above a link to the pi script", () => {
	const got = packageCandidates({ commandPaths: [`${PACKAGE_POSIX}/dist/bundle/cli.js`], p: path.posix });
	assert.ok(got.includes(PACKAGE_POSIX), got.join("\n"));
});

test("package candidates start with PI_PACKAGE_DIR, then the global npm directory", () => {
	const got = packageCandidates({ packageDirSetting: "/custom/pi", npmRoot: "/usr/lib/node_modules", p: path.posix });
	assert.deepEqual(got.slice(0, 2), ["/custom/pi", "/usr/lib/node_modules/@earendil-works/pi-coding-agent"]);
});

test("readPiPackage accepts the pi package only, and gives its script", () => {
	const files: Record<string, string> = {
		[path.join("/pi", "package.json")]: JSON.stringify({ name: "@earendil-works/pi-coding-agent", version: "1.8.0", bin: { pi: "dist/bundle/cli.js" } }),
		[path.join("/other", "package.json")]: JSON.stringify({ name: "other", bin: { pi: "cli.js" } }),
	};
	const read = (file: string) => {
		if (!(file in files)) throw new Error("no file");
		return files[file];
	};
	assert.deepEqual(readPiPackage("/pi", read), { dir: "/pi", version: "1.8.0", script: path.join("/pi", "dist/bundle/cli.js") });
	assert.equal(readPiPackage("/other", read), undefined);
	assert.equal(readPiPackage("/nothing", read), undefined);
});
