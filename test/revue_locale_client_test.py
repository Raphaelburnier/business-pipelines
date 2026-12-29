"""Exercer le client sur des objets Git et une API Ollama simulés, jamais sur le GPU."""
import base64
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/revue-locale"))
import client
from core import canonical_input, parse_review, safe_path

JOB = {'version': 1, 'depot': 'example/project', 'pr': 3, 'base_sha': 'a'*40, 'head_sha': 'b'*40,
       'model': client.MODEL, 'model_digest': client.DIGEST, 'model_origin': 'base', 'prompt_version': client.PROMPT}
GOOD = {'verdict': 'APPROVE', 'risk_level': 'low', 'summary': 'Aucun défaut démontré.', 'findings': []}


class Api:
    def __init__(self, mode='100644', path='module.py', tip='a'*40):
        self.calls = []
        self.tip = tip
        self.path, self.mode = path, mode
        self.contents = {'a'*40: 'return_value = 1\n', 'b'*40: 'return_value = 2\n'}
        self.blobs = {}
        for text in self.contents.values():
            raw = text.encode()
            sha = hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
            self.blobs[sha] = raw

    def __call__(self, endpoint):
        self.calls.append(endpoint)
        if '/pulls/' in endpoint:
            return {'state': 'open', 'base': {'sha': 'f'*40, 'ref': 'release/v1', 'repo': {'full_name': JOB['depot']}}, 'head': {'sha': JOB['head_sha']}}
        if '/commits/' in endpoint:
            assert endpoint.endswith('/commits/release%2Fv1'), endpoint
            return {'sha': self.tip}
        if '/compare/' in endpoint:
            return {'merge_base_commit': {'sha': 'a'*40}, 'files': [{'filename': self.path, 'status': 'modified'}]}
        if '/git/trees/' in endpoint:
            raw = self.contents[endpoint.rsplit('/',1)[1]].encode()
            sha = hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
            return {'tree': [{'path': self.path, 'type': 'blob', 'mode': self.mode, 'size': len(raw), 'sha': sha}]}
        sha = endpoint.rsplit('/',1)[1]
        return {'encoding': 'base64', 'size': len(self.blobs[sha]), 'content': base64.b64encode(self.blobs[sha]).decode()}


class Tokenizer:
    count = 80
    def apply_chat_template(self, messages, **kwargs):
        return list(range(self.count))


class ClientTest(unittest.TestCase):
    def payload(self):
        return canonical_input([{'path': 'module.py', 'before': 'return_value = 1\n', 'after': 'return_value = 2\n'}], 'Contrat métier.')

    def transport(self, endpoint, body=None, **kwargs):
        if endpoint == '/api/tags':
            return {'models': [{'name': client.MODEL, 'digest': client.DIGEST, 'details': {'quantization_level': 'Q4_K_M'}}]}
        return {'done': True, 'done_reason': 'stop', 'prompt_eval_count': 80, 'message': {'content': json.dumps(GOOD)}}

    def test_reconstructs_immutable_versions_without_checkout(self):
        api = Api()
        self.assertEqual(client.collect(JOB, api)['files'][0]['after'], 'return_value = 2\n')
        self.assertTrue(all(x.startswith('repos/example/project/') for x in api.calls))

    def test_base_is_the_current_tip_of_the_target_branch(self):
        client.verify_pr(JOB, Api())  # base.sha figé et différent : la PR reste relisible.
        with self.assertRaisesRegex(client.Unavailable, 'périmées'):
            client.verify_pr(JOB, Api(tip='c'*40))

    def test_secret_is_refused_before_blob_access(self):
        for name in ['.ENV.production', 'credentials.json', '.npmrc']:
            api = Api(path=name)
            with self.assertRaises(ValueError): client.collect(JOB, api)
            self.assertFalse(any('/git/' in x for x in api.calls))

    def test_symlink_is_refused_before_content(self):
        api = Api(mode='120000')
        with self.assertRaises(client.Unavailable): client.collect(JOB, api)
        self.assertFalse(any('/git/blobs/' in x for x in api.calls))

    def test_changed_sha_is_refused(self):
        job = {**JOB, 'head_sha': 'c'*40}
        with self.assertRaises(client.Unavailable): client.collect(job, Api())

    def test_budget_rejected_before_generation(self):
        tok = Tokenizer(); tok.count = 1600
        with self.assertRaises(client.Unavailable): client.infer(self.payload(), tok, lambda *a, **k: self.fail('generation appelée'))

    def test_schema_patch_and_template_errors_are_not_approval(self):
        for change in [ {'done_reason': 'length'}, {'prompt_eval_count': 10},
                        {'message': {'content': '{"verdict":"APPROVE","verdict":"APPROVE"}'}},
                        {'message': {'content': json.dumps({**GOOD,'findings': [{'file':'other.py'}]})}}]:
            def bad(*args, **kwargs): return {**self.transport('/api/chat'), **change}
            with self.assertRaises((ValueError, KeyError)): client.infer(self.payload(), Tokenizer(), bad)

    def test_patch_must_apply_to_after_and_original_is_unchanged(self):
        payload = self.payload(); saved = copy.deepcopy(payload)
        finding = {'file':'module.py','line':1,'category':'logic','explanation':'La valeur attendue est un.',
                   'suggested_patch':'--- a/module.py\n+++ b/module.py\n@@ -1 +1 @@\n-return_value = 2\n+return_value = 1\n'}
        review = {**GOOD,'verdict':'REQUEST_CHANGES','risk_level':'medium','findings':[finding]}
        def answer(*a, **k): return {**self.transport('/api/chat'), 'message':{'content':json.dumps(review)}}
        self.assertEqual(client.infer(payload,Tokenizer(),answer)['verdict'],'REQUEST_CHANGES')
        self.assertEqual(payload,saved)
        finding['suggested_patch'] = finding['suggested_patch'].replace('-return_value = 2','-return_value = 999')
        with self.assertRaises(ValueError): client.infer(payload,Tokenizer(),answer)

    def test_end_to_end_report_has_identity_and_complete_coverage(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in ['tokenizer.json','tokenizer_config.json']: (Path(folder)/name).write_text('{}')
            with patch.object(client, 'tokenizer_ready', return_value=True):
                result = client.run(JOB,folder,api=Api(),transport=self.transport,tokenizer=Tokenizer())
        self.assertEqual(result['head_sha'], JOB['head_sha'])
        self.assertEqual(result['coverage'], {'complete':True,'visible_ranges':{'module.py':[[1,1]]},'omitted_files':[]})
        self.assertEqual(len(result['input_sha256']),64)

    def test_unknown_model_and_remote_overrides_are_refused(self):
        for change in [{'model':'other'}, {'url':'https://external.invalid'}, {'version':True}]:
            with self.assertRaises(ValueError): client.identity({**JOB,**change})

    def test_http_transport_schema_and_limit_without_contacting_real_ollama(self):
        import http.server
        import threading
        received = []
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                received.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
                raw = json.dumps({'done': True, 'done_reason':'stop', 'prompt_eval_count':80,
                                  'message':{'content':json.dumps(GOOD)}}).encode()
                self.send_response(200);self.end_headers();self.wfile.write(raw)
            def log_message(self, *args):
                return
        server = http.server.HTTPServer(('127.0.0.1',0), Handler)
        thread = threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            with patch.object(client,'URL',f'http://127.0.0.1:{server.server_port}'):
                self.assertEqual(client.infer(self.payload(),Tokenizer())['verdict'],'APPROVE')
            self.assertEqual(received[0]['options']['num_ctx'],2048)
            self.assertFalse(received[0]['stream'])
            self.assertEqual(received[0]['format']['type'],'object')
            self.assertIn('module.py',received[0]['messages'][1]['content'])
        finally:
            server.shutdown();server.server_close();thread.join()

    def test_modified_tokenizer_is_not_ready(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in client.TOKENIZER_HASHES: (Path(folder)/name).write_text('{}')
            self.assertFalse(client.tokenizer_ready(folder))

    def test_decoder_avoids_large_repetitions_but_validation_keeps_length_limits(self):
        original = copy.deepcopy(client.REVIEW_SCHEMA)
        def oversized(endpoint, body=None, **kwargs):
            self.assertNotIn('maxLength', json.dumps(body['format']))
            self.assertEqual(body['format']['additionalProperties'], False)
            self.assertIn('maxLength', body['messages'][0]['content'])
            return {**self.transport(endpoint), 'message': {
                'content': json.dumps({**GOOD, 'summary': 'x' * 1201})}}
        with self.assertRaises(ValueError):
            client.infer(self.payload(), Tokenizer(), oversized)
        self.assertEqual(client.REVIEW_SCHEMA, original)

    def test_non_lf_sources_cannot_shift_git_line_numbers(self):
        for separator in ['\r\n', '\r', '\v', '\f', '\x85', '\u2028', '\u2029']:
            with self.subTest(separator=repr(separator)), self.assertRaises(ValueError):
                canonical_input([{'path': 'module.py', 'before': 'value = 1\n',
                                  'after': 'value = 2' + separator + 'other = 3\n'}], 'Contrat métier.')


if __name__ == '__main__': unittest.main()
