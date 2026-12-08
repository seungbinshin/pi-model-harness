/**
 * parallel_execute: one tool call that runs several tool calls at the same time.
 * For models whose parallel tool calls are not stable.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export function registerParallelExecute(pi: ExtensionAPI, log: (record: Record<string, unknown>) => void): void {
	pi.registerTool({
		name: "parallel_execute",
		label: "Parallel execute",
		description: "Run several independent tool calls at the same time. Each item names a tool and its arguments.",
		promptSnippet: "Run several independent tool calls at the same time",
		promptGuidelines: ["Use parallel_execute when two or more tool calls do not depend on each other."],
		defaultActive: false,
		parameters: Type.Object({
			calls: Type.Array(Type.Object({ tool: Type.String(), args: Type.Record(Type.String(), Type.Any()) }), {
				minItems: 1,
				maxItems: 8,
			}),
		}),
		async execute(_id, params, signal, _onUpdate, ctx) {
			const started = Date.now();
			const results = await Promise.all(
				params.calls.map(async (call) => {
					if (call.tool === "parallel_execute") return { isError: true, text: "Nested parallel_execute is not permitted." };
					const outcome = await ctx.executeTool(call.tool, call.args, { signal });
					const text = outcome.result.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("");
					return { isError: outcome.isError, text };
				}),
			);
			const text = results
				.map((r, i) => `<result index="${i}" tool="${params.calls[i].tool}" status="${r.isError ? "error" : "ok"}">\n${r.text}\n</result>`)
				.join("\n");
			log({ event: "parallel_execute", calls: results.length, errors: results.filter((r) => r.isError).length, ms: Date.now() - started });
			return { content: [{ type: "text", text }], details: { ms: Date.now() - started, count: results.length } };
		},
	});
}
