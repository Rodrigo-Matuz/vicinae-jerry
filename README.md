# vicinae-jerry

A [Vicinae](https://vicinae.com) extension for searching and browsing anime, backed by a
[headless fork of Jerry](https://github.com/Rodrigo-Matuz/jerry/tree/vicinae-backend).

Full implementation plan: [`docs/plan.md`](docs/plan.md).

## Status

- `Search Anime` command: search AniList, browse results in a native cover-art Grid, view
  details (poster, genres, score, status) in a pushed Detail view. Cover art is cached
  locally in `environment.supportPath/covers/`.
- Episode listing and in-app playback are **not implemented yet** — they depend on
  `--episodes-json`/`--stream-json`/`--play` landing in the Jerry fork first (see plan).
- MyAnimeList tracking is **deferred**, not in scope for now.

## Requirements

- The forked `jerry` binary on `$PATH` (or set the "Jerry binary path" preference), built from
  the `vicinae-backend` branch of https://github.com/Rodrigo-Matuz/jerry.
- `jq` installed (required by the fork's `--search-json`).

## Development

```sh
npm install
npm run dev     # requires a running Vicinae instance
```

## Build

```sh
npm run build
```
