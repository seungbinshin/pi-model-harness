// Test-only pi extension for the check T19c. tests/run.mjs copies it into the agent directory of that check.
// The command /tree-back moves the session to the first assistant reply of the current branch, as /tree does in the
// terminal UI. RPC mode has no /tree, so the check uses this command. At the end it shows "tree-back done".
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	pi.registerCommand("tree-back", {
		description: "Test only: go to the first assistant reply of this branch",
		handler: async (_args, ctx) => {
			const target = ctx.sessionManager.getBranch().find((entry) => entry.type === "message" && entry.message.role === "assistant");
			const result = target ? await ctx.navigateTree(target.id) : { cancelled: true };
			ctx.ui.notify(`tree-back ${result.cancelled ? "cancelled" : "done"}`, "info");
		},
	});
}
