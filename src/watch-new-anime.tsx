import {
	Action,
	ActionPanel,
	Detail,
	Grid,
	Icon,
	Color,
	showToast,
	Toast,
} from "@vicinae/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { ensureCoverCached } from "./lib/cover-cache";
import EpisodeList from "./episode-list";
import { JerryCliExecError, defaultProvider, searchAnime } from "./lib/jerry-cli";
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

			// Fire off cover downloads in the background; patch localCover in as
			// each one lands instead of blocking the initial render.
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
		const handle = setTimeout(() => run(query), 250); // light debounce
		return () => clearTimeout(handle);
	}, [query, run]);

	return { results, isLoading };
}

function AnimeDetail({ anime }: { anime: GridAnime }) {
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
					<Action.Push
						title="Browse Episodes"
						icon={Icon.Play}
						target={
							<EpisodeList
								mediaId={anime.mediaId}
								title={anime.title}
								provider={defaultProvider()}
							/>
						}
					/>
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
					<Detail.Metadata.Label title="Status" text={anime.status} />
					{anime.averageScore != null && (
						<Detail.Metadata.Label
							title="Score"
							text={`${anime.averageScore}/100`}
						/>
					)}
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

function AnimeActions({ anime }: { anime: GridAnime }) {
	return (
		<ActionPanel>
			<Action.Push
				title="View Details"
				icon={Icon.Eye}
				target={<AnimeDetail anime={anime} />}
			/>
			<Action.Push
				title="Browse Episodes"
				icon={Icon.Play}
				target={
					<EpisodeList
						mediaId={anime.mediaId}
						title={anime.title}
						provider={defaultProvider()}
					/>
				}
			/>
			<ActionPanel.Section>
				<Action.CopyToClipboard
					title="Copy AniList ID"
					content={String(anime.mediaId)}
				/>
			</ActionPanel.Section>
		</ActionPanel>
	);
}

export default function WatchNewAnime() {
	const [query, setQuery] = useState("");
	const { results, isLoading } = useAnimeSearch(query);
	const [selectedId, setSelectedId] = useState<string | null>(null);

	const selected = results.find((a) => String(a.mediaId) === selectedId);
	// Vicinae's grid highlight can be subtle, and jumping between a search
	// box and a 5-wide grid makes it easy to lose track of which cell has
	// focus (the "pick blind, check, go back and recount" problem). Mirror
	// the focused item's title/year into the navigation title bar -- always
	// visible, always matches the current selection exactly -- as a second,
	// unambiguous signal alongside the grid's own highlight.
	const navigationTitle = selected
		? `${selected.title}${selected.year ? ` (${selected.year})` : ""}`
		: "Watch New Anime";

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
						actions={<AnimeActions anime={anime} />}
					/>
				))
			)}
		</Grid>
	);
}
