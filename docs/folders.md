# Local files and build outputs

Run commands from the repository root. The source folders are `apps/`, `cities/`, `modes/`, `shared/`, `tools/`, `tests/` and `docs/`. Git also tracks configuration, text assets, source credits and manifests.

## What to keep

| Directory | Purpose and recovery |
| --- | --- |
| `data/edinburgh/inputs/` | Local survey originals, reference photos, inventories and indexes used by reconstruction. Back up these inputs. Some source URLs change over time. `CITY_CACHE` can point to an alternate input directory. |
| `data/edinburgh/blender/` | [Shared rendering assets](blender-materials.md) and local editable scenes. The web release archive restores three runtime binaries. The optional `blender-sources.zip` supplies editable scenes. |
| `data/edinburgh/prepared/` | Transferable navigation, furniture, terrain and relief inputs for offline compilation. Keep them with the corresponding data revision. |
| `public/city/` and `public/views/` | Inputs to the web build. Git tracks the metadata. Restore the compiled files and JPEG previews from the [matching release](city.md#restore-a-published-release). |
| `build/desktop/edinburgh/` | Pack input for a fresh installation. For a street installation this path can link to the verified map inside `build/desktop/Edinmap.app`. The launcher always reads its embedded map. |
| `build/releases/<tag>/` | [Verified packages](releases.md) ready for manual upload. Preserve the whole folder and its source revision until publication. |
| `backups/retired-builds/` | Superseded local applications and previews. These files are outside the active build and preview directories. |
| `backups/latest-release/` | [One published snapshot](releases.md#publish-locally-and-keep-one-backup) containing the source archive, metadata and all verified web and desktop release assets. Verify with `npm run release:verify -- latest`. |
| `backups/git/` | Separate Git recovery bundles, if present. Release rotation leaves these alone. Keep separate backups off the working disk. |

Git ignores `data/`, `build/` and `backups/`. They are outside the public web root. Avoid blanket cleanup of ignored files or the entire build directory.

## What can be rebuilt

- `build/web/` contains the complete static site. Each web build replaces this directory after validating the new output. Keep personal files elsewhere. The Cloudflare adapter manages its separate `.cloudflare/` output. Deployment uses the checked Worker assets.
- `build/desktop/target/` contains Cargo products. `build/desktop/work/` holds temporary compiler files and icon intermediates. Rebuild the app with `npm run build:desktop` or `tools/local-app.sh`. The desktop installation itself requires no Node runtime.
- `build/staging/` contains candidate packs, web comparisons and reconstruction reports. Keep any comparisons you want before clearing it. `build/checks/` contains test results, snapshots and route samples.
- `.city-cache/` holds toolchains, dependencies, the Python environment and legacy working files. Removing toolchains or dependencies requires reinstalling them before offline builds. Astro, Cloudflare and npm manage their own cache directories.
- Older checkouts may contain historical material under `.review/` or `.local-build/`. No current build, launch or release command depends on either directory. Inspect old results before removing them.

## Upgrading an existing checkout

Close the viewer first. Move an existing `.review/edinburgh` pack to `build/desktop/edinburgh` and any `.review/releases` candidates to `build/releases` only if the destinations are unused. Keep older candidates separate if the same tag was prepared for a different commit. A release candidate stays bound to its original source commit.

If the root `Edinmap.app` is the old shortcut to `build/Edinmap.app`, move that shortcut aside before rebuilding. Leave unrelated apps alone. Move any prepared survey inputs from `.survey-input/` to `data/edinburgh/prepared/`. For legacy reconstruction data, set `CITY_CACHE` to the absolute path of the existing input cache, or move the files listed in `public/city/v1/sources.json`, survey catalogues, source photos and associated indexes to `data/edinburgh/inputs/`. Leave the Python environment in its original location. Verify with `node tools/audit-inputs.ts` and `npm run city:verify`.
