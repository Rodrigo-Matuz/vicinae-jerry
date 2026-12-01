// Downloads AniList cover art into the extension's own support directory so
// Grid.Item can render a local file:// path instead of re-fetching the
// remote URL on every render. No TTL/invalidation needed: AniList cover
// URLs are stable per mediaId, so "already on disk" == "still valid".
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync } from "node:fs";
import * as path from "node:path";
import { Readable } from "node:stream";
import { environment } from "@vicinae/api";

const COVERS_DIR = path.join(environment.supportPath, "covers");

function ensureDir() {
	if (!existsSync(COVERS_DIR)) {
		mkdirSync(COVERS_DIR, { recursive: true });
	}
}

function extensionFor(url: string): string {
	const match = /\.(jpg|jpeg|png|webp)(?:\?|$)/i.exec(url);
	return match ? `.${match[1].toLowerCase()}` : ".jpg";
}

function localPathFor(mediaId: number, coverUrl: string): string {
	return path.join(COVERS_DIR, `${mediaId}${extensionFor(coverUrl)}`);
}

const inFlight = new Map<string, Promise<string>>();

/**
 * Returns a local file path for the given anime's cover art, downloading it
 * on first use. Safe to call repeatedly/concurrently for the same mediaId.
 * On download failure, resolves to the original remote URL so the caller
 * can still render something (Grid.Item accepts a bare URL string too).
 */
export async function ensureCoverCached(
	mediaId: number,
	coverUrl: string,
): Promise<string> {
	ensureDir();
	const dest = localPathFor(mediaId, coverUrl);
	if (existsSync(dest)) return dest;

	const key = `${mediaId}:${createHash("sha1").update(coverUrl).digest("hex")}`;
	const existing = inFlight.get(key);
	if (existing) return existing;

	const promise = downloadToFile(coverUrl, dest)
		.then(() => dest)
		.catch(() => coverUrl) // graceful fallback to the remote URL
		.finally(() => inFlight.delete(key));

	inFlight.set(key, promise);
	return promise;
}

async function downloadToFile(url: string, dest: string): Promise<void> {
	const res = await fetch(url);
	if (!res.ok || !res.body) {
		throw new Error(`Failed to download cover (${res.status}): ${url}`);
	}
	const tmp = `${dest}.part`;
	await new Promise<void>((resolve, reject) => {
		const file = createWriteStream(tmp);
		const nodeStream = Readable.fromWeb(res.body as any);
		nodeStream.pipe(file);
		file.on("finish", resolve);
		file.on("error", reject);
		nodeStream.on("error", reject);
	});
	renameSync(tmp, dest);
}
