import {
	Action,
	ActionPanel,
	Grid,
	Icon,
	showToast,
	Toast,
} from "@vicinae/api";
import { useEffect, useState } from "react";
import EpisodeList from "./episode-list";
import {
	JerryCliExecError,
	defaultProvider,
	getContinueWatching,
} from "./lib/jerry-cli";
import { ensureCoverCached } from "./lib/cover-cache";
import type { ContinueWatchingEntry } from "./lib/types";

interface GridEntry extends ContinueWatchingEntry {
	localCover?: string;
}

function useContinueWatching() {
	const [entries, setEntries] = useState<GridEntry[]>([]);
	const [isLoading, setIsLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				const list = await getContinueWatching();
				if (cancelled) return;
				// AniList returns CURRENT/REPEATING in no particular order;
				// surface in-progress entries (progress > 0) before
				// not-yet-started ones so "pick up where I left off" is the
				// first thing in the grid.
				const sorted = [...list].sort((a, b) => b.progress - a.progress);
				setEntries(sorted);
				sorted.forEach((e) => {
					ensureCoverCached(e.mediaId, e.coverUrl).then((localPath) => {
						if (cancelled) return;
						setEntries((prev) =>
							prev.map((p) =>
								p.mediaId === e.mediaId ? { ...p, localCover: localPath } : p,
							),
						);
					});
				});
			} catch (err) {
				if (cancelled) return;
				const message =
					err instanceof JerryCliExecError
						? err.message
						: err instanceof Error
							? err.message
							: "Unknown error";
				showToast({
					title: "Couldn't load continue watching",
					message:
						message.toLowerCase().includes("token") ||
						message.toLowerCase().includes("credential")
							? "Run `jerry` once interactively to sign in to AniList, then retry."
							: message,
					style: Toast.Style.Failure,
				});
			} finally {
				if (!cancelled) setIsLoading(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	return { entries, isLoading };
}

export default function ContinueWatching() {
	const { entries, isLoading } = useContinueWatching();
	const [selectedId, setSelectedId] = useState<string | null>(null);

	const selected = entries.find((e) => String(e.mediaId) === selectedId);
	const navigationTitle = selected
		? `${selected.title} — Ep. ${selected.nextEpisode}${
				selected.episodes ? ` / ${selected.episodes}` : ""
			}`
		: "Continue Watching";

	return (
		<Grid
			isLoading={isLoading}
			navigationTitle={navigationTitle}
			onSelectionChange={setSelectedId}
			fit={Grid.Fit.Fill}
			aspectRatio={"2/3" as Grid.AspectRatio}
			columns={5}
		>
			{entries.length === 0 && !isLoading ? (
				<Grid.EmptyView
					icon={Icon.Play}
					title="Nothing in progress"
					description="Anime you're watching on AniList (status: Current or Repeating) will show up here."
				/>
			) : (
				entries.map((entry) => (
					<Grid.Item
						key={entry.mediaId}
						id={String(entry.mediaId)}
						title={entry.title}
						subtitle={
							entry.progress > 0
								? `Ep. ${entry.nextEpisode}${entry.episodes ? ` / ${entry.episodes}` : ""}`
								: "Not started"
						}
						content={{
							source: entry.localCover ?? entry.coverUrl,
							fallback: Icon.Image,
						}}
						actions={
							<ActionPanel>
								<Action.Push
									title={entry.progress > 0 ? "Resume" : "Start Watching"}
									icon={Icon.Play}
									target={
										<EpisodeList
											mediaId={entry.mediaId}
											title={entry.title}
											provider={defaultProvider()}
											initialEpisode={entry.nextEpisode}
										/>
									}
								/>
								<ActionPanel.Section>
									<Action.CopyToClipboard
										title="Copy AniList ID"
										content={String(entry.mediaId)}
									/>
								</ActionPanel.Section>
							</ActionPanel>
						}
					/>
				))
			)}
		</Grid>
	);
}
