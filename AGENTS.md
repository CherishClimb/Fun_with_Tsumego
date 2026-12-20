# AGENTS.md — Fun_with_Tsumego

Permanent project rules for **Fun_with_Tsumego**, a standalone, non-commercial, mobile-first Go/Weiqi tsumego web game.

## 1. Strictly Non-Commercial (CC BY-NC-SA 4.0)
- This project uses the open-licensed GoGameGuru problem collection under **CC BY-NC-SA 4.0**.
- **Zero ads**, **zero paywalls**, **zero pricing copy**, and **zero sponsorship/donation upsells**.
- **Zero links to commercial courses, paid Go servers, books, or external training products**.
- Keep any derivative puzzle bundles or redistributed source code under the same CC BY-NC-SA 4.0 ShareAlike terms.

## 2. Attribution
- Always maintain clear, visible attribution to **GoGameGuru (Younggil An & David Ormerod)** on every screen (footer and Credits modal).
- Include links to:
  - Problem collection: https://github.com/gogameguru/go-problems
  - License: https://creativecommons.org/licenses/by-nc-sa/4.0/

## 3. Privacy-First & Zero Backend
- No backend server, no database, no accounts, and no login flows.
- No cookies, no analytics, no telemetry, and no third-party tracking scripts or external font/CDN trackers.
- Store all user state (streaks, solved puzzle IDs, daily challenge progress, personal bests, and preferences) exclusively in `localStorage`.

## 4. Mobile-First Responsive Design
- Design for **360px–430px** mobile viewports first with zero horizontal overflow.
- Scale cleanly to tablet and desktop, switching to a centered two-column split layout at `lg+` (board on the left; controls, SGF comments, and keyboard shortcuts on the right).
- Respect mobile safe areas (`env(safe-area-inset-bottom)`, etc.) for sticky bottom action bars.

## 5. Touch Ergonomics & Accessibility
- Prevent accidental touch misclicks on the board:
  - **Touch devices**: first tap previews a ghost stone, second tap on the same intersection confirms placement.
  - **Desktop mouse**: hover previews a ghost stone, single click places immediately.
- **All interactive buttons and controls must be at least 44×44px** (`min-h-[44px] min-w-[44px]`).
- Use `touch-action: manipulation` on the board and interactive controls to avoid double-tap zoom delays.
- Provide visible focus states, clear status announcements (`aria-live`), and keyboard shortcuts (`R` for retry, `N` for next, `C` for crop toggle) on desktop.

## 6. Repository Conventions
- Raw SGF puzzles live in `data/sgf/<difficulty>/` (`easy`, `intermediate`, `hard`).
- Run `npm run build:puzzles` to compile SGF files into `public/puzzles/<difficulty>.json` and `public/puzzles/manifest.json`.
- Malformed SGF files must be skipped gracefully with summary counts logged by `scripts/sgf-to-json.mjs`.
- Keep mock/sample puzzles strictly self-contained and clearly marked in `data/sgf/easy/` until the full GoGameGuru collection is dropped in.
