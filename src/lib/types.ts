// Types mirroring the JSON contract emitted by the forked jerry's --search-json
// (and, once implemented, --episodes-json / --stream-json) flags.
// Keep this file in sync with jerry.sh's search_anime_anilist_json() output shape.
// See: /home/matuz/Repos/research/jerry-fork-vicinae-extension-plan.md section 1.4.

export type AnimeStatus =
	| "FINISHED"
	| "RELEASING"
	| "NOT_YET_RELEASED"
	| "CANCELLED"
	| "HIATUS";

export interface AnimeSearchResult {
	mediaId: number;
	title: string;
	year: number | null;
	episodes: number | null;
	duration: number | null;
	status: AnimeStatus;
	format: string | null;
	coverUrl: string;
	coverColor: string | null;
	genres: string[];
	averageScore: number | null;
	popularity: number | null;
	isAdult: boolean;
	description: string | null;
}

export interface JerryCliError {
	error: string;
	raw?: string;
}

export interface EpisodeCandidate {
	providerShowId: string;
	title: string;
	episodeCount: number | null;
}

export interface EpisodesResult {
	mediaId: number;
	provider: string;
	title: string;
	candidates: EpisodeCandidate[];
}

export interface PlaybackTarget {
	mediaId: number;
	provider: string;
	episodeId: string;
	episodeNumber: number;
	episodesTotal: number | null;
	translationType?: "sub" | "dub";
}

// Mirrors jerry.sh's continue_watching_json() output (AniList
// MediaListCollection status_in:[CURRENT,REPEATING]).
export interface ContinueWatchingEntry {
	mediaId: number;
	title: string;
	progress: number;
	episodes: number | null;
	nextEpisode: number;
	coverUrl: string;
	coverColor: string | null;
	status: AnimeStatus;
}

export type AniListListStatus =
	| "CURRENT"
	| "REPEATING"
	| "COMPLETED"
	| "PAUSED"
	| "DROPPED"
	| "PLANNING";

// Mirrors jerry.sh's list_json() output -- the user's OWN list status/score
// per entry (not the media's airing status), for the "Update Anime Info"
// command.
export interface AnimeListEntry {
	entryId: number;
	mediaId: number;
	title: string;
	listStatus: AniListListStatus;
	progress: number;
	score: number;
	episodes: number | null;
	airingStatus: AnimeStatus;
	coverUrl: string;
	coverColor: string | null;
}

// Mirrors jerry.sh's update_entry_json() output.
export interface UpdatedListEntry {
	entryId: number;
	mediaId: number;
	listStatus: AniListListStatus;
	score: number;
	progress: number;
	title: string;
	episodes: number | null;
}
