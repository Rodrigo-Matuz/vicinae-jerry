// "Update Anime Info" command: list the signed-in AniList user's anime
// (filterable by list status) and edit progress/status/score per entry.
// The headless counterpart of jerry.sh's interactive
// "Update (Episodes, Status, Score)" menu entry, via --list-json /
// --update-entry-json.
import {
	Action,
	ActionPanel,
	Color,
	Form,
	Icon,
	List,
	showToast,
	Toast,
	useNavigation,
} from "@vicinae/api";
import { useCallback, useEffect, useState } from "react";
import { CopyAniListIdAction } from "./lib/copy-id-action";
import { ensureCoverCached } from "./lib/cover-cache";
import { JerryCliExecError, getAnimeList, updateListEntry } from "./lib/jerry-cli";
import type { AniListListStatus, AnimeListEntry } from "./lib/types";

const STATUS_FILTERS: { title: string; value: AniListListStatus | "ALL" }[] = [
	{ title: "All", value: "ALL" },
	{ title: "Watching", value: "CURRENT" },
	{ title: "Rewatching", value: "REPEATING" },
	{ title: "Completed", value: "COMPLETED" },
	{ title: "Paused", value: "PAUSED" },
	{ title: "Dropped", value: "DROPPED" },
	{ title: "Planning", value: "PLANNING" },
];

const STATUS_LABEL: Record<AniListListStatus, string> = {
	CURRENT: "Watching",
	REPEATING: "Rewatching",
	COMPLETED: "Completed",
	PAUSED: "Paused",
	DROPPED: "Dropped",
	PLANNING: "Planning",
};

const STATUS_COLOR: Record<AniListListStatus, Color> = {
	CURRENT: Color.Green,
	REPEATING: Color.Blue,
	COMPLETED: Color.Purple,
	PAUSED: Color.Yellow,
	DROPPED: Color.Red,
	PLANNING: Color.SecondaryText,
};

interface ListEntry extends AnimeListEntry {
	localCover?: string;
}

function useAnimeList(statusFilter: AniListListStatus | "ALL") {
	const [entries, setEntries] = useState<ListEntry[]>([]);
	const [isLoading, setIsLoading] = useState(true);

	const load = useCallback(async () => {
		setIsLoading(true);
		try {
			const data = await getAnimeList(
				statusFilter === "ALL" ? undefined : statusFilter,
			);
			setEntries(data);
			data.forEach((e) => {
				ensureCoverCached(e.mediaId, e.coverUrl).then((localPath) => {
					setEntries((prev) =>
						prev.map((p) =>
							p.mediaId === e.mediaId ? { ...p, localCover: localPath } : p,
						),
					);
				});
			});
		} catch (err) {
			const message =
				err instanceof JerryCliExecError
					? err.message
					: err instanceof Error
						? err.message
						: "Unknown error";
			showToast({
				title: "Failed to load AniList list",
				message,
				style: Toast.Style.Failure,
			});
			setEntries([]);
		} finally {
			setIsLoading(false);
		}
	}, [statusFilter]);

	useEffect(() => {
		load();
	}, [load]);

	return { entries, isLoading, reload: load };
}

function EditEntryForm({
	entry,
	onUpdated,
}: {
	entry: ListEntry;
	onUpdated: (updated: AnimeListEntry) => void;
}) {
	const { pop } = useNavigation();
	const [isSubmitting, setIsSubmitting] = useState(false);

	const handleSubmit = useCallback(
		async (values: Form.Values) => {
			const progress = Number(values.progress as string);
			const score = Number(values.score as string);
			if (!Number.isFinite(progress) || progress < 0) {
				showToast({ title: "Progress must be a non-negative number", style: Toast.Style.Failure });
				return;
			}
			if (!Number.isFinite(score) || score < 0 || score > 100) {
				showToast({ title: "Score must be between 0 and 100", style: Toast.Style.Failure });
				return;
			}
			setIsSubmitting(true);
			try {
				const updated = await updateListEntry(entry.mediaId, {
					progress,
					status: values.status as AniListListStatus,
					score,
				});
				showToast({ title: "Updated", message: updated.title, style: Toast.Style.Success });
				onUpdated({ ...entry, progress: updated.progress, listStatus: updated.listStatus, score: updated.score });
				pop();
			} catch (err) {
				const message =
					err instanceof JerryCliExecError
						? err.message
						: err instanceof Error
							? err.message
							: "Unknown error";
				showToast({ title: "Update failed", message, style: Toast.Style.Failure });
			} finally {
				setIsSubmitting(false);
			}
		},
		[entry, onUpdated, pop],
	);

	return (
		<Form
			navigationTitle={`Update — ${entry.title}`}
			isLoading={isSubmitting}
			actions={
				<ActionPanel>
					<Action.SubmitForm title="Save" onSubmit={handleSubmit} icon={Icon.Checkmark} />
				</ActionPanel>
			}
		>
			<Form.Description title="Anime" text={entry.title} />
			<Form.TextField
				id="progress"
				title="Progress (episode)"
				defaultValue={String(entry.progress)}
				info={entry.episodes ? `Out of ${entry.episodes} episodes` : undefined}
			/>
			<Form.Dropdown id="status" title="List Status" defaultValue={entry.listStatus}>
				{STATUS_FILTERS.filter((s) => s.value !== "ALL").map((s) => (
					<Form.Dropdown.Item key={s.value} title={s.title} value={s.value} />
				))}
			</Form.Dropdown>
			<Form.TextField id="score" title="Score (0-100)" defaultValue={String(entry.score)} />
		</Form>
	);
}

export default function UpdateAnimeInfo() {
	const [statusFilter, setStatusFilter] = useState<AniListListStatus | "ALL">("CURRENT");
	const { entries, isLoading, reload } = useAnimeList(statusFilter);
	const [selectedId, setSelectedId] = useState<string | null>(null);

	const selected = entries.find((e) => String(e.mediaId) === selectedId);
	const navigationTitle = selected
		? `${selected.title} — ${STATUS_LABEL[selected.listStatus]}`
		: "Update Anime Info";

	return (
		<List
			isLoading={isLoading}
			navigationTitle={navigationTitle}
			onSelectionChange={setSelectedId}
			searchBarPlaceholder="Filter your list..."
			searchBarAccessory={
				<List.Dropdown
					tooltip="Filter by status"
					value={statusFilter}
					onChange={(v) => setStatusFilter(v as AniListListStatus | "ALL")}
				>
					{STATUS_FILTERS.map((s) => (
						<List.Dropdown.Item key={s.value} title={s.title} value={s.value} />
					))}
				</List.Dropdown>
			}
		>
			{entries.length === 0 && !isLoading ? (
				<List.EmptyView
					icon={Icon.CheckList}
					title="No entries"
					description="Nothing in this list on AniList."
				/>
			) : (
				entries.map((entry) => (
					<List.Item
						key={entry.mediaId}
						id={String(entry.mediaId)}
						title={entry.title}
						subtitle={entry.episodes ? `${entry.progress}/${entry.episodes}` : `${entry.progress}`}
						icon={entry.localCover ?? entry.coverUrl}
						accessories={[
							{ tag: { value: STATUS_LABEL[entry.listStatus], color: STATUS_COLOR[entry.listStatus] } },
							{ text: entry.score > 0 ? `★ ${entry.score}` : undefined },
						]}
						actions={
							<ActionPanel>
								<Action.Push
									title="Edit Progress / Status / Score"
									icon={Icon.Pencil}
									target={
										<EditEntryForm
											entry={entry}
											onUpdated={() => reload()}
										/>
									}
								/>
								<ActionPanel.Section>
									<CopyAniListIdAction mediaId={entry.mediaId} />
								</ActionPanel.Section>
							</ActionPanel>
						}
					/>
				))
			)}
		</List>
	);
}
