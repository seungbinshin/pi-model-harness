// How the checks and the tools of this repository start pi: node plus the pi script, without a shell. The form is the same on every platform.
// pi's own subagent example starts pi in this way. On Windows the command "pi" is the file pi.cmd,
// and Node.js does not start a .cmd file without a shell.
import { execFileSync, execSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";

const PACKAGE = ["@earendil-works", "pi-coding-agent"];

/** The pi package in a directory: its version and its script. Gives undefined when the directory is not the pi package. */
export function readPiPackage(dir, read = (file) => readFileSync(file, "utf8")) {
	try {
		const manifest = JSON.parse(read(path.join(dir, "package.json")));
		const bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.pi;
		if (manifest.name !== PACKAGE.join("/") || !bin) return undefined;
		return { dir, version: manifest.version, script: path.join(dir, bin) };
	} catch {
		return undefined;
	}
}

/**
 * Directories where the pi package can be, in the order of trust.
 * @param {{ packageDirSetting?: string, npmRoot?: string, commandPaths?: string[], p?: typeof path }} options
 *   commandPaths: the files that "where pi" or "which pi" found. p: path.win32 or path.posix (for tests).
 */
export function packageCandidates({ packageDirSetting, npmRoot, commandPaths = [], p = path }) {
	const out = [];
	if (packageDirSetting) out.push(packageDirSetting);
	if (npmRoot) out.push(p.join(npmRoot, ...PACKAGE));
	for (const file of commandPaths) {
		const dir = p.dirname(file);
		// npm on Windows: <prefix>\pi.cmd is beside <prefix>\node_modules.
		out.push(p.join(dir, "node_modules", ...PACKAGE));
		// npm on Linux and macOS: <prefix>/bin/pi, and the package is in <prefix>/lib/node_modules.
		out.push(p.join(dir, "..", "lib", "node_modules", ...PACKAGE));
		// A link to the script in the package (dist/bundle/cli.js): go up to the package directory.
		let up = dir;
		for (let i = 0; i < 4; i++) {
			out.push(up);
			up = p.dirname(up);
		}
	}
	return [...new Set(out)];
}

/**
 * The command and the first arguments that start pi.
 * @param {{ piBin?: string, platform?: string, piPackage?: { script: string }, node?: string }} options
 * @returns {{ command: string, prefix: string[], how: string }}
 */
export function piInvocation({ piBin, platform = process.platform, piPackage, node = process.execPath }) {
	if (piBin) {
		if (/\.[cm]?js$/i.test(piBin)) return { command: node, prefix: [piBin], how: `node ${piBin}` };
		if (platform === "win32" && /\.(cmd|bat|ps1)$/i.test(piBin)) {
			throw new Error(`PI_BIN names ${piBin}. Node.js does not start a .cmd, .bat or .ps1 file without a shell. Remove PI_BIN and set PI_PACKAGE_DIR to the folder of the pi package, or set PI_BIN to the pi script (a .js file).`);
		}
		return { command: piBin, prefix: [], how: piBin };
	}
	if (piPackage) return { command: node, prefix: [piPackage.script], how: `node ${piPackage.script}` };
	if (platform === "win32") {
		throw new Error('The pi package was not found. On Windows the checks cannot start "pi" by its name, because that command is the file pi.cmd. Set PI_PACKAGE_DIR to the folder of @earendil-works/pi-coding-agent. For an npm installation: the output of "npm root -g", then \\@earendil-works\\pi-coding-agent.');
	}
	return { command: "pi", prefix: [], how: "pi" };
}

/** Looks at this computer: PI_PACKAGE_DIR, the global npm directory, and the place of the "pi" command. */
export function findPiPackage(env = process.env) {
	let npmRoot;
	try {
		// execSync uses a shell. On Windows the shell finds npm.cmd.
		npmRoot = execSync("npm root -g", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {}
	const commandPaths = [];
	try {
		const found = execFileSync(process.platform === "win32" ? "where" : "which", ["pi"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
		for (const line of found.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
			commandPaths.push(line);
			try {
				commandPaths.push(realpathSync(line));
			} catch {}
		}
	} catch {}
	for (const dir of packageCandidates({ packageDirSetting: env.PI_PACKAGE_DIR, npmRoot, commandPaths })) {
		const found = readPiPackage(dir);
		if (found) return found;
	}
	return undefined;
}
