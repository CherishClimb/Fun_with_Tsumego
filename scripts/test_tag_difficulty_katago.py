"""Run: python -m unittest discover -s scripts -p 'test_*.py'. No GPU required."""
import copy
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import tag_difficulty_katago as tagger


def puzzle(ident='sample'):
    return {'id': ident, 'difficulty': 'easy', 'boardSize': 19, 'playerToMove': 'W',
            'blackStones': [[16, 0]], 'whiteStones': [[17, 1]],
            'moves': [{'color': 'W', 'x': 17, 'y': 0, 'outcome': 'right', 'children': []},
                      {'color': 'W', 'x': 18, 'y': 1, 'outcome': 'right', 'children': []},
                      {'color': 'W', 'x': 15, 'y': 1, 'outcome': 'wrong', 'children': []}]}


class FakeEngine:
    def __init__(self, *args):
        pass

    def query(self, request, visits):
        policy = [0.0] * 362
        policy[17] = 0.02
        policy[37] = 0.03
        return {'policy': policy, 'rootInfo': {'visits': visits},
                'moveInfos': [{'move': 'T18' if visits >= 200 else 'Q18', 'order': 0}]}

    def close(self):
        pass


class TaggingTests(unittest.TestCase):
    def test_local_model_selection_and_errors(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            model = root / 'supplied.bin.gz'
            model.touch()
            double_suffix = root / 'model.bin.gz.gz'
            double_suffix.touch()
            self.assertEqual(tagger.resolve_model(double_suffix), double_suffix)
            with patch.dict(os.environ, {'KATAGO_MODEL': str(model)}):
                self.assertEqual(tagger.resolve_model(), model)
                with self.assertRaisesRegex(ValueError, 'Supply a KataGo .bin.gz file'):
                    tagger.resolve_model(root / 'missing.bin.gz')
            bad = root / 'model.txt'
            bad.touch()
            with self.assertRaisesRegex(ValueError, 'not a .bin.gz'):
                tagger.resolve_model(bad)
            working_dir = Path.cwd()
            try:
                os.chdir(root)
                (root / 'models').mkdir()
                local = root / 'models' / 'a.bin.gz'
                local.touch()
                is_file = Path.is_file
                with patch.dict(os.environ, {'KATAGO_MODEL': ''}), patch.object(
                        Path, 'is_file', lambda p: False if str(p).startswith('/content/model.bin.gz') else is_file(p)):
                    self.assertEqual(tagger.resolve_model(), Path('models/a.bin.gz'))
                    local.unlink()
                    (root / 'models' / 'b.bin.gz.gz').touch()
                    self.assertEqual(tagger.resolve_model(), Path('models/b.bin.gz.gz'))
            finally:
                os.chdir(working_dir)

    def test_schema_check_never_launches_engine_or_changes_live_data(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'puzzles'
            preview = Path(directory) / 'preview'
            manifest = {'difficulties': {d: {'file': f'/puzzles/{d}.json', 'count': 1}
                                         for d in tagger.DIFFICULTIES}}
            for difficulty in tagger.DIFFICULTIES:
                tagger.atomic_json(root / f'{difficulty}.json', [dict(puzzle(), difficulty=difficulty)])
            tagger.atomic_json(root / 'manifest.json', manifest)
            before = {p.name: p.read_bytes() for p in root.iterdir()}
            argv = ['tagger', '--dry-run', '--puzzles-dir', str(root), '--schema-output', str(preview)]
            with patch.object(sys, 'argv', argv), patch.object(tagger, 'Engine') as engine:
                tagger.main()
                engine.assert_not_called()
            self.assertEqual(before, {p.name: p.read_bytes() for p in root.iterdir()})
            tagged = json.loads((preview / 'tagged/easy.json').read_text())[0]
            self.assertTrue(tagged['aiTagging']['dryRun'])
            self.assertTrue(json.loads((preview / 'manifest.json').read_text())['schemaCheckOnly'])
            with self.assertRaisesRegex(ValueError, 'outside the live puzzles'):
                tagger.schema_check(root, output=root / 'tagged')

    def test_pack_index_and_descriptor_stay_synced_in_dry_run(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / 'puzzles'
            preview = Path(directory) / 'preview'
            manifest = {'schemaVersion': 2, 'defaultPackId': 'custom', 'totalPuzzles': 3,
                        'packs': [{'id': 'gogameguru', 'title': 'GoGameGuru', 'license': 'CC BY-NC-SA 4.0',
                                   'count': 3, 'path': '/puzzles/gogameguru.pack.json'},
                                  {'id': 'custom', 'title': 'Custom', 'license': 'CC BY 4.0',
                                   'count': 1, 'path': '/puzzles/custom.json'}],
                        'difficulties': {d: {'file': f'/puzzles/{d}.json', 'count': 1}
                                         for d in tagger.DIFFICULTIES}}
            for d in tagger.DIFFICULTIES:
                tagger.atomic_json(root / f'{d}.json', [dict(puzzle(), difficulty=d)])
            tagger.atomic_json(root / 'manifest.json', manifest)
            before = (root / 'manifest.json').read_bytes()
            with patch.object(tagger, 'Engine') as engine:
                tagger.schema_check(root, output=preview)
                engine.assert_not_called()
            self.assertEqual((root / 'manifest.json').read_bytes(), before)
            index = json.loads((preview / 'manifest.json').read_text())
            descriptor = json.loads((preview / 'gogameguru.pack.json').read_text())
            self.assertEqual(index['packs'][1], manifest['packs'][1])
            self.assertEqual(index['defaultPackId'], 'custom')
            self.assertEqual(descriptor['difficulties']['easy']['file'], '/puzzles/tagged/easy.json')
            self.assertTrue(descriptor['schemaCheckOnly'])

    def test_coordinates_policy_and_both_player_restrictions(self):
        request, correct, indices, depth, branches = tagger.position(puzzle())
        self.assertEqual(tagger.coord(8, 0, 19), 'J19')
        self.assertEqual(correct, {'S19', 'T18'})
        self.assertEqual(indices, [17, 37])
        self.assertEqual(request['initialPlayer'], 'W')
        self.assertEqual(request['initialStones'], [['B', 'R19'], ['W', 'S18']])
        for rule in request['allowMoves']:
            self.assertIn('P19', rule['moves'])
            self.assertNotIn('O19', rule['moves'])
            self.assertIn('pass', rule['moves'])
        self.assertEqual((depth, branches), (1, 2))
        tagged = tagger.tag(puzzle(), FakeEngine(), 'model.bin.gz')
        self.assertAlmostEqual(tagged['aiTagging']['correctPolicyPrior'], 0.05)
        self.assertEqual(tagged['aiTagging']['firstTopBudget'], 200)
        self.assertEqual(len(tagged['aiTagging']['observations']), 4)
        self.assertTrue(0 <= tagged['aiScore'] <= 100)
        self.assertNotIn('aiRank', puzzle())

    def test_bad_solution_and_unresolved_search(self):
        bad = puzzle()
        for node in bad['moves']:
            node['outcome'] = 'wrong'
        with self.assertRaisesRegex(ValueError, 'No explicitly correct'):
            tagger.position(bad)
        bad = puzzle()
        bad['moves'][0]['x'] = 0
        with self.assertRaisesRegex(ValueError, 'outside local region'):
            tagger.position(bad)
        class NeverAgrees(FakeEngine):
            def query(self, request, visits):
                result = super().query(request, visits)
                result['moveInfos'] = []
                return result
        result = tagger.tag(puzzle(), NeverAgrees(), 'model')
        self.assertIsNone(result['aiTagging']['firstTopBudget'])

    def test_partial_output_resume_and_changed_source(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ('config', 'model.bin.gz'):
                (root / name).touch()
            manifest = {'attribution': {'source': 'GoGameGuru'}, 'difficulties': {}}
            for difficulty in tagger.DIFFICULTIES:
                source = [dict(puzzle(f'{difficulty}-{i}'), difficulty=difficulty) for i in range(2)]
                tagger.atomic_json(root / f'{difficulty}.json', source)
                manifest['difficulties'][difficulty] = {'count': 2, 'file': f'/puzzles/{difficulty}.json'}
            tagger.atomic_json(root / 'manifest.json', manifest)
            argv = ['tagger', '--config', str(root / 'config'), '--model', str(root / 'model.bin.gz'),
                    '--puzzles-dir', str(root), '--limit', '1']
            with patch.object(sys, 'argv', argv), patch.object(tagger, 'Engine', FakeEngine):
                tagger.main()
            output = json.loads((root / 'tagged/easy.json').read_text())
            self.assertEqual(len(output), 2)
            self.assertIn('aiRank', output[0])
            self.assertNotIn('aiRank', output[1])
            original_tag_time = output[0]['aiTaggedAt']
            with patch.object(sys, 'argv', argv + ['--resume']), patch.object(tagger, 'Engine', FakeEngine):
                tagger.main()
            output = json.loads((root / 'tagged/easy.json').read_text())
            self.assertEqual(output[0]['aiTaggedAt'], original_tag_time)
            self.assertIn('aiRank', output[1])
            self.assertEqual(json.loads((root / 'manifest.json').read_text())['difficulties']['easy']['fallbackFile'], '/puzzles/easy.json')
            changed = copy.deepcopy(puzzle())
            changed['comment'] = 'Updated SGF'
            self.assertNotEqual(tagger.fingerprint(changed), tagger.fingerprint(puzzle()))

    def test_real_json_pipe_warning_and_engine_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            script = Path(directory) / 'fake.py'
            script.write_text('''import json,sys
for line in sys.stdin:
    q=json.loads(line)
    print(json.dumps({'id':q['id'],'warning':'test warning'}),flush=True)
    print(json.dumps({'id':q['id'],'isDuringSearch':False,'moveInfos':[]}),flush=True)
''')
            real_popen = subprocess.Popen
            def launch(*args, **kwargs):
                return real_popen([sys.executable, '-u', str(script)], **kwargs)
            with patch.object(tagger.subprocess, 'Popen', side_effect=launch):
                engine = tagger.Engine('unused', 'unused', 'unused', 2)
            try:
                self.assertEqual(engine.query({'moves': []}, 1)['id'], '1')
                engine.process.kill()
                engine.process.wait()
                with self.assertRaises((RuntimeError, OSError)):
                    engine.query({'moves': []}, 1)
            finally:
                engine.close()


if __name__ == '__main__':
    unittest.main()
