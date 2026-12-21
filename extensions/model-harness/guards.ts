/**
 * The guards of one run (one user input): reply repair and the turn budget.
 * This file has no pi import. Node.js can load it directly (tests and scripts).
 */
import type { Profile } from "./profile.ts";

const EMPTY_REPAIR = "HARNESS-REPAIR: Your last reply had no tool call and no text. Continue the task: send the next tool call or the final answer.";
const TEXT_REPAIR = "HARNESS-REPAIR: Your last reply has a tool call as plain text. No tool ran. Send the same call again as a tool call.";

/** Detect a call on its own line, excluding fenced examples and inline references in prose. */
export function looksLikeToolCall(text: string): boolean {
	const body = text.trim();
	if (body.includes("<")) {
		let fence = "";
		for (const line of body.split("\n")) {
			const start = line.trimStart();
			if (fence) {
				if (start.startsWith(fence)) fence = "";
			} else if (start.startsWith("```") || start.startsWith("~~~")) fence = start.slice(0, 3);
			else if (/^<(?:tool_call>|function=|invoke\s)/.test(start)) return true;
		}
	}
	if (!/^[{\[]/.test(body) || !body.includes('"arguments"')) return false;
	try {
		const data = JSON.parse(body);
		const calls = Array.isArray(data) ? data : [data];
		return calls.length > 0 && calls.every((entry) => {
			const call = entry?.function ?? entry;
			return typeof call?.name === "string" && call.name.trim() !== "" && !!call.arguments && typeof call.arguments === "object" && !Array.isArray(call.arguments);
		});
	} catch {
		return false;
	}
}

export interface TurnFacts {
	completed: boolean;
	toolResultCount: number;
	text: string;
	hasToolCall: boolean;
}

type RepairKind = "emptyResponse" | "toolCallAsText";
export interface RepairFailure {
	kind: RepairKind;
	reason: "exhausted" | "hard_limit" | "error" | "aborted";
	repairs: number;
}

/** Only instructions request a continuation. A failure is terminal. */
export type GuardAction =
	| { kind: "repair_empty_response" | "repair_tool_call_as_text" | "budget_soft"; instruction: string; count: number }
	| { kind: "repair_failed"; failure: RepairFailure };

export class RunGuards {
	turns = 0;
	private warned = false;
	private repairs = { emptyResponse: 0, toolCallAsText: 0 };
	private pending?: RepairKind;
	private terminal?: RepairFailure;

	reset(): void {
		this.turns = 0;
		this.warned = false;
		this.repairs = { emptyResponse: 0, toolCallAsText: 0 };
		this.pending = undefined;
		this.terminal = undefined;
	}

	// At message_end pi can still change the assistant's stop reason. Do not charge a retry until turn_end.
	private planRepair(turn: TurnFacts, profile: Profile | undefined): RepairKind | RepairFailure | undefined {
		if (!profile?.repair || !turn.completed || turn.hasToolCall || turn.toolResultCount > 0) return undefined;
		const kind = !turn.text.trim() ? "emptyResponse" : looksLikeToolCall(turn.text) ? "toolCallAsText" : undefined;
		if (!kind) return undefined;
		const limit = profile.repair[kind] ?? 0;
		// A disabled kind never starts a repair. If a retry changes to that kind, it still failed.
		if (!limit && !this.pending) return undefined;
		const repairs = this.repairs[kind];
		if (repairs >= limit) return { kind, repairs, reason: "exhausted" };
		const hard = profile.budget?.hardTurns;
		if (hard && this.turns + 1 >= hard) return { kind, repairs, reason: "hard_limit" };
		return kind;
	}

	/** Save the cause before pi turns the final malformed reply into an error turn. */
	onAssistantEnd(turn: TurnFacts, profile: Profile | undefined): RepairFailure | undefined {
		const plan = this.planRepair(turn, profile);
		this.terminal = typeof plan === "object" ? plan : undefined;
		return this.terminal;
	}

	onTurnEnd(turn: TurnFacts, profile: Profile | undefined): GuardAction | undefined {
		const plan = this.terminal ?? this.planRepair(turn, profile);
		this.terminal = undefined;
		this.turns++;
		if (typeof plan === "object") {
			this.pending = undefined;
			return { kind: "repair_failed", failure: plan };
		}
		// pi can retry provider errors on its own. Keep the pending repair until success or final settlement.
		if (!turn.completed) return undefined;
		this.pending = plan;
		if (plan === "emptyResponse") return { kind: "repair_empty_response", instruction: EMPTY_REPAIR, count: ++this.repairs[plan] };
		if (plan === "toolCallAsText") return { kind: "repair_tool_call_as_text", instruction: TEXT_REPAIR, count: ++this.repairs[plan] };
		return this.softLimit(turn, profile);
	}

	/** A provider error or cancellation can end a repair without another completed reply. */
	onSettled(aborted: boolean): RepairFailure | undefined {
		const kind = this.pending;
		this.pending = undefined;
		if (kind) return { kind, repairs: this.repairs[kind], reason: aborted ? "aborted" : "error" };
	}

	/** A value means: block the call and end the run. */
	onToolCall(profile: Profile | undefined): { reason: string; turns: number } | undefined {
		const hard = profile?.budget?.hardTurns ?? 0;
		if (!hard || this.turns < hard) return undefined;
		return { reason: "Turn budget is used. Give the final answer now.", turns: this.turns };
	}

	private softLimit(turn: TurnFacts, profile: Profile | undefined): GuardAction | undefined {
		const soft = profile?.budget?.softTurns ?? 0;
		if (!soft || this.warned || this.turns < soft || turn.toolResultCount === 0) return undefined;
		if (this.onToolCall(profile)) return undefined;
		this.warned = true;
		return { kind: "budget_soft", instruction: `HARNESS-BUDGET-REACHED after ${this.turns} turns. Stop checks. State the result and what is not verified.`, count: this.turns };
	}
}
