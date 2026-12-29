# Fun_with_Tsumego

A reusable, pack-driven, mobile-first, non-commercial Go tsumego game. No backend, accounts,
cookies, analytics, ads, or paid APIs. Browser progress stays in localStorage.

Problems: **GoGameGuru (Younggil An & David Ormerod)**,
[original collection](https://github.com/gogameguru/go-problems),
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
Under the GoGameGuru collection's ShareAlike terms, modified or re-tagged versions
of that dataset published publicly must retain **CC BY-NC-SA 4.0**, with attribution. Redistributed derivative
source also retains these terms.

## Run and build

```sh
npm ci
npm run build:puzzles
npm run dev
npm run build
```

SGFs live in `data/sgf/{easy,intermediate,hard}/`. The compiler logs and skips
malformed files. Static hosting serves `dist/`; the tracked `public/puzzles/`
bundles are copied into it during the build.

## Study Vault and Blitz Hall of Fame

The **Endgame** tab opens a personal 官子 collection from `lecture-379.sgf`: 21 move-value
questions, 3 comparisons, and 21 recorded-sequence exercises. Its lecture attribution
is shown separately from GoGameGuru. Import an annotated lecture SGF to keep it in
your browser. See [Endgame study notes](docs/ENDGAME_STUDY.md) for the answer rules,
source-coordinate notes, and personal-file handling.

Endgame now starts with a short mixed session, a prominent turn banner, compact
answer cards, and a persistent Next action. Lesson details and imports sit behind
**Lesson details**; explanations open with **Why?**. Your session and review queue
resume on this device. Use **More** for collection switching, rankings, and settings;
Practice, Rush, Daily, and PK are grouped under **Play**.

The **Vault** tab shows the number of unmastered entries. Wrong moves and unsolved
Show Solution requests in Practice, Daily, and Rush save puzzles to **Study Vault**.
Repeated misses update the same entry and reopen it if previously mastered. Active
is the default filter; use Mastered or All to undo. The list and review screen both
offer a one-tap Mastered button. A clean first-try review solve also marks Mastered;
retrying or viewing the solution prevents automatic mastery for that review.
Clear All asks for confirmation. Unavailable puzzles can still be managed in the list.

**Blitz Hall of Fame** keeps the top 25 completed Rush runs on this device. Choose a
nickname before starting or replaying; blank names become Anonymous Stone. Points
are Easy 1, Intermediate 3, Hard 5, plus one point every five consecutive first-try
solves. Skips and misses break the streak. Difficulty advances by solved count,
independently of points. Accuracy is solved puzzles divided by puzzles presented,
including skips and the puzzle left unfinished when time expires. Runs save once
when time or lives run out; leaving Rush early does not publish an unfinished run.
Ties sort by accuracy, hard puzzles solved, then earliest finish time. Clear Local
Scores asks for confirmation. Nicknames, scores, and Vault entries use localStorage
only and are never sent anywhere.

Run the local feature checks with `node scripts/test-local-features.mjs`.

## Optional offline KataGo rank estimates

Install Python 3.10+ and a local [KataGo release](https://github.com/lightvector/KataGo/releases)
matching your hardware. Supply a local KataGo `.bin.gz` model file and the release's
`cpp/configs/analysis_example.cfg`. Models are never scraped or downloaded by this
project or its notebook. No Python packages are needed.
See the [official analysis protocol](https://github.com/lightvector/KataGo/blob/master/docs/Analysis_Engine.md).

```sh
python scripts/tag_difficulty_katago.py --katago /path/to/katago --config /path/to/analysis_example.cfg --model /path/to/network.bin.gz --limit 3
python scripts/tag_difficulty_katago.py --katago /path/to/katago --config /path/to/analysis_example.cfg --model /path/to/network.bin.gz --resume
npm run build
```

On Windows use paths to `katago.exe`, your config, and model. `--limit` caps newly
attempted puzzles across all folders; it writes real partial results, so use a copy
of `public/puzzles/` with `--puzzles-dir` for disposable experiments. `--resume`
reuses IDs only when source content, scoring version, and model filename match.
Use distinct filenames for different model weights. Changed config settings require
a run without `--resume`. `--timeout` defaults to 300 seconds per query.

Model selection order: `--model PATH`, `KATAGO_MODEL`, `/content/model.bin.gz`,
`/content/model.bin.gz.gz`, then the first filename (alphabetically) in local
`./models/*.bin.gz` or `./models/*.bin.gz.gz`. Explicit
CLI/environment paths must exist and end in `.bin.gz` or `.bin.gz.gz`; they never silently fall
back. The `models` directory is relative to the working directory. Supply the
model yourself; the Colab notebook offers an optional file upload.
The extra `.gz` suffix is accepted as a filename typo; model bytes are used unchanged.

Check output serialization without KataGo, a config, a model, or a GPU:

```sh
python scripts/tag_difficulty_katago.py --schema-check
python scripts/tag_difficulty_katago.py --dry-run --limit 3 --schema-output ./tmp/katago-schema-preview
```

Without `--schema-output`, no files are written. Optional preview JSONs and their
manifest are isolated from the live puzzle directory and marked `dryRun` /
`schemaCheckOnly`. Scores come from synthetic protocol fixtures, **not inference**;
do not publish these as difficulty estimates. This check verifies input extraction,
tag generation, and strict JSON serialization; it does not validate engine behavior
or model compatibility. `--config` is required only for real inference.

Output is checkpointed atomically to `public/puzzles/tagged/<difficulty>.json`,
retaining every original puzzle and adding `aiRank`, `aiScore`, `aiTaggedAt`, and
diagnostic `aiTagging` fields where analysis succeeds. The manifest selects these
files and records the originals as fallback. The app also retries original bundles
on missing or invalid tagged assets. To clear tags, remove the tagged directory and
run `npm run build:puzzles`. Rebuilding SGFs resets manifest paths; rerun the tagger
with `--resume` afterward to reselect current tagged bundles.

The tagger uses parsed setup stones and explicitly `right` first moves. Coordinates
convert top-left SGF array indices to GTP (skipping I). Both players are constrained
to the setup stones' bounding box plus two intersections, clipped to the board,
through depth 1000; pass remains available for legal continuations. Solutions outside
that region, missing correct moves, or illegal solution moves are skipped.
Analysis assumes Japanese rules and zero komi because these fields are absent from
the compiled puzzles. Engine errors/timeouts stop the run with a nonzero exit;
checkpoints can be resumed.

Each puzzle is queried at 1, 50, 200, and 800 visits. Correct-move raw policy mass
comes from the full `policy` array, including moves absent from `moveInfos`. The
first tested budget with a correct move ranked `order == 0` measures search effort;
if none agrees, effort is capped at maximum and recorded as null. These are sampled
budgets, not the exact visit at which a move first becomes best.

The uncalibrated score (0–100) combines 50% policy surprise
(`min(-log10(prior)/6, 1)`), 30% log-scaled visit budget, and 20% tree structure
(mean of depth capped at 30 and `log2(branches+1)` capped at 6). Depth is the longest
continuation below a correct first move; branch count counts extra alternatives
throughout the original tree, including refutations. Five-point score bands map to
`~15k` through `~1k`, then `~1d` through `~5d`. These **AI-estimated approximations
are not official human ratings**. Model, local restrictions, scoring assumptions,
and whole-board evaluation can disagree with SGF life/death goals. Review tags
before publishing; agreement with the SGF is not proof of correctness.

For a free Colab T4 workflow, open `scripts/colab_tag_puzzles.ipynb` in Google Colab
and follow its schema check or GPU, GitHub binary/config extraction, clone/upload,
local model selection, tagging, and ZIP export cells. It defaults to schema-only
mode, skipping binary downloads and CUDA installation. It offers
optional Google Drive backup. GPU availability and CUDA library compatibility must
be checked in the actual Colab runtime; this is separate from the offline web app.


## Pluggable puzzle packs

The header selects a pack from `public/puzzles/manifest.json`. One shared board,
runner and set of game modes serves every pack; saved progress, Vault entries and
Rush scores are scoped by pack, with non-destructive migration of existing
GoGameGuru history. The current GoGameGuru difficulty/tagged bundles and offline
schema-check pipeline are preserved.

See [the pack schema and Weiqi Lab integration example](docs/PUZZLE_PACKS.md).
Drop in a JSON array, add its metadata/count/license/path, and run
`npm run check:packs`, `npm test`, `npm run build`. No frontend fork is needed.
The inspected Weiqi Lab audit has 620 source records, not an installed 630-record
pack; the example accepts whatever actual export count is supplied. No bank has
been imported by the refactor.
