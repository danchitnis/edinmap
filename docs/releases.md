# Release Edinburgh Map

Each GitHub Release pairs an existing Git tag with the web database and one complete offline city pack. The maintainer runs each step manually. The release scripts can create a local Git tag. You control all pushes, uploads and publication. Cloudflare deployment is separate.

## Terminal guide

Run `npm run release` to see the latest local backup, prepared versions, incomplete folders and next patch number. It only reads local state. Run `npm run release -- --help` for the command list. The same syntax works in PowerShell, Command Prompt and Linux and macOS shells.

```sh
npm run release
npm run release -- verify latest
npm run release:verify -- latest --no-color
npm run release:verify -- latest --plain
```

All six `release:*` scripts also accept the equivalent `npm run release -- <command>` form. Active terminals show elapsed time and progress. Preparation counts completed steps, hashing measures bytes read and uploads count completed files out of the missing files. A large upload can take time before the counter advances. GitHub checksums are verified separately after transfer.

Use `--no-color` or set `NO_COLOR` to keep progress without colour. Use `--plain` for static text. Pipes, CI and dumb terminals automatically use static text. The publication prompt still requires an interactive terminal.

## Build the viewers locally

With matching release inputs in `public/` and `build/desktop/release/edinburgh`, unset `CITY_STREET_STAGE` and run `npm run build` for the web site in `build/web`. On a Mac, `npm run build:desktop -- --release` verifies the release pack and writes a locally signed ZIP for the current architecture in `build/desktop/release/`. Move any previous ZIP aside before rebuilding. The archive is for local testing and has no Developer ID signature or notarization. These commands leave the installed preview in place and do not create tags or publish anything.

## Prepare locally

Use a full clone with a clean working tree on `main`. Install Node 24 or 26 and the dependencies with `npm ci`. Use LF line endings for the checked map data on every platform. Have the [web data and previews](city.md#rebuild-the-assets), [full desktop pack](desktop.md) in `build/desktop/edinburgh` and an offline Cargo cache ready. The verifier needs a Rust toolchain and native build dependencies. Node creates the TAR and ZIP files on all three platforms. The CLI can verify existing packages without Cargo. The signed Mac viewer still requires macOS.

Restore the [reviewed rendering files](blender-materials.md) in `data/edinburgh/blender/`. The Mac archive includes `materials.bin` and `landmarks.bin`. The web archive also includes `facades.bin`. Preparation requires the eleven reviewed editable scenes for a separate artist download. Packaging builds the verifier offline and checks the existing city data. Rebuild changed data before packaging.

```sh
npm run release:prepare
```

With no stable local tags or local release backup the first version comes from `package.json`, currently `v0.1.0`. After that the default is one patch above the highest version found in local `vX.Y.Z` tags, the latest backup, and completed or partial candidates in `build/releases/`. The command works offline, so make sure your local tags are current. Other choices include `npm run release:prepare -- minor`, `-- major` or an explicit unused tag such as `npm run release:prepare -- v1.0.0`. Version selection leaves the npm and Rust package files alone. The `v1` in the archive names describes the data layout independently of the app tag.

When the installed launcher owns `build/desktop/edinburgh` through a symlink, preparation uses a separate full pack in `build/desktop/release/edinburgh`. Leave the installed app and preview running. To build that pack from the release database in `public/` with the original castle photograph available, use a fresh output directory and run `npm run city:pack -- build/desktop/release/edinburgh --castle-photo`. Keep `CITY_STREET_STAGE` unset for releases. The web manifest and the desktop pack must match. Provisional timetable previews cannot be packaged.

Preparation checks the Git index and history, web manifest, previews, native index, geometry, terrain anchors and lamp positions. It checks the editable projects against the [reviewed scene hashes](../cities/edinburgh/pipeline/blender-sources.json). It writes to `build/releases/<tag>.partial`, verifies checksums, then renames the directory to `build/releases/<tag>`. An existing directory is never overwritten. If preparation failed, inspect the partial output and move it aside before retrying.

Use the exact version printed by preparation in place of `v0.1.0` throughout this example.

```sh
npm run release:verify -- v0.1.0
```

This local check verifies the commit and tag recorded in `source.txt`, filenames, contiguous parts, size limits and SHA-256 hashes. Keep the prepared directory unchanged until publication. Review the following assets.

| File | Purpose |
| --- | --- |
| `blender-sources.zip` | Optional download of eleven editable Blender projects, including the city landmarks and standalone Nucleus building, plus credits. Neither viewer requires it. |
| `web-v1.tar` | Web cells, meshes, streets, previews, metadata and web credits |
| `edinburgh-v1.tar.aaa`, then `.aab` etc. as needed | One complete city, split into 1,900 MiB parts for [GitHub's per-file limit](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) |
| `city.json`, `database-files.txt` | Native index and web city file inventory |
| `credits.txt` | Data attribution and licensing information |
| `source.txt`, `sizes.txt`, `SHA256SUMS` | Source identity, sizes and checksums |

Check the credits, redistribution terms and [desktop installation](desktop.md#install-from-matching-source-and-data) before publication. The release excludes raw survey inputs, credentials, local caches and compiled viewer executables.

## Publish locally and keep one backup

When a verified candidate is ready to keep, run the following from the same clean commit. This works offline, creates no Git tag and makes no remote changes.

```sh
npm run release:local -- v0.1.0
npm run release:verify -- latest
```

Open **`backups/latest-release/`** in Finder. Git ignores this visible directory. It contains three items.

| Item | Contents |
| --- | --- |
| `release.json` | Version, exact source commit, SHA-256 hashes of the source archive and asset checksum list |
| `source.tar.gz` | A Git archive of that commit, without local changes or Git history |
| `assets/` | The complete verified release directory moved from `build/releases/<tag>/`, including both city packages and credits |

The first publication creates the backup. Preparing, verifying or drafting another version leaves it in place. Successful publication replaces it after verification and removes the older snapshot. Keep your own files outside this managed folder. Run `npm run release:verify -- latest` even while working on a different or modified checkout.

To recover locally, unpack `source.tar.gz` into a separate directory and follow the [web](city.md#restore-a-published-release) and [desktop](desktop.md#install-from-matching-source-and-data) instructions using the files in `assets/`. Keep an off-device copy for protection against disk failure.

Local publication is optional for GitHub. If you already published locally, the following steps use the verified backup and its original source commit, even if your working tree has since changed. Otherwise `npm run release:publish` saves the same backup when publication succeeds. Publishing in GitHub's browser interface does not run local scripts. In that case, run `release:local` yourself.

If publication is interrupted, check that no other release command is running. Preserve any `latest-release.next` or `latest-release.previous` directories alongside the backup until you have checked their contents. The script stops when it finds either directory. If GitHub already published the release and the candidate is still in `build/releases/`, use `release:local` at the same commit after resolving any interrupted directories.

## Create the tag automatically and push manually

Both `release:draft` and `release:publish` create a missing local tag after verifying the release. They reuse a matching tag and stop on a conflict. If the tag is missing on GitHub, the script prints the push command and stops before uploading anything.

To create the tag offline before your manual push, run the following commands in order.

```sh
npm run release:tag -- v0.1.0
git push origin refs/tags/v0.1.0
```

The tag points to the exact commit recorded in the package. If you also need to push changes on `main`, review them and run `git push origin main` separately. The city data stays on disk until the draft upload.

## Upload, review and publish in one command

Install the [GitHub CLI](https://cli.github.com/) and sign in with `gh auth login` using an account with release write access. Check the destination of `origin`. Once the tag has been pushed, run the following when you are ready to upload.

```sh
npm run release:publish
```

The command selects the only available local package, including the latest backup. When there are multiple versions, choose explicitly with `npm run release:publish -- v0.1.0`.

1. The script verifies the package and both tag targets, then finds the existing draft or [creates a new one](https://docs.github.com/en/rest/releases/releases#create-a-release). It uses the draft ID to upload only missing files. GitHub may show an `untagged-` link while the release is a draft.
2. The script checks the entire asset list, sizes and [SHA-256 digests](https://docs.github.com/en/rest/releases/assets). Review the draft, credits and downloads using the printed link.
3. Type `y` at the terminal prompt to publish. The script checks the remote tag and assets again before making the release public and saving the local backup. Press Enter to leave the verified draft unpublished. Without an interactive terminal the command stops at the draft.

To upload without a publication prompt, use `npm run release:draft` or `npm run release:draft -- v0.1.0`. Rerun either workflow after an interruption. The script reuses matching files and refuses to overwrite conflicting uploads or an already published release. If a remote file is incomplete, inspect the draft before removing that file manually. If GitHub has not supplied a digest yet, wait and retry.

Both remote commands refuse to run with `EDINMAP_OFFLINE=1`. There is no GitHub Actions job. [Cloudflare deployment](city.md#deploy-the-web-app-to-cloudflare) is separate.

## Keep Git text-only

Run `npm run git:check` to scan the index and locally reachable Git history. The offline CI and preparation commands also run it. It rejects generated data extensions and blobs containing NUL bytes or invalid UTF-8. To check staged files before each commit in a clone, use `git config --local core.hooksPath .githooks` if you have no existing hooks. Otherwise call `node tools/check-text.ts --index-only` from your existing pre-commit hook.
