#!/usr/bin/env python3
"""Offline KataGo difficulty estimates. Python 3.10+, standard library only.

Protocol: https://github.com/lightvector/KataGo/blob/master/docs/Analysis_Engine.md
Puzzle derivatives remain CC BY-NC-SA 4.0; GoGameGuru: Younggil An & David Ormerod.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import queue
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone

DIFFICULTIES = ('easy', 'intermediate', 'hard')
BUDGETS = (1, 50, 200, 800)
VERSION = 'katago-heuristic-v1'


def resolve_model(explicit=None):
    """Local files only. Explicit CLI/env choices never silently fall back."""
    chosen = explicit or os.environ.get('KATAGO_MODEL')
    if chosen:
        candidate = Path(chosen).expanduser()
    else:
        local_models = set(Path('models').glob('*.bin.gz')) | set(Path('models').glob('*.bin.gz.gz'))
        defaults = [Path('/content/model.bin.gz'), Path('/content/model.bin.gz.gz'), *sorted(local_models)]
        candidate = next((p for p in defaults if p.is_file()), defaults[0])
    if not candidate.is_file() or not candidate.name.endswith(('.bin.gz', '.bin.gz.gz')):
        raise ValueError(
            f'Local model not found or not a .bin.gz file: {candidate}. '
            'Supply a KataGo .bin.gz file with --model PATH or KATAGO_MODEL, '
            'or place it at /content/model.bin.gz or ./models/*.bin.gz '
            '(an accidental extra .gz filename suffix is also accepted). '
            'No model is downloaded automatically. Use --schema-check to check without a model.')
    return candidate


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.json.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(path)


def write_manifest(root, manifest):
    """Keep the pack descriptor in sync while retaining the legacy CLI API."""
    if isinstance(manifest.get('packs'), list):
        pack = next((p for p in manifest['packs'] if p.get('id') == 'gogameguru'), None)
        if pack is None:
            raise ValueError('Legacy tagger requires a gogameguru pack entry')
        descriptor = {k: v for k, v in manifest.items()
                      if k not in ('packs', 'defaultPackId', 'schemaVersion')}
        pack['path'] = '/puzzles/gogameguru.pack.json'
        pack['count'] = sum(entry['count'] for entry in manifest['difficulties'].values())
        atomic_json(root / 'gogameguru.pack.json', descriptor)
    atomic_json(root / 'manifest.json', manifest)


def fingerprint(puzzle):
    source = {k: v for k, v in puzzle.items() if not k.startswith('ai')}
    return hashlib.sha256(json.dumps(source, sort_keys=True).encode()).hexdigest()


def coord(x, y, size):
    if not (0 <= x < size and 0 <= y < size):
        raise ValueError(f'Invalid intersection {x},{y}')
    return 'ABCDEFGHJKLMNOPQRST'[x] + str(size - y)


def move_coord(node, size):
    return 'pass' if node.get('pass') else coord(node['x'], node['y'], size)


def tree_stats(nodes):
    """Maximum solution depth, and extra alternatives across the entire SGF tree."""
    depth, branches = 0, max(0, len(nodes) - 1)
    for node in nodes:
        child_depth, child_branches = tree_stats(node.get('children', []))
        depth = max(depth, 1 + child_depth)
        branches += child_branches
    return depth, branches


def position(puzzle):
    size = puzzle['boardSize']
    if not isinstance(size, int) or not 2 <= size <= 19:
        raise ValueError('Only board sizes 2..19 are supported')
    player = puzzle['playerToMove']
    if player not in ('B', 'W'):
        raise ValueError('Invalid playerToMove')
    stones = puzzle['blackStones'] + puzzle['whiteStones']
    if not stones or len({tuple(p) for p in stones}) != len(stones):
        raise ValueError('Missing or overlapping setup stones')
    correct = [n for n in puzzle['moves'] if n.get('outcome') == 'right' and n['color'] == player]
    if not correct:
        raise ValueError('No explicitly correct first moves in parsed solution tree')
    correct_moves = {move_coord(n, size) for n in correct}
    min_x = max(0, min(p[0] for p in stones) - 2)
    max_x = min(size - 1, max(p[0] for p in stones) + 2)
    min_y = max(0, min(p[1] for p in stones) - 2)
    max_y = min(size - 1, max(p[1] for p in stones) + 2)
    allowed = [coord(x, y, size) for y in range(min_y, max_y + 1) for x in range(min_x, max_x + 1)]
    if not correct_moves.issubset(set(allowed) | {'pass'}):
        raise ValueError('Correct first move outside local region; review puzzle manually')
    # Allow passing in later play, needed for legal local life/death continuations.
    allowed.append('pass')
    depth, _ = tree_stats(correct)
    _, branches = tree_stats(puzzle['moves'])
    request = {
        'initialStones': [[c, coord(x, y, size)] for c, key in [('B', 'blackStones'), ('W', 'whiteStones')]
                          for x, y in puzzle[key]],
        'initialPlayer': player, 'moves': [], 'rules': 'japanese', 'komi': 0,
        'boardXSize': size, 'boardYSize': size, 'analyzeTurns': [0], 'includePolicy': True,
        'allowMoves': [{'player': c, 'moves': allowed, 'untilDepth': 1000} for c in ('B', 'W')],
    }
    indices = [size * size if n.get('pass') else n['y'] * size + n['x'] for n in correct]
    return request, correct_moves, indices, depth, branches


class Engine:
    def __init__(self, binary, config, model, timeout):
        self.timeout = timeout
        self.counter = 0
        self.responses = queue.Queue()
        self.process = subprocess.Popen([binary, 'analysis', '-config', str(config), '-model', str(model)],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        text=True, encoding='utf-8', bufsize=1)
        # stderr inherits the terminal, so diagnostics cannot block a full pipe.
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        try:
            for line in self.process.stdout:
                try:
                    self.responses.put(json.loads(line))
                except json.JSONDecodeError:
                    self.responses.put({'error': 'Non-JSON engine stdout: ' + line[:200]})
        finally:
            self.responses.put({'error': 'KataGo exited or closed stdout'})

    def query(self, request, visits):
        self.counter += 1
        ident = str(self.counter)
        self.process.stdin.write(json.dumps(dict(request, id=ident, maxVisits=visits)) + '\n')
        self.process.stdin.flush()
        deadline = time.monotonic() + self.timeout
        while True:
            try:
                result = self.responses.get(timeout=max(0, deadline - time.monotonic()))
            except queue.Empty as exc:
                raise RuntimeError(f'KataGo timed out after {self.timeout}s') from exc
            if 'error' in result:
                raise RuntimeError(str(result['error']))
            if 'warning' in result:
                print('KataGo warning:', result['warning'], file=sys.stderr)
                continue
            if result.get('id') == ident and not result.get('isDuringSearch', False):
                return result

    def close(self):
        if self.process.stdin:
            try:
                self.process.stdin.close()
            except OSError:
                pass  # Engine may have exited before buffered stdin could flush.
        try:
            self.process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.process.kill()
            self.process.wait()
        self.process.stdout.close()


def tag(puzzle, engine, model_name):
    request, correct, indices, depth, branches = position(puzzle)
    prior, first_budget = None, None
    observations = []
    for visits in BUDGETS:
        result = engine.query(request, visits)
        if prior is None:
            policy = result.get('policy', [])
            if len(policy) != puzzle['boardSize'] ** 2 + 1 or any(policy[i] < 0 for i in indices):
                raise ValueError('Missing policy or SGF solution is illegal under analysis rules')
            prior = min(1.0, sum(policy[i] for i in indices))
        top = next((m['move'] for m in result.get('moveInfos', []) if m.get('order') == 0), None)
        observations.append({'budget': visits, 'rootVisits': result.get('rootInfo', {}).get('visits'),
                             'topMove': top})
        if top in correct and first_budget is None:
            first_budget = visits
    # 0..100; policy 50%, search effort 30%, solution structure 20%.
    policy_term = min(1, -math.log10(max(prior, 1e-6)) / 6)
    effort_term = 1 if first_budget is None else math.log(first_budget) / math.log(800)
    structure_term = (min(depth / 30, 1) + min(math.log2(branches + 1) / 6, 1)) / 2
    score = round(100 * (0.5 * policy_term + 0.3 * effort_term + 0.2 * structure_term), 2)
    ranks = [f'~{k}k' for k in range(15, 0, -1)] + [f'~{d}d' for d in range(1, 6)]
    return dict(puzzle, aiRank=ranks[min(19, int(score / 5))], aiScore=score,
                aiTaggedAt=datetime.now(timezone.utc).isoformat(),
                aiTagging={'version': VERSION, 'sourceHash': fingerprint(puzzle), 'model': model_name,
                           'correctPolicyPrior': prior, 'firstTopBudget': first_budget,
                           'solutionDepth': depth, 'branchCount': branches, 'observations': observations,
                           'rules': 'japanese', 'komi': 0, 'regionPadding': 2})


def schema_check(root, limit=None, output=None):
    """Exercise the output serializer with synthetic protocol responses, never inference."""
    if output is not None:
        output = output.resolve()
        if output == root.resolve() or root.resolve() in output.parents:
            raise ValueError('Schema preview output must be outside the live puzzles directory.')
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
    manifest['schemaCheckOnly'] = True
    checked = 0
    for difficulty in DIFFICULTIES:
        source = json.loads((root / f'{difficulty}.json').read_text(encoding='utf-8'))
        if not isinstance(source, list):
            raise ValueError(f'{difficulty}.json must contain a puzzle array')
        preview = []
        for puzzle in source:
            if limit is not None and checked >= limit:
                preview.append(puzzle)
                continue
            if (not isinstance(puzzle, dict) or not isinstance(puzzle.get('id'), str)
                    or puzzle.get('difficulty') != difficulty):
                raise ValueError(f'{difficulty}: invalid puzzle id or difficulty')
            request, correct, indices, _, _ = position(puzzle)

            class SchemaEngine:
                def query(self, query, visits):
                    policy = [0.0] * (query['boardXSize'] * query['boardYSize'] + 1)
                    for index in indices:
                        policy[index] = 1 / len(indices)
                    return {'policy': policy, 'rootInfo': {'visits': visits},
                            'moveInfos': [{'move': sorted(correct)[0], 'order': 0}]}

            result = tag(puzzle, SchemaEngine(), 'SCHEMA-CHECK-NO-MODEL')
            result['aiTagging']['dryRun'] = True
            # Round-trip using strict JSON encoding, including every diagnostic field.
            result = json.loads(json.dumps(result, allow_nan=False))
            if (not isinstance(result['aiRank'], str) or not 0 <= result['aiScore'] <= 100
                    or len(result['aiTagging']['observations']) != len(BUDGETS)
                    or not datetime.fromisoformat(result['aiTaggedAt'])):
                raise ValueError(f'Invalid tagged output schema for {puzzle["id"]}')
            if len(request['allowMoves']) != 2:
                raise ValueError('Expected local restrictions for both players')
            preview.append(result)
            checked += 1
        if output:
            atomic_json(output / f'{difficulty}.json', source)
            atomic_json(output / 'tagged' / f'{difficulty}.json', preview)
            manifest['difficulties'][difficulty].update(
                file=f'/puzzles/tagged/{difficulty}.json', fallbackFile=f'/puzzles/{difficulty}.json')
    if output:
        write_manifest(output, manifest)
    print(f'Schema check passed: {checked} puzzles. No engine, GPU, model, or network used. '
          'Preview scores are synthetic test values, not difficulty estimates. Live files unchanged.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--katago', default='katago')
    parser.add_argument('--config', type=Path, help='Required for inference only')
    parser.add_argument('--model', type=Path, help='Local .bin.gz; overrides KATAGO_MODEL and local defaults')
    parser.add_argument('--schema-check', '--dry-run', dest='schema_check', action='store_true',
                        help='Validate serialization with synthetic responses; no inference or live writes')
    parser.add_argument('--schema-output', type=Path,
                        help='Optional separate preview directory for --schema-check (synthetic tags only)')
    parser.add_argument('--puzzles-dir', type=Path, default=Path(__file__).resolve().parents[1] / 'public/puzzles')
    parser.add_argument('--limit', type=int, help='Maximum new tags across all difficulties (writes partial output)')
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--timeout', type=float, default=300)
    args = parser.parse_args()
    if args.limit is not None and args.limit < 0 or args.timeout <= 0:
        parser.error('limit must be nonnegative and timeout positive')
    if args.schema_output and not args.schema_check:
        parser.error('--schema-output requires --schema-check')
    if args.schema_check:
        schema_check(args.puzzles_dir, args.limit, args.schema_output)
        return
    try:
        args.model = resolve_model(args.model)
    except ValueError as exc:
        parser.error(str(exc))
    if args.config is None:
        parser.error('--config PATH is required for inference; use --schema-check for a GPU-free check')
    for path in (args.config, args.model):
        if not path.is_file():
            parser.error(f'File not found: {path}')
    root = args.puzzles_dir
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
    engine, attempted, tagged, skipped = None, 0, 0, 0
    try:
        for difficulty in DIFFICULTIES:
            source = json.loads((root / f'{difficulty}.json').read_text(encoding='utf-8'))
            output = root / 'tagged' / f'{difficulty}.json'
            previous = {p['id']: p for p in json.loads(output.read_text(encoding='utf-8'))} if args.resume and output.exists() else {}
            merged = []
            for puzzle in source:
                old = previous.get(puzzle['id'], {})
                metadata = old.get('aiTagging', {})
                if (old.get('aiRank') and metadata.get('version') == VERSION
                        and metadata.get('sourceHash') == fingerprint(puzzle)
                        and metadata.get('model') == args.model.name):
                    merged.append(old)
                else:
                    merged.append(puzzle)
            for index, puzzle in enumerate(merged):
                if puzzle.get('aiRank') or (args.limit is not None and attempted >= args.limit):
                    continue
                attempted += 1
                print(f'[{attempted}] {difficulty} {puzzle["id"]}', flush=True)
                try:
                    position(puzzle)  # Skip ambiguous SGFs before starting expensive engine.
                    if engine is None:
                        engine = Engine(args.katago, args.config, args.model, args.timeout)
                    merged[index] = tag(puzzle, engine, args.model.name)
                    tagged += 1
                    print(f'  {merged[index]["aiRank"]}, score {merged[index]["aiScore"]}', flush=True)
                except ValueError as exc:
                    skipped += 1
                    print(f'  SKIP: {exc}', flush=True)
                # Checkpoint every puzzle; resume survives interrupted long runs.
                atomic_json(output, merged)
            if any(p.get('aiRank') for p in merged):
                atomic_json(output, merged)
                manifest['difficulties'][difficulty].update(
                    file=f'/puzzles/tagged/{difficulty}.json', fallbackFile=f'/puzzles/{difficulty}.json')
                write_manifest(root, manifest)
    finally:
        if engine:
            engine.close()
    print(f'Done: {tagged} newly tagged, {skipped} skipped; source JSONs unchanged.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, KeyboardInterrupt) as exc:
        print(f'Stopped: {exc}. Check engine/config/model; rerun with --resume.', file=sys.stderr)
        sys.exit(1)
