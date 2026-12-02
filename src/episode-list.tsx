import {
	Action,
	ActionPanel,
	Color,
	Icon,
	List,
	PopToRootType,
	closeMainWindow,
	showToast,
	Toast,
} from "@vicinae/api";
import { useEffect, useState } from "react";
import { JerryCliExecError, getEpisodes, play } from "./lib/jerry-cli";
import type { EpisodeCandidate, EpisodesResult } from "./lib/types";

interface Props {
	mediaId: number;
	title: string;
	provider?: string;
	/** Jump the episode-number list's selection to this episode (e.g. from
	 * AniList's "continue watching" nextEpisode), instead of defaulting to
	 * episode 1 / top of the list. */
	initialEpisode?: number;
}

function errorMessage(err: unknown): string {
	if (err instanceof JerryCliExecError) return err.message;
	if (err instanceof Error) return err.message;
	return "Unknown error";
}

/**
 * Episode list for a resolved AniList media id. `--episodes-json` currently
 * returns provider SHOW candidates (not individual episodes — AllAnime, like
 * most providers, exposes a count rather than per-episode titles), so this
 * view shows: pick the right show candidate, then pick an episode number
 * from 1..episodeCount. See docs/plan.md §1.3/§2.2 for the schema notes and
 * why a true per-episode list isn't available from AllAnime.
 */
export default function EpisodeList({ mediaId, title, provider, initialEpisode }: Props) {
	const [data, setData] = useState<EpisodesResult | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const [selectedShowId, setSelectedShowId] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		setIsLoading(true);
		getEpisodes(mediaId, provider)
			.then((result) => {
				if (cancelled) return;
				setData(result);
				if (result.candidates.length === 1) {
					setSelectedShowId(result.candidates[0].providerShowId);
				}
			})
			.catch((err) => {
				if (cancelled) return;
				showToast({
					title: "Could not resolve episodes",
					message: errorMessage(err),
					style: Toast.Style.Failure,
				});
			})
			.finally(() => {
				if (!cancelled) setIsLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [mediaId, provider]);

	const selectedCandidate: EpisodeCandidate | undefined = data?.candidates.find(
		(c) => c.providerShowId === selectedShowId,
	);

	async function handlePlay(episodeNumber: number) {
		if (!selectedCandidate || !data) return;
		const toast = await showToast({
			title: "Launching mpv…",
			style: Toast.Style.Animated,
		});
		try {
			await play({
				mediaId,
				provider: data.provider,
				episodeId: selectedCandidate.providerShowId,
				episodeNumber,
				episodesTotal: selectedCandidate.episodeCount,
			});
			toast.style = Toast.Style.Success;
			toast.title = `Playing episode ${episodeNumber}`;
			// mpv launched successfully (play() only resolves once jerry's
			// --play has survived its startup grace period without erroring) --
			// get out of the way instead of leaving the user to mash Escape
			// back through the episode list -> candidate list -> search grid.
			// Force Immediate: the user's "pop to root" setting may be
			// Suspended (the default for most extensions, so e.g. clipboard
			// history reopens where you left off) -- but that would leave
			// THIS episode list as the root view, so next time the user
			// opens Vicinae for completely unrelated reasons (launching any
			// other app) they'd land back on "pick an episode" instead of
			// the normal search. Playing an episode is a one-shot action,
			// never something to resume into, so always reset to the root
			// search regardless of that setting.
			await closeMainWindow({ popToRootType: PopToRootType.Immediate });
		} catch (err) {
			toast.style = Toast.Style.Failure;
			toast.title = "Playback failed";
			toast.message = errorMessage(err);
		}
	}

	// Step 1: no show candidate picked yet (or more than one match) — let the
	// user disambiguate first, same as the interactive flow's launcher() prompt.
	if (!selectedCandidate) {
		return (
			<List isLoading={isLoading} navigationTitle={title}>
				{(data?.candidates ?? []).length === 0 && !isLoading ? (
					<List.EmptyView
						icon={Icon.Exclamationmark}
						title="No episode sources found"
					/>
				) : (
					data?.candidates.map((c) => (
						<List.Item
							key={c.providerShowId}
							id={c.providerShowId}
							title={c.title}
							subtitle={
								c.episodeCount != null ? `${c.episodeCount} episodes` : undefined
							}
							icon={Icon.NumberedList}
							actions={
								<ActionPanel>
									<Action
										title="Select"
										icon={Icon.ArrowRight}
										onAction={() => setSelectedShowId(c.providerShowId)}
									/>
								</ActionPanel>
							}
						/>
					))
				)}
			</List>
		);
	}

	// Step 2: episode number list for the selected show candidate.
	const episodeCount = selectedCandidate.episodeCount ?? 0;
	const episodeNumbers = Array.from({ length: episodeCount }, (_, i) => i + 1);

	return (
		<List navigationTitle={`${title} — ${selectedCandidate.title}`}>
			{episodeNumbers.length === 0 ? (
				<List.EmptyView
					icon={Icon.Exclamationmark}
					title="No episode count reported by this provider"
				/>
			) : (
				episodeNumbers.map((n) => (
					<List.Item
						key={n}
						id={String(n)}
						title={`Episode ${n}`}
						icon={Icon.Play}
						// `List` has no built-in "scroll to / preselect this item"
						// prop, so the best available signal for "this is where
						// you left off" is the `active` dot + a Next Up tag —
						// both visible without needing focus/selection at all.
						active={n === initialEpisode}
						accessories={
							n === initialEpisode
								? [{ tag: { value: "Next Up", color: Color.Green } }]
								: undefined
						}
						actions={
							<ActionPanel>
								<Action
									title="Play"
									icon={Icon.Play}
									onAction={() => handlePlay(n)}
								/>
							</ActionPanel>
						}
					/>
				))
			)}
		</List>
	);
}
