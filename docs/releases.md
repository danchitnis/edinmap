# Release Edinburgh Map

Each GitHub Release pairs an existing Git tag with the web database and one complete offline city pack. The maintainer runs each step manually. No npm command in this workflow creates a Git tag, pushes Git history or deploys to Cloudflare.

## Prepare locally

Use a full clone on macOS with a clean working tree on `main`. Install Node 24 or 26 and the dependencies with `npm ci`. Have the [web data and previews](city.md#rebuild-the-assets), [full desktop pack](desktop.md) in `build/desktop/edinburgh` and the repo-local Cargo dependency cache ready. Run `tools/cargo.sh build --locked --release` once if the cache needs populating. Packaging builds the verifier offline and checks the existing city data. Rebuild changed data before packaging.

```sh
npm run release:prepare
```

With no stable local tags or local release backup the first version comes from `package.json`, currently `v0.1.0`. After that the default is one patch above the highest version found in local `vX.Y.Z` tags and the latest backup. The command works offline, so make sure your local tags are current. Other choices include `npm run release:prepare -- minor`, `-- major` or an explicit unused tag such as `npm run release:prepare -- v1.0.0`. Version selection leaves the npm and Rust package files alone. The `v1` in the archive names describes the data layout independently of the app tag.

Preparation checks the Git index and history, web manifest, previews, native index and geometry. It writes to `build/releases/<tag>.partial`, verifies checksums, then renames the directory to `build/releases/<tag>`. An existing directory is never overwritten. If preparation failed, inspect the partial output and move it aside before retrying.

Use the exact version printed by preparation in place of `v0.1.0` throughout this example.

```sh
npm run release:verify -- v0.1.0
```

This local check verifies the commit and tag recorded in `source.txt`, filenames, contiguous parts, size limits and SHA-256 hashes. Keep the prepared directory unchanged until publication. Review the following assets.

| File | Purpose |
| --- | --- |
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

Local publication is optional for GitHub. If you already published locally, the following steps use the backed-up assets for that version at the matching commit. Otherwise `npm run release:publish` saves the same backup when publication succeeds. Publishing in GitHub's browser interface does not run local scripts. In that case, run `release:local` yourself.

If publication is interrupted, check that no other release command is running. Preserve any `latest-release.next` or `latest-release.previous` directories alongside the backup until you have checked their contents. The script stops when it finds either directory. If GitHub already published the release and the candidate is still in `build/releases/`, use `release:local` at the same commit after resolving any interrupted directories.

## Tag and push manually

Review the exact commands printed by preparation. The tag command pins the prepared commit. The equivalent commands below assume `HEAD` still matches `source.txt`.

```sh
git tag v0.1.0 HEAD
git push origin main refs/tags/v0.1.0
```

A Git push transfers the source and tag. The data stays on disk until the next step.

## Upload a draft manually

Install the [GitHub CLI](https://cli.github.com/) and sign in with `gh auth login` using an account with release write access. Use a recent CLI with `gh api --slurp` support. Check that `origin` points at the intended GitHub.com repository. Run this command only when ready to upload.

```sh
npm run release:draft -- v0.1.0
```

This checks the local package and both local and remote tag targets. It [creates an unpublished draft](https://cli.github.com/manual/gh_release_create) or resumes one for the same tag. It uploads only missing files and compares the complete remote asset list, sizes and [SHA-256 digests](https://docs.github.com/en/rest/releases/assets) with the local files. It never overwrites an asset. If interrupted, rerun the same command. For a mismatched or incomplete remote file, review the draft and remove only the failed asset yourself before retrying. If GitHub has not supplied a digest yet, wait and retry.

## Publish manually

Open the repository's Releases page, review the draft notes, tag, credits, downloads and verification results. Only when ready, run the separate publication command.

```sh
npm run release:publish -- v0.1.0
```

This checks the source, tags and every uploaded file again before [publishing the existing draft](https://cli.github.com/manual/gh_release_edit). Missing or unexpected assets stop publication. Both remote commands refuse to run with `EDINMAP_OFFLINE=1`. There is no GitHub Actions job. [Cloudflare deployment](city.md#deploy-the-web-app-to-cloudflare) is separate.

## Keep Git text-only

Run `npm run git:check` to scan the index and locally reachable Git history. The offline CI and preparation commands also run it. It rejects generated data extensions and blobs containing NUL bytes or invalid UTF-8. To check staged files before each commit in a clone, use `git config --local core.hooksPath .githooks` if you have no existing hooks. Otherwise call `node tools/check-text.ts --index-only` from your existing pre-commit hook.
