// Read-only AniList search ("Search Anime Info" command). Mirrors jerry's
// own "Info" interactive menu entry: look an anime up and read about it, no
// playback/episode actions here. Watch New Anime (separate command) covers
// search + play with a simplified detail view; this one can grow richer
// metadata (staff, studios, etc) later without touching the watch flow.
import { Action, ActionPanel, Color, Detail, Grid, Icon, showToast, Toast } from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { ensureCoverCached } from "./lib/cover-cache";
import { JerryCliExecError, searchAnime } from "./lib/jerry-cli";
import type { AnimeSearchResult } from "./lib/types";

interface GridAnime extends AnimeSearchResult {
	localCover?: string;
}

function useAnimeSearch(query: string) {
	const [results, setResults] = useState<GridAnime[]>([]);
	const [isLoading, setIsLoading] = useState(false);
	const searchId = useRef(0);

	const run = useCallback(async (q: string) => {
		const id = ++searchId.current;
		if (!q.trim()) {
			setResults([]);
			setIsLoading(false);
			return;
		}
		setIsLoading(true);
		try {
			const anime = await searchAnime(q);
			if (id !== searchId.current) return;
			setResults(anime);

			anime.forEach((a) => {
				ensureCoverCached(a.mediaId, a.coverUrl).then((localPath) => {
					if (id !== searchId.current) return;
					setResults((prev) =>
						prev.map((p) =>
							p.mediaId === a.mediaId ? { ...p, localCover: localPath } : p,
						),
					);
				});
			});
		} catch (err) {
			if (id !== searchId.current) return;
			const message =
				err instanceof JerryCliExecError
					? err.message
					: err instanceof Error
						? err.message
						: "Unknown error";
			showToast({
				title: "Search failed",
				message,
				style: Toast.Style.Failure,
			});
			setResults([]);
		} finally {
			if (id === searchId.current) setIsLoading(false);
		}
	}, []);

	useEffect(() => {
		const handle = setTimeout(() => run(query), 250);
		return () => clearTimeout(handle);
	}, [query, run]);

	return { results, isLoading };
}

function AnimeInfoDetail({ anime }: { anime: GridAnime }) {
	const cover = anime.localCover ?? anime.coverUrl;
	const description = (anime.description ?? "No description available.")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<i>|<\/i>/gi, "_")
		.replace(/<[^>]+>/g, "");

	const markdown = `![${anime.title}](${cover})\n\n# ${anime.title}\n\n${description}`;

	return (
		<Detail
			markdown={markdown}
			navigationTitle={anime.title}
			actions={
				<ActionPanel>
					<Action.CopyToClipboard
						title="Copy AniList ID"
						content={String(anime.mediaId)}
					/>
				</ActionPanel>
			}
			metadata={
				<Detail.Metadata>
					{anime.year && (
						<Detail.Metadata.Label title="Year" text={String(anime.year)} />
					)}
					{anime.episodes && (
						<Detail.Metadata.Label
							title="Episodes"
							text={String(anime.episodes)}
						/>
					)}
					{anime.duration && (
						<Detail.Metadata.Label
							title="Episode Length"
							text={`${anime.duration} min`}
						/>
					)}
					<Detail.Metadata.Label title="Format" text={anime.format ?? "—"} />
					<Detail.Metadata.Label title="Status" text={anime.status} />
					{anime.averageScore != null && (
						<Detail.Metadata.Label
							title="Score"
							text={`${anime.averageScore}/100`}
						/>
					)}
					{anime.popularity != null && (
						<Detail.Metadata.Label
							title="Popularity"
							text={String(anime.popularity)}
						/>
					)}
					{/* TODO: staff/studio/characters once jerry's --search-json
					    (or a future --info-json) exposes them -- AniList's Media
					    query already supports it, see get_anilist_info() in
					    jerry.sh for the richer GraphQL shape to extend into. */}
					{anime.genres.length > 0 && (
						<Detail.Metadata.TagList title="Genres">
							{anime.genres.map((g) => (
								<Detail.Metadata.TagList.Item
									key={g}
									text={g}
									color={Color.Blue}
								/>
							))}
						</Detail.Metadata.TagList>
					)}
				</Detail.Metadata>
			}
		/>
	);
}

export default function SearchAnimeInfo() {
	const [query, setQuery] = useState("");
	const { results, isLoading } = useAnimeSearch(query);
	const [selectedId, setSelectedId] = useState<string | null>(null);

	const selected = results.find((a) => String(a.mediaId) === selectedId);
	const navigationTitle = selected
		? `${selected.title}${selected.year ? ` (${selected.year})` : ""}`
		: "Search Anime Info";

	return (
		<Grid
			isLoading={isLoading}
			searchBarPlaceholder="Search anime..."
			onSearchTextChange={setQuery}
			onSelectionChange={setSelectedId}
			navigationTitle={navigationTitle}
			fit={Grid.Fit.Fill}
			aspectRatio={"2/3" as Grid.AspectRatio}
			columns={5}
		>
			{results.length === 0 && !isLoading ? (
				<Grid.EmptyView
					icon={Icon.MagnifyingGlass}
					title="Search for an anime"
					description="Start typing a title to search AniList."
				/>
			) : (
				results.map((anime) => (
					<Grid.Item
						key={anime.mediaId}
						id={String(anime.mediaId)}
						title={anime.title}
						subtitle={anime.year ? String(anime.year) : undefined}
						content={{
							source: anime.localCover ?? anime.coverUrl,
							fallback: Icon.Image,
						}}
						actions={
							<ActionPanel>
								<Action.Push
									title="View Info"
									icon={Icon.Eye}
									target={<AnimeInfoDetail anime={anime} />}
								/>
								<ActionPanel.Section>
									<Action.CopyToClipboard
										title="Copy AniList ID"
										content={String(anime.mediaId)}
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
