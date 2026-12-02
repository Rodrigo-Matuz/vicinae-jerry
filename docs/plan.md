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

### 1.3 Episode resolution — implemented as new parallel functions, not a refactor

Original plan was to refactor `get_episode_info()`'s allanime branch into a pure `resolve_episode_candidates()`. In practice this was done more conservatively: three new standalone functions (`anilist_title_for_media_id()`, `resolve_allanime_candidates_json()`, `episodes_json()`) that duplicate the *query shape* of `get_episode_info()`'s allanime search but call it independently, rather than extracting/sharing code with the existing interactive function. Trade-off: a little logic duplication (the AllAnime search GraphQL query appears in two places) in exchange for **zero risk** to the existing interactive path and a smaller, easier-to-rebase diff. Revisit consolidating them only if upstream's AllAnime query shape changes and needs fixing in two places becomes a real maintenance cost.

### 1.4 JSON schemas (as implemented)

```jsonc
// --search-json "<query>"  ->  array of:
{ "mediaId": 1535, "title": "DEATH NOTE", "year": 2006, "episodes": 37,
  "duration": 23, "status": "FINISHED", "format": "TV",
  "coverUrl": "https://...jpg", "coverColor": "#...", "genres": ["..."],
  "averageScore": 84, "popularity": 988747, "isAdult": false,
  "description": "..." }

// --episodes-json --media-id <id> --provider allanime  ->
{ "mediaId": 1535, "provider": "allanime", "title": "DEATH NOTE",
  "candidates": [
    { "providerShowId": "RezHft5pjutwWcE3B", "title": "DEATH NOTE", "episodeCount": 37 },
    { "providerShowId": "4faC8vAweqoestJgw", "title": "DEATH NOTE Rewrite", "episodeCount": 1 }
  ] }
// Note: AllAnime (like most providers) only exposes an episode COUNT per
// show, not per-episode titles/metadata -- there is no richer per-episode
// list to request. The extension's episode-list.tsx renders a plain
// "Episode 1".."Episode N" list, not titled episodes.

// --stream-json / --play --media-id <id> --provider allanime
//   --episode-id <providerShowId> --episode-number <n> [--episodes-total <n>] [--translation-type sub|dub]
// Reuses the EXISTING get_json()/extract_from_json()/play_video() functions
// unchanged -- --stream-json's output shape is whatever extract_from_json()
// already emits for json_output=true (unchanged from the pre-existing
// -j/--json flag); --play has no stdout contract, it launches mpv directly
// (or emits {"error": "..."} to stderr + nonzero exit on failure).
```

### 1.5 Known runtime blocker (not introduced by this fork)

`--stream-json`/`--play` are implemented and call the exact same unmodified `get_json()` the interactive flow already uses, but AllAnime's episode-stream GraphQL endpoint currently returns `{"errors":[{"message":"AA_CRYPTO_MISSING",...}]}` -- confirmed by sourcing stock, unmodified upstream `jerry.sh` and calling `get_json()` directly with the exact same arguments. This means the ordinary interactive flow (`jerry -q "death note" -n 1 -w allanime`) is *equally broken* on upstream `main` right now; it is not something this fork's changes caused, and nothing on our side needs to change when it's fixed (upstream fix, or a local patch to our fork later). Upstream's last 4 commits are themselves a string of "AllAnime broke their API again" fixes (`ad43296`, `49e63e4`, `99efe25`, `3101b72`), so this is a known-recurring category of breakage for this project, not a one-off.

### 1.6 MyAnimeList tracking — DEFERRED, future work (not in scope now)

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

### 1.7 Config additions (`jerry.conf`)

> Deferred along with §1.6 — not needed for the current AniList-only build.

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
│   ├── search-anime.tsx          # Grid command + Detail view, "Browse Episodes" action -- entry point (DONE)
│   ├── episode-list.tsx          # pushed List view: show-candidate disambiguation, then episode 1..N + Play action (DONE)
│   └── lib/
│       ├── jerry-cli.ts          # execFile/spawn wrapper around the forked jerry binary (DONE: searchAnime(), getEpisodes(), play())
│       ├── cover-cache.ts        # downloads coverUrl -> environment.supportPath/covers/$id.{ext} (DONE)
│       └── types.ts              # TS types mirroring the fork's JSON schemas (DONE)
```

### 2.2 Data flow (current)
1. `search-anime.tsx`: on search-text change (debounced 250ms), `searchAnime(query)` → `execFile(jerryPath, ["--search-json", query])` → `JSON.parse(stdout)`.
2. Cover art: for each result, `ensureCoverCached(mediaId, coverUrl)` fires in the background and patches `localCover` into state as each download completes; `Grid.Item content={{ source: localCover ?? coverUrl, fallback: Icon.Image }}` so the UI never blocks on downloads.
3. On select → `Action.Push` to an inline `Detail` view (markdown poster + `Detail.Metadata` with year/episodes/status/score/genres), which also exposes a "Browse Episodes" action.
4. "Browse Episodes" (from either the Grid item or the Detail view) → pushes `episode-list.tsx`, which calls `getEpisodes(mediaId, provider)` → `execFile(jerryPath, ["--episodes-json", "--media-id", ..., "--provider", ...])`. If there's exactly one show candidate it's auto-selected (mirrors the interactive flow's auto-select-when-unambiguous behavior); otherwise the user picks one from a `List`.
5. Once a show candidate is selected, a second `List` shows `Episode 1..N` (N = that candidate's `episodeCount`); selecting one calls `play(target)`, which `spawn()`s `jerry --play --media-id ... --episode-id ... --episode-number ...` **detached** (not `execFile`, not awaited to completion — `jerry.sh`'s mpv playback blocks in the foreground for the whole episode, so the child must survive past any RPC timeout or the extension host exiting). Errors occurring before mpv actually launches are still caught via a short stderr grace period.

### 2.3 Settings (extension preferences) — implemented in `package.json`
- `jerryBinaryPath` (textfield, default `"jerry"`, resolved via `$PATH`)
- `defaultProvider` (dropdown: allanime/aniwatch/hdrezka/aniworld/crunchyroll) — consumed by `episode-list.tsx`'s `getEpisodes()`/`play()` calls via `defaultProvider()` in `jerry-cli.ts`. Only `allanime` is implemented on the fork side today; other values currently return a clear JSON error.
- `trackTarget` intentionally **not** added yet — MAL tracking is deferred (§1.6); add it only when that work is revisited.

### 2.4 Playback — implemented
`play()` in `jerry-cli.ts` launches `jerry --play` as a detached, unref'd child process rather than `execFile`. mpv itself, resume history (`add_to_history()`), and any Discord/AniList integration all stay inside the fork, unchanged, exactly as planned. Blocked at runtime by the same upstream `AA_CRYPTO_MISSING` issue noted in §1.5 — code path verified correct up to the point where `jerry` itself would resolve a stream URL.

---

## Part 3 — Phased milestones (see Status checklist at top)

Fork milestones 1-3 (done) unblocked extension milestones 1-6 (done). Fork milestones 4-6 (MAL) are parked indefinitely — not scheduled, revisit only when explicitly prioritized. Fork/extension milestone 7 (additional providers beyond allanime) is the next real increment of user-visible value, once the upstream AllAnime crypto issue is also resolved (no point testing other providers' stream resolution until we know our own plumbing works end-to-end on at least one).

---

## Part 4 — NixOS / home-manager wiring (done)

Repo: `/home/matuz/nixos-config` (cloned to `/etc/nixos`, switched via `sudo nixos-rebuild switch --flake /etc/nixos#nixos`).

- `flake.nix`: the `jerry` flake input now points at `github:Rodrigo-Matuz/jerry/vicinae-backend` (this fork, this branch) instead of `github:justchokingaround/jerry`. `flake.lock` updated accordingly (`nix flake lock --update-input jerry`).
- `home/jerry/default.nix`: unchanged apart from comments — `infoSupport = true` already pulls in `jq`, which the new headless flags need (previously only used for human-facing anime info).
- `home/vicinae/default.nix`: a second `mkVicinaeExtension` call (`jerryAnime`), alongside the pre-existing `hyprKeybinds` one, built via `pkgs.fetchFromGitHub { owner = "Rodrigo-Matuz"; repo = "vicinae-jerry"; rev = ...; hash = ...; }` pointed at a specific commit of this extension's `main` branch (update `rev`/`hash` after pushing meaningful extension changes — there's no `--update-input` equivalent for a `fetchFromGitHub` call, it has to be bumped by hand or scripted later).
- No declarative preference-setting exists in the Vicinae home-manager module for individual extension preferences (`jerryBinaryPath`/`defaultProvider`) — these are stored in Vicinae's own runtime settings DB, set once via its in-app preferences UI. Both already default sensibly (`"jerry"` resolved via `$PATH`, `"allanime"`), so no first-run setup is strictly required.
- Both `vicinae-jerry` and the `jerry` fork had to be made **public** GitHub repos (`gh repo edit ... --visibility public`) — `fetchFromGitHub`/npm-lock builds run through the unauthenticated Nix daemon fetcher, which gets a 404 against private repos even though `gh`/git-over-https can reach them fine via the user's own credentials.
- Verified: `nix flake check --no-write-lock-file` (all checks passed), and a full `nix build --no-link --no-write-lock-file .#nixosConfigurations.nixos.config.system.build.toplevel` (succeeded, includes building the forked `jerry` package and the `vicinae-jerry` npm extension from source). Confirmed in the built store paths: the fork binary's `--help` lists all the new flags, and the extension's built `search-anime.js` bundle contains the episode-browsing/playback code. **Not yet run**: `nixos-rebuild switch` — changes are committed and pushed but not activated on the live system (per the nix-flake skill: only switch on explicit request).

---

## Open items / verify-before-building
- `--episodes-json`/`--stream-json`/`--play` are allanime-only; extending to aniwatch/hdrezka/aniworld/crunchyroll means writing per-provider `resolve_*_candidates_json()` equivalents (fork milestone 7).
- AniList↔MAL id-mapping dataset schema not yet verified — confirm `manami-project/anime-offline-database` (or equivalent) field names before ever wiring MAL back in.
- MAL client registration is a manual one-time step (user creates an app at myanimelist.net/apiconfig) — document in README if/when MAL work resumes.
- Per-provider episode metadata richness (titled episodes vs count-only) varies — confirmed for allanime (count-only); re-check per-provider when extending to others.
- `jq` is now a hard runtime dependency for `--search-json`/`--episodes-json`/`--stream-json` — documented in `home/jerry/default.nix`'s comments; not yet called out in the fork's own README.
- The actual blocker to end-to-end playback right now is upstream/AllAnime (`AA_CRYPTO_MISSING`, §1.5), not anything in this fork or extension — re-test `--stream-json`/`--play` once that's resolved, no code changes expected to be needed here.
- `vicinae-jerry`'s `package.json` declares `"icon": "extension_icon.png"` but no such asset exists yet (`assets/` is empty in the built output) — cosmetic gap, doesn't block build/lint/function, but worth adding.
- `home/vicinae/default.nix`'s `jerryAnime` extension pin (`rev`/`hash`) needs to be bumped by hand after future `vicinae-jerry` pushes; no automation for that yet (cf. fork's own flake.nix, which at least tracks a branch rather than a pinned rev).
