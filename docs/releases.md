# Release Edinburgh Map

Each GitHub Release pairs an existing Git tag with the web database and one complete offline city pack. The maintainer runs each step manually. No npm command in this workflow creates a Git tag, pushes Git history or deploys to Cloudflare.

## Prepare locally

Use a full clone on macOS with a clean working tree on `main`. Install Node 24 or 26 and the dependencies with `npm ci`. Have the [web data and previews](city.md#rebuild-the-assets), [full desktop pack](desktop.md) in `.review/edinburgh` and the repo-local Cargo dependency cache ready. Run `tools/cargo.sh build --locked --release` once if the cache needs populating. Packaging builds the verifier offline and checks the existing city data. Rebuild changed data before packaging.

```sh
npm run release:prepare
```

With no stable local tags the first version comes from `package.json`, currently `v0.1.0`. After that the default is one patch above the highest local `vX.Y.Z` tag. The command works offline, so make sure your local tags are current. Other choices include `npm run release:prepare -- minor`, `-- major` or an explicit unused tag such as `npm run release:prepare -- v1.0.0`. Version selection leaves the npm and Rust package files alone. The `v1` in the archive names describes the data layout independently of the app tag.

Preparation checks the Git index and history, web manifest, previews, native index and geometry. It writes to `.review/releases/<tag>.partial`, verifies checksums, then renames the directory to `.review/releases/<tag>`. An existing directory is never overwritten. If preparation failed, inspect the partial output and move it aside before retrying.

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
