// Thin wrapper around the forked `jerry` binary. This is the ONLY place in
// the extension that shells out to jerry; everything else deals in typed
// JS objects. See ../../docs/plan.md for the overall architecture.
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { getPreferenceValues } from "@vicinae/api";
import type {
	AniListListStatus,
	AnimeListEntry,
	AnimeSearchResult,
	ContinueWatchingEntry,
	EpisodesResult,
	JerryCliError,
	PlaybackTarget,
	UpdatedListEntry,
} from "./types";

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
	return prefs.defaultProvider?.trim() || "miruro";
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

/**
 * Non-interactive episode-candidate resolution via `--episodes-json`.
 * Defaults to miruro on the fork side; allanime is kept as a legacy fallback
 * (it breaks whenever AllAnime rotates its AES key, which was the reason
 * for moving to miruro as the default). Other providers return a
 * JerryCliError which surfaces as a thrown JerryCliExecError here.
 */
export async function getEpisodes(
	mediaId: number,
	provider: string = defaultProvider(),
): Promise<EpisodesResult> {
	return runJerryJson<EpisodesResult>([
		"--episodes-json",
		"--media-id",
		String(mediaId),
		"--provider",
		provider,
	]);
}

/**
 * Non-interactive AniList "continue watching" list (CURRENT/REPEATING)
 * via the fork's `--continue-json` flag. Requires the user to already have
 * an AniList token cached by jerry (either from a prior interactive run,
 * or jerry will prompt on stdin the first time this is called from a
 * terminal -- it CANNOT prompt when spawned headlessly by Vicinae, so a
 * missing-token error here should be surfaced as "run `jerry` once
 * interactively to sign in to AniList").
 */
export async function getContinueWatching(): Promise<ContinueWatchingEntry[]> {
	return runJerryJson<ContinueWatchingEntry[]>(["--continue-json"]);
}

/**
 * Non-interactive full/filtered AniList list via `--list-json`, for the
 * "Update Anime Info" command. Pass a status to filter server-side (less
 * data over the pipe); omit for every status at once.
 */
export async function getAnimeList(
	status?: AniListListStatus,
): Promise<AnimeListEntry[]> {
	const args = ["--list-json"];
	if (status) args.push("--list-status", status);
	return runJerryJson<AnimeListEntry[]>(args);
}

/**
 * Non-interactive partial update (progress/status/score) of an AniList list
 * entry via `--update-entry-json`. Only pass the fields you want changed;
 * jerry's SaveMediaListEntry mutation leaves the rest untouched.
 */
export async function updateListEntry(
	mediaId: number,
	fields: {
		progress?: number;
		status?: AniListListStatus;
		score?: number;
	},
): Promise<UpdatedListEntry> {
	const args = ["--update-entry-json", "--media-id", String(mediaId)];
	if (fields.progress != null) args.push("--set-progress", String(fields.progress));
	if (fields.status) args.push("--set-status", fields.status);
	if (fields.score != null) args.push("--set-score", String(fields.score));
	return runJerryJson<UpdatedListEntry>(args);
}

/**
 * Launches mpv via the fork's `--play` flag. `jerry.sh`'s mpv playback path
 * (play_video()) blocks the whole script in the foreground until mpv exits
 * (then writes resume-position history) — so this process is intentionally
 * spawned DETACHED and unref()'d rather than execFile'd: a typical episode
 * runs 20+ minutes and must not be killed by an RPC timeout or by Vicinae's
 * extension host exiting. Errors occurring before mpv actually launches
 * (bad media-id, missing jerry, provider error) are still caught by reading
 * a short grace-period of stderr.
 */
export async function play(target: PlaybackTarget): Promise<void> {
	const args = [
		"--play",
		"--media-id",
		String(target.mediaId),
		"--provider",
		target.provider,
		"--episode-id",
		target.episodeId,
		"--episode-number",
		String(target.episodeNumber),
	];
	if (target.episodesTotal != null) {
		args.push("--episodes-total", String(target.episodesTotal));
	}
	if (target.translationType) {
		args.push("--translation-type", target.translationType);
	}
	const bin = binaryPath();

	return new Promise<void>((resolve, reject) => {
		const child = spawn(bin, args, {
			detached: true,
			stdio: ["ignore", "ignore", "pipe"],
		});

		let stderrBuf = "";
		let settled = false;
		child.stderr?.on("data", (chunk) => {
			stderrBuf += chunk.toString();
		});

		const graceTimer = setTimeout(() => {
			if (settled) return;
			settled = true;
			child.unref();
			resolve();
		}, 4000);

		child.once("error", (err) => {
			if (settled) return;
			settled = true;
			clearTimeout(graceTimer);
			reject(new JerryCliExecError(err.message, stderrBuf));
		});

		child.once("exit", (code) => {
			if (settled) return;
			settled = true;
			clearTimeout(graceTimer);
			if (code !== 0) {
				let parsedError: JerryCliError | undefined;
				try {
					parsedError = JSON.parse(stderrBuf.trim().split("\n").pop() ?? "");
				} catch {
					// not JSON — fall through to the raw stderr below.
				}
				reject(
					new JerryCliExecError(
						parsedError?.error ?? `jerry --play exited with code ${code}`,
						stderrBuf,
					),
				);
			} else {
				resolve();
			}
		});
	});
}

export { JerryCliExecError };
