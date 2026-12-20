# SGF Puzzle Directory

Drop `.sgf` problem files from the open-licensed **GoGameGuru** collection here, organized by difficulty folder:

```text
data/sgf/
├── easy/           # Beginner / easy life & death and tesuji SGF files
├── intermediate/   # Intermediate SGF files
└── hard/           # Advanced / hard SGF files
```

## Source & License Attribution
- Source repository: https://github.com/gogameguru/go-problems
- Authors: **Younggil An & David Ormerod** (GoGameGuru)
- License: **CC BY-NC-SA 4.0** — https://creativecommons.org/licenses/by-nc-sa/4.0/

Because this collection is licensed under **CC BY-NC-SA 4.0**, all puzzle data and derivative builds in this app must remain strictly **non-commercial**, retain full attribution to GoGameGuru, and be shared under the same license.

## How to Import the Full Collection
1. Download or clone `https://github.com/gogameguru/go-problems`.
2. Copy the `.sgf` files into the matching subfolders (`easy/`, `intermediate/`, `hard/`). Nested subdirectories inside each difficulty folder are supported recursively.
3. Run:
   ```bash
   npm run build:puzzles
   ```
   This compiles the SGF files into static JSON bundles under `public/puzzles/<difficulty>.json` and generates `public/puzzles/manifest.json`. Malformed files are skipped gracefully with summary counts logged in the terminal.

## Sample Puzzles
Three self-contained sample puzzles are included in `data/sgf/easy/` so the app runs and can be tested immediately before importing the full GoGameGuru collection.
