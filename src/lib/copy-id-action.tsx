import { Action, Clipboard, closeMainWindow, Icon, PopToRootType } from "@vicinae/api";

// Drop-in for Action.CopyToClipboard. The built-in one calls
// closeMainWindow() with no options, i.e. PopToRootType.Default, which with
// pop_to_root_on_close=false *suspends* the launcher: reopening it lands
// back on this extension view instead of the root search.
export function CopyAniListIdAction({ mediaId }: { mediaId: number }) {
	return (
		<Action
			title="Copy AniList ID"
			icon={Icon.CopyClipboard}
			onAction={async () => {
				await Clipboard.copy(String(mediaId));
				await closeMainWindow({ popToRootType: PopToRootType.Immediate });
			}}
		/>
	);
}
