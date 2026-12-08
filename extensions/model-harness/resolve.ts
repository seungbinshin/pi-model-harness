/**
 * Served id (alias) -> underlying model name -> profile, and the request for the served model list.
 * This file has no pi import. Node.js can load it directly (tests and scripts).
 */
import type { Profile } from "./profile.ts";
import { matchProfile } from "./profile.ts";

export interface ServedModel {
	id: string; // the id that the user selects (an alias)
	root?: string; // the model name that the endpoint reports for the id
	limit?: number; // the context limit that the endpoint reports for the id
}

export type Discovery = { ok: true; models: ServedModel[] } | { ok: false; reason: string };

// Names that OpenAI-compatible servers use for the context limit of a served model (vLLM: max_model_len).
const LIMIT_FIELDS = ["max_model_len", "context_length", "context_window"];

/** "$NAME" or "${NAME}" reads an environment variable (not set: ""), as pi does for provider keys. Other text stays. */
export function envRef(value: string, env: Record<string, string | undefined> = process.env): string {
	return /^\$\{?\w+\}?$/.test(value) ? (env[value.replace(/[${}]/g, "")] ?? "") : value;
}

const reasonOf = (error: unknown): string => {
	const e = (error ?? {}) as { message?: string; cause?: { code?: string } };
	return e.cause?.code ? `${e.message}: ${e.cause.code}` : (e.message ?? String(error));
};

/**
 * The entries of an OpenAI model list. An entry without a text id is skipped. root: only when it is text and differs from the id.
 * limit: the first number above 0 of max_model_len, context_length, context_window. Throws Error('the reply has no "data" list').
 */
export function parseModelList(body: unknown): ServedModel[] {
	const data = (body as { data?: unknown } | null | undefined)?.data;
	if (!Array.isArray(data)) throw new Error('the reply has no "data" list');
	const models: ServedModel[] = [];
	for (const m of data as Array<Record<string, unknown> | null>) {
		if (typeof m?.id !== "string") continue;
		const model: ServedModel = { id: m.id };
		if (typeof m.root === "string" && m.root !== m.id) model.root = m.root;
		const limit = LIMIT_FIELDS.map((field) => m[field]).find((v) => typeof v === "number" && v > 0);
		if (limit) model.limit = limit as number;
		models.push(model);
	}
	return models;
}

/** GET <baseUrl>/models with a time limit (default 3000 ms). Never throws. reason: "HTTP 404", "fetch failed: ECONNREFUSED", the timeout message. */
export async function discoverModels(
	baseUrl: string,
	options: { apiKey?: string; headers?: Record<string, string>; timeoutMs?: number; fetchFn?: typeof fetch } = {},
): Promise<Discovery> {
	try {
		const headers: Record<string, string> = {};
		for (const [name, value] of Object.entries(options.headers ?? {})) headers[name] = envRef(value);
		if (options.apiKey) headers.authorization = `Bearer ${envRef(options.apiKey)}`;
		const fetchFn = options.fetchFn ?? fetch;
		const response = await fetchFn(`${baseUrl.replace(/\/$/, "")}/models`, {
			headers,
			signal: AbortSignal.timeout(options.timeoutMs ?? 3000),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return { ok: true, models: parseModelList(await response.json()) };
	} catch (error) {
		return { ok: false, reason: reasonOf(error) };
	}
}

export class Resolver {
	private readonly profiles: Profile[];
	private readonly fallback: Profile;
	private readonly aliases: Record<string, string>;
	private readonly ids: string[] = []; // ids that the user can select: the endpoint list, then ids that are only in aliases.json
	private readonly reported = new Map<string, string>(); // served id -> model name that the endpoint reports ("root", or "model" in a response)
	private readonly limits = new Map<string, number>(); // served id -> context limit that the endpoint reports

	constructor(options: { profiles: Profile[]; fallback: Profile; served: ServedModel[]; aliases: Record<string, string> }) {
		this.profiles = options.profiles;
		this.fallback = options.fallback;
		this.aliases = options.aliases;
		for (const model of options.served) {
			this.ids.push(model.id);
			if (model.root !== undefined) this.reported.set(model.id, model.root);
			if (model.limit !== undefined) this.limits.set(model.id, model.limit);
		}
		// An id that is only in aliases.json stays selectable: a proxy can accept an alias that it does not list.
		for (const id of Object.keys(this.aliases)) if (!this.ids.includes(id)) this.ids.push(id);
	}

	/** The endpoint order, then the ids that are only in aliases. */
	servedIds(): string[] {
		return [...this.ids];
	}

	has(servedId: string): boolean {
		return this.ids.includes(servedId);
	}

	// Name candidates of a served id, in the order of trust: the live endpoint name, aliases.json, the id itself.
	// The first candidate that matches a profile decides. So aliases.json corrects an endpoint name that matches nothing.
	private candidates(servedId: string): string[] {
		return [this.reported.get(servedId), this.aliases[servedId], servedId].filter((name): name is string => typeof name === "string");
	}

	/** The profile of the first candidate that matches: endpoint name, alias target, the id. No match: the fallback profile. */
	profileFor(servedId: string): Profile {
		for (const name of this.candidates(servedId)) {
			const profile = matchProfile(this.profiles, name);
			if (profile) return profile;
		}
		return this.fallback;
	}

	/** The name that decided the profile. With no match: the first candidate. */
	underlying(servedId: string): string {
		const names = this.candidates(servedId);
		return names.find((name) => matchProfile(this.profiles, name)) ?? names[0];
	}

	/** Served ids whose profile kind is "chat" or not set. Embedding and reranker models are not chat models. */
	chatModelIds(): string[] {
		return this.ids.filter((id) => (this.profileFor(id).kind ?? "chat") === "chat");
	}

	limitOf(servedId: string): number | undefined {
		return this.limits.get(servedId);
	}

	/**
	 * Records a model name that a response reports for a served id. Gives true only when profileFor(servedId) changed.
	 * A name that is equal to the id, equal to the recorded name, or that matches no profile changes nothing.
	 * A name that matches the same profile is recorded, and gives false.
	 */
	noteReported(servedId: string, reported: string): boolean {
		if (reported === servedId || this.reported.get(servedId) === reported) return false;
		const next = matchProfile(this.profiles, reported);
		if (!next) return false;
		const before = this.profileFor(servedId);
		this.reported.set(servedId, reported);
		return next.id !== before.id;
	}
}
