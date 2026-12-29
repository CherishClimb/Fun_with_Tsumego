# Personal Endgame Collection · 官子

Open the **Endgame** tab to learn from `lecture-379.sgf`.

The screen opens straight into a five-question mixed session. A large stone and
**BLACK TO PLAY / WHITE TO PLAY** sit above the board. Questions and answer cards
are short; the bottom bar keeps **Hint**, **Reveal**, and **Next** nearby. After an
answer, use **Why?** for the lecturer's explanation. The mobile bar respects safe
areas, and desktop keeps the board beside the answer panel.

Your activity, session position, answers, and review queue resume from localStorage.
Hints, wrong attempts, and retries prevent a first-try result even after a reload.
At the end, review the questions you needed help with or choose another short
session. You can pause on the summary and return later. In **Lesson details**, use
the Practice selector to focus only on values, comparisons, or recorded sequences.
The three-question comparison activity stays three questions without duplicates.

Navigation is **Play · Endgame · Vault · More**. Play contains Practice, Rush,
Daily, and PK. More contains rankings, collection switching/import, sound,
coordinates, and Credits. The standard puzzle runner also uses the large turn
banner; automatic opponent moves are labelled **BLACK/WHITE REPLIES…**.

- **Move values:** choose the annotated point value and sente/gote status. “Just
  over” and “at least” remain bounds, not invented exact numbers.
- **Which is biggest?:** compare two or three moves on the same board for the same
  player. Only exact gote annotations are compared. Both answers are accepted for
  ties; sente is never ranked against gote by raw point count alone.
- **Play the sequence:** reproduce both sides of the recorded lecture continuation.
  Tap twice on touch screens to confirm a stone. Pass is available. Reveal the
  explanation to read the original comments and step through the recorded line.

The supplied lecture yields **21 value questions, 3 comparisons, and 21 sequence
exercises** from 6 teaching diagrams. Three source coordinate discrepancies are
flagged and excluded from value/comparison grading. All replay lines are checked
for legal stone placement and captures. The first recorded continuation is used
as a demonstration, not treated as proof that all alternative moves are wrong.

The author’s point counts are the answer key. They are not new engine evaluations
or independently certified estimates. A move’s sente/gote status and counting
convention matter; these exercises preserve the lecture’s wording.

The local optional `public/lessons/personal/lecture-379.sgf` file lets this lesson
open immediately. Alternatively, use **Import lecture SGF** in the Endgame screen.
Open **Lesson details** to access the importer. The browser extracts Black/White point-value comments, validates the demonstrated
lines, and stores the original imported lesson and completion progress only in
localStorage. No file is sent to a server. Imports with no suitable annotations
report an error rather than inventing answers.

Source credit: **Zhao YuHong 7p and Guo Juan 5p**, as named in the SGF. This personal
lecture material is separate from the CC BY-NC-SA 4.0 GoGameGuru collection. Its
own source attribution is visible in the Endgame screen and Credits. The
`public/lessons/personal/` and `data/personal/` directories are excluded from Git.
Vite includes personal files in local builds while they are present; leave them
out when preparing a public build without the lecture material.

Desktop shortcuts: **R** retry, **N** next, **C** toggle focus/full board.
Revealing an answer does not mark the exercise completed. Completion is isolated
from Practice, Rush, Daily, and Study Vault statistics.

Run checks with `node scripts/test-endgame.mjs`, then `npm run build`.
