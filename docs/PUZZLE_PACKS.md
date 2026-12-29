# Puzzle packs (schema 2 index, schema 1 puzzle arrays)

The existing frontend/board/runner serves every pack. Add data and metadata; do
not fork Rush, Daily, Study Vault or Hall of Fame. The application remains local-only
and non-commercial. Pack metadata describes each dataset separately; it does not
relicense the host application or another dataset. Existing GoGameGuru credits stay
visible on every screen and in Credits, alongside the selected pack's attribution.

## Install a pack

1. Place an array of engine-format puzzles at `public/puzzles/weiqi-lab/puzzles.json`.
2. Add the entry below to `packs` in `public/puzzles/manifest.json`, leaving the
   existing GoGameGuru entry and legacy top-level fields in place.
3. Set `count` to the array's **actual** length. Set `defaultPackId` if desired.
4. Run `npm run check:packs`, `npm test` and `npm run build`.
5. Choose the pack in the header. Switching is disabled during an active Rush run.

```json
{
  "schemaVersion": 2,
  "defaultPackId": "weiqi-lab",
  "packs": [
    {
      "id": "weiqi-lab",
      "title": "Weiqi Lab",
      "license": "CC BY 4.0",
      "count": 630,
      "path": "/puzzles/weiqi-lab/puzzles.json",
      "languages": ["zh-Hans", "de", "en"],
      "difficultyRange": "unrated",
      "unlistedMoves": "uncovered",
      "attribution": {
        "source": "Use the actual pack author and adaptation credit",
        "repoUrl": "https://github.com/omer-faruq-xteink/touch-licorice-apps",
        "licenseUrl": "https://creativecommons.org/licenses/by/4.0/"
      }
    }
  ]
}
```

This is an illustrative 630-record entry, **not an installed or validated bank**.
The inspected Weiqi Lab source audit currently says **620 raw / 619 valid**, rather
than 630. Use the actual exported count and rights for your eventual collection;
do not pad it or infer rights for additional records. No Weiqi Lab/private bank was
copied or published by this refactor. The one-record original format fixture in
`docs/examples/puzzle-pack.json` is executable schema data, not a real bank.

`id`: stable lowercase kebab-case; `title` and `license`: nonempty strings;
`count`: nonnegative integer; `path`: local `/puzzles/...json` (no external hosts,
query strings or traversal). Optional `languages` is a string array and describes
content availability, not UI translation. `difficultyRange` is a string or two
string endpoints; it does not establish a human rank. Optional `attribution` has
`source`, HTTPS `repoUrl` and/or `licenseUrl`. Do not change an installed pack's ID
casually: it owns that pack's saved history. Different grants such as CC BY-NC-SA
4.0 and CC BY 4.0 are separate entries/data files, never a blanket license rewrite.

## Puzzle array

```json
[
  {
    "id": "capture-001",
    "difficulty": "easy",
    "title": "Capture the white stone",
    "source": "Original format example, not a collection puzzle",
    "boardSize": 9,
    "playerToMove": "B",
    "comment": "Black to capture.",
    "blackStones": [[2, 0], [1, 1]],
    "whiteStones": [[1, 0]],
    "moves": [
      {"color": "B", "x": 0, "y": 0, "outcome": "right", "children": []}
    ]
  }
]
```

All listed fields are required. Coordinates are zero-based `[x,y]` from the true
board's top-left; board size is an integer 2–25. Setup cannot overlap or duplicate
points. Difficulty is `easy | intermediate | hard` (a game bucket, not certified
rank). `playerToMove`/move `color` are `B | W`. Every move has a `children` array;
`outcome` is `right | wrong | unknown` when provided; comments and capture lists
are optional. A pass has `pass: true`; non-pass points must be in bounds. Optional
`aiRank`, finite `aiScore` (0–100), and `aiTaggedAt` preserve existing tagger output;
synthetic `aiTagging.dryRun` data is rejected by the game. Structural validation is
not a solution/legality/rights certificate. Duplicate local IDs or wrong counts
reject the pack, with a visible error; another pack remains selectable.

The tree is the existing runner's format: the solver's listed accepted move is
`right`, its reply/continuation is in `children`, and a terminal accepted leaf
solves. Explicit failures use `wrong` plus their reviewed refutation. Put the
intended deterministic reply first among accepted reply children. Do not invent
wrong branches or turn a missing solution into a successful leaf.

`unlistedMoves` is `wrong` by default, preserving the existing GoGameGuru UX.
Weiqi Lab exports should use `uncovered`: an unlisted legal move or explicitly
unknown branch leaves board/progress unchanged, shows a neutral notice, and costs
no life or Vault miss. This policy may be set per pack or puzzle (pack wins).

Weiqi Lab's internal `weiqi-lab.puzzle` v1 records are supported by the Import
button (a single record, array, `{ "puzzles": [...] }`, or the native full-import
`{ "records": [...], "rows": [...] }` wrapper). The strict v1 adapter reads
`problem.setup`, `problem.toPlay`, `problem.goal`, `problem.tree` and the structured
source difficulty. It maps success/failure/continue explicitly, keeps main and
primary ordering, replays captures and linear refutations, and preserves the
entire original record in `puzzle.weiqiLab`. No review or AI status is promoted.
An unsupported or illegal branch rejects its whole record, with a reason; it is
never pruned into an apparently correct leaf. Native passes, other ko profiles
and display-only epilogues currently require further adapter work and are
rejected explicitly. The installed collection has none of those constructs.

### Installed Weiqi Lab collection

Select **Weiqi Lab — Touch Licorice** in the regular pack selector, then use
Practice's difficulty buttons and Previous/Next/Random controls, or play Rush.
There is no separate review mode. The normal engine, pack-scoped progress and
Study Vault apply. The collection has **619 playable records**: 300 easy, 199
intermediate, 120 hard. The original source has 620 records, not 630;
Intermediate 93 contains an unsupported pass and remains excluded. See
`public/puzzles/weiqi-lab/import-report.json` for its source location and reason.

This is the pinned Touch Licorice collection by omer-faruq, CC BY 4.0, adapted
through Weiqi Lab. Its provenance and license are separate from GoGameGuru's
CC BY-NC-SA 4.0 metadata. These source levels describe solution length, not
kyu/dan rank. No AI rank is assigned. Each puzzle shows its goal and that AI
verification is pending. Structural and Go legality checks do **not** establish
life/death correctness or defense completeness. Existing KataGo reports and
publication gates in Weiqi Lab are unchanged; loading this local pack does not
certify it. No analysis, framing, deployment or publication is performed here.
Unlisted legal moves are `uncovered`, without a mistake penalty.

To reproduce offline from Weiqi Lab's existing pinned normalized import:

```powershell
node scripts/install-touch-licorice.mjs 'C:\Users\viven\Desktop\Go World\.cache\go-content\import\0f91deb3c8519254251ecc58e54a06afa644b68c\full-import.json'
# Preview first; add --write to install the array, report and normal manifest entry.
```

The installer checks source commit/file hashes recorded in the normalized input,
row identities, quarantine, all converted branches and legality. It records the
input SHA-256 for reproducibility; it does not fetch or independently authenticate
raw source bytes. `npm test` also compares all 4,208 solver nodes, 844 opponent
replies and 2,137 refutation moves against their retained native records and
replays every puzzle's primary solution with the actual game engine.

## IDs and localStorage

JSON IDs stay pack-local for offline tagging. At load time each becomes
`<packId>:<encodeURIComponent(localId)>`, e.g. `weiqi-lab:capture-001`. This avoids
hyphen ambiguities (`a-b/c` versus `a/b-c`); `localId` and `packId` are added only
in memory. Files may reuse the same local ID in different packs.

Progress, Study Vault and Hall of Fame use the existing key names with
`:pack:<packId>` appended. All solved IDs, Daily progress/streaks, Rush bests,
Vault mastery/miss counts and top-25 runs are isolated. Nickname remains a shared
local preference. The selection key is `fun_with_tsumego_selected_pack_v1`.
Only `gogameguru` inherits the old unscoped v1 keys; puzzle references are qualified
while loading. Writes use the scoped keys, leaving v1 backups intact. Clearing a
scoped list writes an empty value, so old backup entries cannot reappear. The
original collection retains its Daily seed; other packs have distinct seeds.

## Existing compiler/tagger compatibility

`gogameguru.pack.json` is a lightweight descriptor referencing the existing
`easy.json`, `intermediate.json`, `hard.json` and optional tagged/fallback paths.
There is no duplicate combined GoGameGuru puzzle array. The index retains its
legacy `difficulties`, attribution and totals for the existing Python CLI.
`npm run build:puzzles` rebuilds only GoGameGuru and preserves other pack entries,
paths and the selected default. It leaves local puzzle IDs unchanged.

The tagger keeps the descriptor and legacy fields synchronized. Existing commands
still work, without a model/GPU/network or live writes in schema-check mode:

```sh
python -B scripts/tag_difficulty_katago.py --schema-check
python -B scripts/tag_difficulty_katago.py --dry-run --limit 3 --schema-output ./tmp/schema-preview
```

These CLI commands still target the legacy GoGameGuru difficulty bundles. Use
`npm run check:packs` to validate **all** installed packs (or
`node scripts/check-packs.mjs /path/to/puzzles`). It reuses the actual browser
validators and fallback logic. The development/test loader uses Node 22.15+ (tested
with Node 24); no dependency installation is needed. Dry-run previews remain
schema-only and are not publishable game assets. A missing/invalid tagged bundle
falls back to its original; it never falls back to another pack's data.


The concurrently added PK feature and its original challenge URLs are retained.
Its existing link protocol is GoGameGuru-only; it receives original local IDs,
while the shared runner still records pack-scoped progress. Other packs are not
silently offered as interchangeable PK challenges. Leave PK before switching packs.
