export type Color = 'B' | 'W';

export type Difficulty = 'easy' | 'intermediate' | 'hard';

export type GameMode = 'practice' | 'rush' | 'daily';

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
  };
}
