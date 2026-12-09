// Parts of an evaluation task set that the runner and the validator share: the task selection, the score that a check writes,
// and the files that a task asks the runner to keep.
import { copyFileSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";

/**
 * The tasks that the patterns of --tasks select, in the order of the patterns.
 * A pattern that ends with "*" is a prefix: its matches come sorted by name. "*" alone is every task.
 * A name without "*" passes as it is (the caller reports a task that is not there). A repeated task is kept one time.
 * Throws for a "*" in another place and for a prefix that matches no task.
 * @param {string[]} all the task ids of the task set
 * @param {string[]} patterns
 * @returns {string[]}
 */
export function selectTasks(all, patterns) {
	const sorted = [...all].sort();
	const out = [];
	for (const pattern of patterns) {
		const star = pattern.indexOf("*");
		if (star === -1) {
			if (!out.includes(pattern)) out.push(pattern);
			continue;
		}
		if (star !== pattern.length - 1) throw new Error(`the task pattern ${pattern} can have "*" at the end only`);
		const prefix = pattern.slice(0, -1);
		const matches = sorted.filter((id) => id.startsWith(prefix));
		if (matches.length === 0) throw new Error(`no task matches ${pattern}`);
		for (const id of matches) if (!out.includes(id)) out.push(id);
	}
	return out;
}

/**
 * The score that a check wrote to $SCORE_FILE: "passed/total" on the first line.
 * null when the text is not a score: total must be 1 or more, and passed must not be more than total.
 * @param {string} text
 * @returns {{ passed: number, total: number } | null}
 */
export function parseScore(text) {
	const match = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(text.split(/\r?\n/)[0] ?? "");
	if (!match) return null;
	const passed = Number(match[1]);
	const total = Number(match[2]);
	return total >= 1 && passed <= total ? { passed, total } : null;
}

const MAX_ARTIFACT_PATHS = 20;

/**
 * The paths of an artifacts.txt: one path for each line, relative to the work directory, with "/" between the parts.
 * Blank lines and lines that start with "#" are ignored.
 * Throws for a path that can leave the work directory (absolute, a drive letter, a back slash, an empty part, "." or "..") and for more than 20 paths.
 * @param {string} text
 * @returns {string[]}
 */
export function parseArtifactList(text) {
	const paths = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		const parts = line.split("/");
		if (line.includes("\\") || /^[A-Za-z]:/.test(line) || parts.some((part) => part === "" || part === "." || part === "..")) {
			throw new Error(`artifacts.txt: "${line}" is not a relative path inside the work directory`);
		}
		paths.push(line);
	}
	if (paths.length > MAX_ARTIFACT_PATHS) throw new Error(`artifacts.txt: ${paths.length} paths. A task can keep ${MAX_ARTIFACT_PATHS} paths at most`);
	return paths;
}

/**
 * Copies the listed files of the work directory to destDir/<path>. A path is copied only when it is a regular file
 * (not a directory, not a symbolic link: a link can point outside the work directory) of maxBytes or less.
 * destDir is made only when a file is copied.
 * @param {string} workDir
 * @param {string} destDir
 * @param {string[]} paths from parseArtifactList
 * @param {{ maxBytes?: number }} [options] default 5 MiB
 * @returns {number} the number of copied files
 */
export function copyArtifacts(workDir, destDir, paths, { maxBytes = 5 * 1024 * 1024 } = {}) {
	let copied = 0;
	for (const path of paths) {
		const from = join(workDir, ...path.split("/"));
		let stat;
		let inside;
		try {
			stat = lstatSync(from);
			// A directory of the path can be a link too. The real path of the file must be in the real work directory.
			const fromWork = relative(realpathSync(workDir), realpathSync(from));
			inside = fromWork !== "" && !fromWork.startsWith("..") && !isAbsolute(fromWork);
		} catch {
			continue; // the model did not write the file
		}
		if (!inside || !stat.isFile() || stat.size > maxBytes) continue;
		const to = join(destDir, ...path.split("/"));
		mkdirSync(dirname(to), { recursive: true });
		copyFileSync(from, to);
		copied++;
	}
	return copied;
}
