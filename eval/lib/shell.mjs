// The bash that runs the setup.sh and check.sh files of an evaluation task, and the call that runs one file.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** The git.exe files that "where git" prints. No result gives []. */
function whereGitOnPath() {
	try {
		const out = execFileSync("where", ["git"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true, timeout: 5000 });
		return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	} catch {
		return [];
	}
}

/**
 * The bash that runs setup.sh and check.sh.
 * Order: the explicit path. On Windows: %ProgramFiles%\Git\bin\bash.exe, then %ProgramFiles(x86)%\Git\bin\bash.exe, then <Git root>\bin\bash.exe
 * for each git.exe that whereGit() gives (<Git root>\cmd\git.exe or <Git root>\bin\git.exe). On other systems: "bash".
 * Throws an Error that names --shell when the explicit path is not there, or when no Git Bash is found on Windows:
 * the "bash" of the Windows PATH is often the WSL launcher, and that cannot run a script with a Windows path. pi finds its bash in the same order.
 * @param {{ explicit?: string, platform?: string, env?: Record<string, string | undefined>, exists?: (path: string) => boolean, whereGit?: () => string[] }} [options]
 * @returns {string}
 */
export function findBash({ explicit, platform = process.platform, env = process.env, exists = existsSync, whereGit = whereGitOnPath } = {}) {
	if (explicit) {
		if (exists(explicit)) return explicit;
		throw new Error(`The bash of --shell is not there: ${explicit}. Give the path of a bash program with --shell.`);
	}
	if (platform !== "win32") return "bash";
	const p = path.win32;
	const tried = [];
	for (const dir of [env.ProgramFiles, env["ProgramFiles(x86)"]]) {
		if (!dir) continue;
		const bash = p.join(dir, "Git", "bin", "bash.exe");
		tried.push(bash);
		if (exists(bash)) return bash;
	}
	for (const git of whereGit()) {
		const folder = p.basename(p.dirname(git)).toLowerCase();
		if (folder !== "cmd" && folder !== "bin") continue;
		const bash = p.join(p.dirname(p.dirname(git)), "bin", "bash.exe");
		tried.push(bash);
		if (exists(bash)) return bash;
	}
	throw new Error(
		`No Git Bash was found (tried: ${tried.join(", ") || "no Program Files folder, no git on PATH"}). ` +
			"The bash of the Windows PATH is often the WSL launcher, and it cannot run a script with a Windows path. " +
			"Install Git for Windows, or give the path of Git Bash with --shell.",
	);
}

/**
 * Runs a script file with bash: spawnSync(bash, [file], { cwd, env, timeout }).
 * Gives the exit status, timedOut, and the last 500 characters of stderr. stdout is not kept.
 * A bash that cannot start gives status null and the cause in stderrTail.
 * @param {string} bash
 * @param {string} file
 * @param {{ cwd: string, env: Record<string, string | undefined>, timeoutMs: number }} options
 * @returns {{ status: number | null, timedOut: boolean, stderrTail: string }}
 */
export function runScript(bash, file, { cwd, env, timeoutMs }) {
	const result = spawnSync(bash, [file], { cwd, env, timeout: timeoutMs, stdio: ["ignore", "ignore", "pipe"], encoding: "utf8", windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
	const timedOut = result.error?.code === "ETIMEDOUT";
	if (result.error && !timedOut) return { status: null, timedOut: false, stderrTail: `bash did not run the script (${result.error.message})`.slice(-500) };
	return { status: result.status, timedOut, stderrTail: (result.stderr ?? "").slice(-500) };
}
