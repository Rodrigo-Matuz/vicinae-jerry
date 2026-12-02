# Implementation Plan: Jerry Fork (backend) + Vicinae Extension (frontend)

> Canonical copy of this plan lives in both repos:
> - Fork: `jerry/docs/vicinae-backend-plan.md` (this file)
> - Extension: `vicinae-jerry/docs/plan.md`
> Keep them in sync when either side's scope changes.

Two deliverables: a maintained fork of `justchokingaround/jerry` with a headless JSON API, and a Vicinae TypeScript extension that drives it. MyAnimeList tracking is researched but deliberately deferred (§1.5) — AniList-only is the current scope.

---

## Status (update as milestones land)

- [x] Fork milestone 1 — `--search-json` implemented, tested against live AniList, committed on branch `vicinae-backend` (commit `078cc72`).
- [x] Fork milestone 2 — `--episodes-json` (allanime only). Implemented as new parallel functions (`anilist_title_for_media_id()`, `resolve_allanime_candidates_json()`, `episodes_json()`) rather than refactoring `get_episode_info()` in place — lower-risk, zero changes to existing interactive code. Verified end-to-end against live AniList + AllAnime (`--media-id 1535` → "DEATH NOTE" → 3 real candidates incl. the correct 37-episode show). Commit `dc98f26`.
- [x] Fork milestone 3 — `--episode-number` / `--stream-json` / `--play` implemented, reusing the existing unmodified `get_json()`/`extract_from_json()`/`play_video()` functions. **Blocked at runtime** by a pre-existing upstream issue, not by this patch: AllAnime's episode-stream GraphQL query now returns `AA_CRYPTO_MISSING` even when calling stock, unmodified upstream `get_json()` directly (confirmed by sourcing `jerry.sh` with zero changes and invoking it manually) — i.e. the standard interactive flow is *currently* equally broken on upstream `main` (last upstream fix `ad43296` "fix: update allanime extractor" doesn't cover this). Our code is correct and will work the moment this is fixed (upstream or here); no changes needed on our side when it is. Commit `dc98f26`.
- [ ] Fork milestones 4-6 — MyAnimeList tracking. **Deferred, not scheduled** (§1.5).
- [ ] Fork milestone 7 — extend `--episodes-json`/`--stream-json`/`--play` to remaining providers (aniwatch/hdrezka/aniworld/crunchyroll).
- [x] Extension milestone 1 — scaffolded (`package.json`, `tsconfig.json`), `vici lint`/`vici build` pass.
- [x] Extension milestone 2 — `search-anime.tsx` wired to `--search-json`, Grid renders real AniList results.
- [x] Extension milestone 3 — `cover-cache.ts` downloading into `environment.supportPath/covers/`.
- [x] Extension milestone 4 — `episode-list.tsx`, wired to `--episodes-json`, pushed from the search Detail view's Action panel.
- [x] Extension milestone 5 — playback action (`execFile`s `--play`) wired in `episode-list.tsx`. **Untestable end-to-end for now** — blocked on the same upstream `AA_CRYPTO_MISSING` issue as fork milestone 3; code path is correct and verified up to the `jerry --play` invocation.
- [x] Extension milestone 6 — `Detail` view with poster + metadata (built into `search-anime.tsx` for now; may split into `anime-detail.tsx` later).
- [ ] Extension milestone 7 — preferences UI polish (binary path + provider dropdown exist in manifest; no dedicated settings view needed, Vicinae renders preferences natively from the manifest).
- [x] NixOS wiring — home-manager module packages `vicinae-jerry` via `mkVicinaeExtension` and points Vicinae's `jerryBinaryPath` preference at the fork build. See §4.

---

## Is a Vicinae extension still needed if Jerry is the backend? — Yes.

Vicinae's rich UI (`Grid` with cover-art thumbnails, `Detail` with metadata panels, keyboard-driven `Action`s, local caching) only exists behind the TS/React extension API (`@vicinae/api`). There is no mechanism in Vicinae for a bare CLI/script to render a cover-art grid directly — a command needs to be a registered extension that calls `Grid.Item`/`Detail.Metadata` itself. So the extension's job shrinks but doesn't disappear: it becomes a **thin orchestration + rendering layer** — `execFile` the forked `jerry` binary with the new flags below, parse its JSON, and feed it into `Grid`/`Detail`/`Action`. All scraping, provider logic, and tracking-API calls stay in the fork; the extension does no HTTP calls of its own except for downloading cover images.

---

## Part 1 — Jerry fork

### 1.1 Fork/branch strategy
- Fork: `Rodrigo-Matuz/jerry` (already existed), synced to upstream `justchokingaround/jerry@main`, work happens on branch `vicinae-backend`.
- Keep all new behavior **additive and flag-gated** (new `--*-json` flags, new functions) rather than editing existing interactive code paths, with one necessary exception: `get_episode_info()` needs its auto-select/prompt branch split out (see 1.3). Isolating that into a new function called *instead of* the old inline logic when `--episodes-json` is set keeps the diff localized and rebases cleanly against upstream.
- Periodically rebase onto upstream `main` to inherit provider-scraping fixes; expect merge friction only in `get_episode_info()`.

### 1.2 New CLI surface

| Flag | Purpose | Status |
|---|---|---|
| `--search-json "<query>"` | Search AniList, print JSON array, exit 0 | **Done** — `search_anime_anilist_json()`, `jerry.sh` |
| `--media-id <id>` | Explicit AniList media ID (bypasses interactive search) | Planned (milestone 2/3) |
| `--provider <name>` | `allanime` \| `aniwatch` \| `hdrezka` \| `aniworld` \| `crunchyroll` | Planned, mirrors existing `-w/--website` |
| `--episodes-json` | Resolve provider-native show + return episode list as JSON, no prompt | Planned (milestone 2) |
| `--stream-json` | Resolve a single episode's stream/subtitle URLs as JSON, no mpv launch | Planned (milestone 3), generalizes existing `-j/--json` |
| `--episode-number <n>` | Explicit episode number for `--stream-json` / play | Planned, promotes existing `-n` to a standalone flag |
| `--play` | Resolve stream URL and launch mpv directly, driven by `--media-id`/`--provider`/`--episode-number` | Planned (milestone 3), reuses `play_video()` unchanged |
| ~~`--mal-*` / `--track`~~ | MyAnimeList search/tracking | **Deferred**, see §1.5 |

All `--*-json` flags: machine output on stdout, human diagnostics on stderr, non-zero exit on failure, so the extension can reliably `JSON.parse(stdout)`.

**Implemented today** (`search_anime_anilist_json()` in `jerry.sh`): single AniList GraphQL call, response piped through `jq` into:
```json
[{ "mediaId": 1535, "title": "DEATH NOTE", "year": 2006, "episodes": 37,
   "duration": 23, "status": "FINISHED", "format": "TV",
   "coverUrl": "https://...jpg", "coverColor": "#...", "genres": [...],
   "averageScore": 84, "popularity": 988747, "isAdult": false,
   "description": "..." }]
```
Requires `jq` (new runtime dependency for this path only — the interactive flows still don't need it). Verified against live AniList (`cyberpunk edgerunners`, `death note`, `fullmetal alchemist` all returned correct results).

### 1.3 Required refactor: `get_episode_info()` (not yet done)

Current behavior (`jerry.sh`, function `get_episode_info()`): fused "search provider for this title" + "auto-select if exactly one match, else prompt via `launcher()`". Needed change:
- Extract a pure function `resolve_episode_candidates(media_id, provider) -> list of {provider_show_id, title, episode_count}` (no UI calls) — the scraping/query logic per provider is unchanged, only the prompt/auto-select tail is removed.
- Existing interactive callers keep their current behavior by calling `resolve_episode_candidates()` and then doing the `launcher()` prompt themselves if more than one candidate (behavior-preserving refactor).
- New `--episodes-json` path calls `resolve_episode_candidates()` and prints **all** candidates plus, for the resolved candidate, the per-episode list if the provider exposes individual episode metadata (most only expose a count — flag count-only vs per-episode-titled providers explicitly in the JSON since this varies by provider).

### 1.4 JSON schemas (draft, update as implemented)

```jsonc
// --search-json (IMPLEMENTED, shape as shown above)

// --episodes-json (planned)
{ "mediaId": 21234, "provider": "allanime",
  "candidates": [{ "providerShowId": "abc123", "title": "...", "episodeCount": 24 }],
  "resolved": { "providerShowId": "abc123", "episodeCount": 24 } }

// --stream-json (planned)
{ "mediaId": 21234, "episodeNumber": 5, "provider": "allanime",
  "sources": { "provider_1": { "1080p": "https://...m3u8" } },
  "subtitles": [{ "lang": "en", "url": "https://..." }] }
```

### 1.5 MyAnimeList tracking — DEFERRED, future work (not in scope now)

> **Status: parked.** MAL tracking is a nice-to-have for a much later phase, not part of the current build. Keeping only a short pointer here so the research isn't lost; do not implement until explicitly revisited.

One-line summary of the earlier research for when this gets picked back up: MAL uses OAuth2 Authorization-Code+PKCE with the `plain` challenge method (code_challenge == code_verifier, 43–128 char random string), 1h access / 1-month refresh tokens (needs a refresh path, unlike AniList), search via `GET https://api.myanimelist.net/v2/anime?q=...`, and progress writes via `PATCH https://api.myanimelist.net/v2/anime/{id}/my_list_status`. The open problem is an AniList→MAL id crosswalk (candidate: `manami-project/anime-offline-database`, schema unverified).

<details>
<summary>Original MAL research (reference only, not current scope)</summary>

Verified from MAL's official API docs (`myanimelist.net/apiconfig/references/authorization`, `.../api/v2`):
- **Auth**: OAuth2, Authorization Code + PKCE, **`plain` challenge method only** (i.e. `code_challenge == code_verifier`, a random 43–128 char string — simpler than standard S256 PKCE). Flow:
  1. `GET https://myanimelist.net/v1/oauth2/authorize?response_type=code&client_id=...&code_challenge=<verifier>&state=...` → user approves in browser, same manual-paste pattern Jerry already uses for AniList — print the URL, user pastes back the `code` (or the full redirect URL) from the resulting page.
  2. `POST https://myanimelist.net/v1/oauth2/token` with `grant_type=authorization_code&code=...&code_verifier=<verifier>&client_id=...` → `{access_token, refresh_token, expires_in}`. Access tokens last 1 hour, refresh tokens last 1 month — unlike AniList's long-lived implicit token, the fork needs a refresh step (`grant_type=refresh_token`) or the user re-auths monthly.
  3. Requires registering a client app on MAL to get a `client_id` (MAL also accepts a client-ID-only `X-MAL-CLIENT-ID` header for read-only public endpoints without user auth — fine for search, not for writing list status).
- **Search**: `GET https://api.myanimelist.net/v2/anime?q=<query>&limit=10` with `Authorization: Bearer <token>` (or `X-MAL-CLIENT-ID` header for unauthenticated search).
- **Update progress**: `PATCH https://api.myanimelist.net/v2/anime/{mal_id}/my_list_status` form-encoded: `status=watching|completed|on_hold|dropped|plan_to_watch&num_watched_episodes=<n>&score=<0-10>` — creates the entry if absent. Mirrors the existing AniList mutation call site (`update_progress()`).
- **New storage** (parallel to existing AniList files): `$data_dir/mal_access_token.txt`, `$data_dir/mal_refresh_token.txt`, `$data_dir/mal_token_expiry.txt`, `$data_dir/mal_code_verifier.txt` (transient). New config vars in `jerry.conf`: `mal_client_id`, `track_target` (`anilist`/`mal`/`both`/`none`).
- **AniList ID ↔ MAL ID mapping needed**: Jerry's search is AniList-first, but MAL progress updates need a MAL anime ID. Don't guess this mapping — reuse an existing open ID-crosswalk dataset (e.g. `manami-project/anime-offline-database`) rather than building new matching heuristics. **Not yet verified against the current dataset schema.**
- **New function set**: `mal_oauth_login()`, `mal_refresh_token()`, `mal_search()`, `mal_update_progress()`, mirroring the existing `check_credentials()`/`update_progress()` AniList pair almost 1:1 in structure.

</details>

### 1.6 Config additions (`jerry.conf`)

> Deferred along with 1.5 — not needed for the current AniList-only build.

```
mal_client_id=""
track_target="anilist"   # anilist | mal | both | none
```

---

## Part 2 — Vicinae extension

### 2.1 Structure (current)
```
vicinae-jerry/
├── package.json                  # extension manifest (commands: search-anime; prefs: jerryBinaryPath, defaultProvider)
├── tsconfig.json
├── docs/plan.md                  # this file
├── src/
│   ├── search-anime.tsx          # Grid command + inline Detail view — entry point (DONE)
│   └── lib/
│       ├── jerry-cli.ts          # execFile wrapper around the forked jerry binary (DONE: searchAnime())
│       ├── cover-cache.ts        # downloads coverUrl -> environment.supportPath/covers/$id.{ext} (DONE)
│       └── types.ts              # TS types mirroring the fork's JSON schemas (DONE for search; extend for episodes/stream)
```
Planned additions once fork milestones 2/3 land: `src/episode-list.tsx`, playback `Action` in `search-anime.tsx`'s detail/actions.

### 2.2 Data flow (current)
1. `search-anime.tsx`: on search-text change (debounced 250ms), `searchAnime(query)` → `execFile(jerryPath, ["--search-json", query])` → `JSON.parse(stdout)`.
2. Cover art: for each result, `ensureCoverCached(mediaId, coverUrl)` fires in the background and patches `localCover` into state as each download completes; `Grid.Item content={{ source: localCover ?? coverUrl, fallback: Icon.Image }}` so the UI never blocks on downloads.
3. On select → `Action.Push` to an inline `Detail` view (markdown poster + `Detail.Metadata` with year/episodes/status/score/genres).

Planned once episode/playback flags exist: push an `EpisodeList`, then an action that `execFile`s `--play`.

### 2.3 Settings (extension preferences) — implemented in `package.json`
- `jerryBinaryPath` (textfield, default `"jerry"`, resolved via `$PATH`)
- `defaultProvider` (dropdown: allanime/aniwatch/hdrezka/aniworld/crunchyroll) — not yet consumed until episode-listing exists, but declared now so the preferences UI is stable.
- `trackTarget` intentionally **not** added yet — MAL tracking is deferred (§1.5); add it only when that work is revisited.

### 2.4 Playback (planned)
`--play` will keep mpv launched by the fork (inherits existing `add_to_history()` resume support for free). The extension does not need its own mpv process management for v1.

---

## Part 3 — Phased milestones (see Status checklist at top)

Fork milestones 1-3 unblock extension milestones 1-6 (done)/4-5 (pending). Fork milestones 4-6 (MAL) are parked indefinitely — not scheduled, revisit only when explicitly prioritized.

---

## Open items / verify-before-building
- Exact JSON field names for `--episodes-json`/`--stream-json` are a draft contract, not final — lock down when implementing, update `src/lib/types.ts` alongside.
- AniList↔MAL id-mapping dataset schema not yet verified — confirm `manami-project/anime-offline-database` (or equivalent) field names before ever wiring MAL back in.
- MAL client registration is a manual one-time step (user creates an app at myanimelist.net/apiconfig) — document in README if/when MAL work resumes.
- Per-provider episode metadata richness (titled episodes vs count-only) varies — confirm per-provider during `--episodes-json` work and degrade the UI gracefully (numbered list when no titles available).
- `jq` is now a hard runtime dependency for `--search-json` (and will be for `--episodes-json`/`--stream-json`) — document this in the fork's README as an added dependency beyond upstream's `grep`/`sed`/`curl`/`fzf`.
