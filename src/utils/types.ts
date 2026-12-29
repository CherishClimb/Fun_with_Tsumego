export type Color = 'B' | 'W';

export type Difficulty = 'easy' | 'intermediate' | 'hard';

export type GameMode = 'practice' | 'rush' | 'daily' | 'pk' | 'vault' | 'hall' | 'endgame' | 'more';

export type Point = [number, number];

export type Outcome = 'right' | 'wrong' | 'unknown';

export interface PuzzleMoveNode {
  color: Color;
  x: number;
  y: number;
  pass?: boolean;
  comment?: string;
  captures?: Point[];
  outcome?: Outcome;
  children: PuzzleMoveNode[];
}

export interface Puzzle {
  /** Original native record, including provenance and unchanged validation status. */
  weiqiLab?: Record<string, unknown>;
  /** Runtime identity only; JSON IDs remain local to the pack. */
  packId?: string;
  unlistedMoves?: 'wrong' | 'uncovered';
  localId?: string;
  aiRank?: string;
  aiScore?: number;
  aiTaggedAt?: string;
  id: string;
  difficulty: Difficulty;
  title: string;
  source: string;
  boardSize: number;
  playerToMove: Color;
  comment: string;
  blackStones: Point[];
  whiteStones: Point[];
  moves: PuzzleMoveNode[];
}

export interface PuzzleManifest {
  generatedAt: string;
  attribution: {
    source: string;
    repoUrl: string;
    license: string;
    licenseUrl: string;
  };
  difficulties: Record<
    Difficulty,
    {
      count: number;
      skipped: number;
      file: string;
      fallbackFile?: string;
    }
  >;
  totalPuzzles: number;
  totalSkipped: number;
}

export type BoardGrid = (Color | null)[][];

export interface MoveResult {
  valid: boolean;
  reason?: 'occupied' | 'suicide' | 'ko' | 'out_of_bounds';
  board: BoardGrid;
  captured: Point[];
  nextKo: Point | null;
}

export interface ViewportBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface StoredProgress {
  solvedIds: string[];
  rushBestScore: number;
  rushBestStreak: number;
  dailyCompletedDates: string[];
  dailyStreak: number;
  dailyProgress: {
    date: string;
    solvedIds: string[];
    failedIds: string[];
  };
  settings: {
    soundEnabled: boolean;
    showCoords: boolean;
    tapConfirmMode?: 'double' | 'single';
  };
}

export type PackCategory = 'life-and-death' | 'endgame';

export interface PuzzlePack {
  id: string;
  title: string;
  license: string;
  count: number;
  path: string;
  category?: PackCategory;
  storage?: 'asset' | 'local' | 'cloud';
  chunkCount?: number;
  unlistedMoves?: 'wrong' | 'uncovered';
  languages?: string[];
  difficultyRange?: string | [string, string];
  attribution?: { source: string; repoUrl?: string; licenseUrl?: string };
}
export interface PuzzlePackIndex {
  schemaVersion: 2;
  defaultPackId: string;
  packs: PuzzlePack[];
}
