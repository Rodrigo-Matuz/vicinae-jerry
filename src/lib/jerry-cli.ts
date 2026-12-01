// Thin wrapper around the forked `jerry` binary. This is the ONLY place in
// the extension that shells out to jerry; everything else deals in typed
// JS objects. See ../../docs/plan.md for the overall architecture.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getPreferenceValues } from "@vicinae/api";
import type { AnimeSearchResult, JerryCliError } from "./types";

const execFileAsync = promisify(execFile);

interface JerryPreferences {
	jerryBinaryPath?: string;
	defaultProvider?: string;
}

function binaryPath(): string {
	const prefs = getPreferenceValues<JerryPreferences>();
	return prefs.jerryBinaryPath?.trim() || "jerry";
}

export function defaultProvider(): string {
	const prefs = getPreferenceValues<JerryPreferences>();
	return prefs.defaultProvider?.trim() || "allanime";
}

class JerryCliExecError extends Error {
	constructor(
		message: string,
		public readonly stderr: string,
	) {
		super(message);
		this.name = "JerryCliExecError";
	}
}

async function runJerryJson<T>(args: string[]): Promise<T> {
	const bin = binaryPath();
	try {
		const { stdout } = await execFileAsync(bin, args, {
			timeout: 20_000,
			maxBuffer: 10 * 1024 * 1024,
		});
		return JSON.parse(stdout) as T;
	} catch (err: any) {
		const stderr: string = err?.stderr ?? "";
		let parsedError: JerryCliError | undefined;
		try {
			parsedError = JSON.parse(stderr.trim().split("\n").pop() ?? "");
		} catch {
			// stderr wasn't JSON (e.g. a missing-binary ENOENT) — fall through.
		}
		const message =
			parsedError?.error ??
			err?.message ??
			`jerry exited with an error (args: ${args.join(" ")})`;
		throw new JerryCliExecError(message, stderr);
	}
}

/**
 * Non-interactive AniList search via the fork's `--search-json` flag.
 * Throws JerryCliExecError on failure (missing binary, missing jq, network, etc).
 */
export async function searchAnime(query: string): Promise<AnimeSearchResult[]> {
	if (!query.trim()) return [];
	return runJerryJson<AnimeSearchResult[]>(["--search-json", query]);
}

export { JerryCliExecError };
