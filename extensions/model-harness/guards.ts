/**
 * The guards of one run (one user input): reply repair and the turn budget.
 * This file has no pi import. Node.js can load it directly (tests and scripts).
 */
import type { Profile } from "./profile.ts";

const LOOKS_LIKE_TOOL_CALL = /<tool_call>|<function=|<invoke |"arguments"\s*:\s*\{/;
const EMPTY_REPAIR = "HARNESS-REPAIR: Your last reply had no tool call and no text. Continue the task: send the next tool call or the final answer.";
const TEXT_REPAIR = "HARNESS-REPAIR: Your last reply has a tool call as plain text. No tool ran. Send the same call again as a tool call.";

/** Text with the form of a tool call: <tool_call>, <function=, "<invoke ", or "arguments" followed by ": {". */
export function looksLikeToolCall(text: string): boolean {
	return LOOKS_LIKE_TOOL_CALL.test(text);
}

/** The facts of one turn end. */
export interface TurnFacts {
	completed: boolean; // the turn was not stopped by an error or an abort
	toolResultCount: number;
	text: string; // the text of the reply
	hasToolCall: boolean; // the reply has a structured tool call
}

/** What to send to the model. count: the repair number, or the turn number for budget_soft. */
export interface GuardAction {
	kind: "repair_empty_response" | "repair_tool_call_as_text" | "budget_soft";
	instruction: string;
	count: number;
}

export class RunGuards {
	turns = 0;
	private warned = false;
	private textRepairs = 0;
	private emptyRepairs = 0;

	/** A new run: all counters to 0. */
	reset(): void {
		this.turns = 0;
		this.warned = false;
		this.textRepairs = 0;
		this.emptyRepairs = 0;
	}

	/** Counts the turn. Gives a repair for a reply that has no tool result, or the soft limit for a turn with tool results. */
	onTurnEnd(turn: TurnFacts, profile: Profile | undefined): GuardAction | undefined {
		this.turns++;
		return this.repair(turn, profile) ?? this.softLimit(turn, profile);
	}

	/** A value means: block the call and end the run. */
	onToolCall(profile: Profile | undefined): { reason: string; turns: number } | undefined {
		const hard = profile?.budget?.hardTurns ?? 0;
		if (!hard || this.turns < hard) return undefined;
		return { reason: "Turn budget is used. Give the final answer now.", turns: this.turns };
	}

	// Repair: the reply has no tool call and no text, or it has a tool call as plain text. Ask again.
	private repair(turn: TurnFacts, profile: Profile | undefined): GuardAction | undefined {
		if (!turn.completed || turn.toolResultCount > 0) return undefined;
		if (!turn.hasToolCall && turn.text.trim() === "" && this.emptyRepairs < (profile?.repair?.emptyResponse ?? 0)) {
			this.emptyRepairs++;
			return { kind: "repair_empty_response", instruction: EMPTY_REPAIR, count: this.emptyRepairs };
		}
		if (looksLikeToolCall(turn.text) && this.textRepairs < (profile?.repair?.toolCallAsText ?? 0)) {
			this.textRepairs++;
			return { kind: "repair_tool_call_as_text", instruction: TEXT_REPAIR, count: this.textRepairs };
		}
		return undefined;
	}

	// Soft limit: one instruction to stop checking.
	private softLimit(turn: TurnFacts, profile: Profile | undefined): GuardAction | undefined {
		const soft = profile?.budget?.softTurns ?? 0;
		if (!soft || this.warned || this.turns < soft || turn.toolResultCount === 0) return undefined;
		this.warned = true;
		return { kind: "budget_soft", instruction: `HARNESS-BUDGET-REACHED after ${this.turns} turns. Stop checks. State the result and what is not verified.`, count: this.turns };
	}
}
