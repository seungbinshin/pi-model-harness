// Reads the front matter of files with the reader of the installed pi package, in a process of its own.
// pi's subagent example reads agent definitions with this reader (a full YAML reader). A file that the reader refuses stops the
// subagent tool for every agent, so the delegation testbench must read the files in the same way.
// Usage: node pi-frontmatter.mjs <main file of the pi package> <file>...
// Output: one JSON list. For each file: { file, frontmatter, body }, or { file, error } when the file cannot be read.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [main, ...files] = process.argv.slice(2);
const { parseFrontmatter } = await import(pathToFileURL(main).href);
if (typeof parseFrontmatter !== "function") throw new Error("the pi package has no parseFrontmatter");
const out = files.map((file) => {
	try {
		const { frontmatter, body } = parseFrontmatter(readFileSync(file, "utf-8"));
		return { file, frontmatter, body };
	} catch (error) {
		return { file, error: String(error?.message ?? error) };
	}
});
process.stdout.write(JSON.stringify(out));
