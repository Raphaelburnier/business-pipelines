"""Client sans checkout ni exécution du code relu. CLI : --status ou JSON sur stdin."""
import argparse
import base64
import fcntl
import hashlib
import importlib.util
import importlib.metadata
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.parse import quote
import urllib.request

try:
    from .core import canonical_input, messages_for, parse_review, validate_context, REVIEW_SCHEMA, unique_keys, reject_constant, safe_path
except ImportError:
    from core import canonical_input, messages_for, parse_review, validate_context, REVIEW_SCHEMA, unique_keys, reject_constant, safe_path

MODEL = 'qwen2.5-coder:7b'
DIGEST = 'dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364'
PROMPT = 'ci-review-v1'
URL = 'http://127.0.0.1:11434'
REVISION = 'c03e6d358207e414f1eca0bb1891e29f1db0e242'
TOKENIZER_HASHES = {
    'tokenizer.json': 'c0382117ea329cdf097041132f6d735924b697924d6f6fc3945713e96ce87539',
    'tokenizer_config.json': '959e7f1d9a1b7641a6d6ce05ca97b75c7894fcb66cbe5a040406458fb1128ee4',
    'config.json': 'c0242402ad6a13b331ea320feea8c7e3776ffb7a4eff0757b9cd667e116d9a28',
}
VERSIONS = {'pydantic': '2.14.4', 'transformers': '5.23.0', 'tokenizers': '0.23.3', 'jinja2': '3.1.6'}


class Unavailable(ValueError):
    """Motif public fixe : ne contient jamais le prompt, un token ou une sortie brute."""


def strict_json(raw):
    return json.loads(raw, object_pairs_hook=unique_keys, parse_constant=reject_constant)


def http(endpoint, body=None, timeout=5):
    request = urllib.request.Request(URL + endpoint, data=None if body is None else json.dumps(body).encode(),
                                     headers={'Content-Type': 'application/json'})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(request, timeout=timeout) as response:
        raw = response.read(300_001)
    if len(raw) > 300_000:
        raise Unavailable('Réponse Ollama trop volumineuse.')
    return strict_json(raw)


def tokenizer_ready(tokenizer_dir):
    try:
        return all(importlib.metadata.version(k) == v for k, v in VERSIONS.items()) and all(
            hashlib.sha256((Path(tokenizer_dir) / f).read_bytes()).hexdigest() == h for f, h in TOKENIZER_HASHES.items())
    except (OSError, importlib.metadata.PackageNotFoundError):
        return False


def status(tokenizer_dir, transport=http):
    ready = tokenizer_ready(tokenizer_dir)
    found = next((m for m in transport('/api/tags').get('models', []) if m.get('name') == MODEL), None)
    available = bool(ready and found and found.get('digest') == DIGEST and
                     found.get('details', {}).get('quantization_level') == 'Q4_K_M')
    return {'version': 1, 'model': MODEL, 'model_digest': DIGEST, 'model_origin': 'base',
            'prompt_version': PROMPT, 'available': available,
            'reason': None if available else 'Client/tokenizer absent ou modèle attendu absent/différent.'}


def identity(job):
    import re
    keys = {'version', 'depot', 'pr', 'base_sha', 'head_sha', 'model', 'model_digest', 'model_origin', 'prompt_version'}
    if not isinstance(job, dict) or set(job) != keys or type(job['version']) is not int or job['version'] != 1:
        raise Unavailable('Contrat de travail invalide.')
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*', job['depot']):
        raise Unavailable('Dépôt invalide.')
    if type(job['pr']) is not int or job['pr'] < 1 or any(not re.fullmatch(r'[0-9a-f]{40}', job[k]) for k in ('base_sha', 'head_sha')):
        raise Unavailable('PR ou révisions invalides.')
    if any(job[k] != v for k, v in {'model': MODEL, 'model_digest': DIGEST, 'model_origin': 'base', 'prompt_version': PROMPT}.items()):
        raise Unavailable('Modèle ou prompt non autorisé.')
    return job


def github(endpoint):
    # Le délai parent du pont borne aussi le processus entier. Aucun message gh brut n'est rendu.
    r = subprocess.run(['gh', 'api', endpoint], capture_output=True, timeout=15, check=False)
    if r.returncode or len(r.stdout) > 3_000_000:
        raise Unavailable('Source GitHub indisponible ou trop volumineuse.')
    return strict_json(r.stdout)


def verify_pr(job, api=github):
    pr = api(f"repos/{job['depot']}/pulls/{job['pr']}")
    base = pr.get('base', {})
    if (pr.get('state') != 'open' or pr.get('head', {}).get('sha') != job['head_sha'] or
            base.get('repo', {}).get('full_name', '').lower() != job['depot'].lower() or not base.get('ref')):
        raise Unavailable('PR fermée ou révisions périmées.')
    # base.sha d'une PR reste figé quand la branche cible avance. Le cockpit fixe la tête
    # courante de cette branche : c'est elle qu'il faut relire.
    tip = api(f"repos/{job['depot']}/commits/{quote(base['ref'], safe='')}")
    if tip.get('sha') != job['base_sha']:
        raise Unavailable('PR fermée ou révisions périmées.')


def collect(job, api=github):
    verify_pr(job, api)
    repo = f"repos/{job['depot']}"
    comparison = api(f"{repo}/compare/{job['base_sha']}...{job['head_sha']}")
    changed = comparison.get('files', [])
    if not 1 <= len(changed) <= 12:
        raise Unavailable('Revue complète limitée à 12 fichiers.')
    for f in changed:
        safe_path(f['filename'])  # Avant toute lecture du contenu, y compris les versions avant.
        if f.get('status') not in ('modified', 'added'):
            raise Unavailable('Renommage ou suppression non pris en charge.')
    merge_base = comparison['merge_base_commit']['sha']
    trees = {}

    def read_at(ref, filename):
        tree_ref = ref
        parts = filename.split('/')
        for index, part in enumerate(parts):
            if tree_ref not in trees:
                tree = api(f'{repo}/git/trees/{tree_ref}')
                if tree.get('truncated'):
                    raise Unavailable('Arbre Git incomplet.')
                trees[tree_ref] = tree['tree']
            entry = next((x for x in trees[tree_ref] if x['path'] == part), None)
            if not entry:
                raise Unavailable('Fichier Git introuvable.')
            if index < len(parts) - 1:
                if entry.get('type') != 'tree':
                    raise Unavailable('Chemin Git non régulier.')
                tree_ref = entry['sha']
            elif entry.get('mode') not in ('100644', '100755') or entry.get('type') != 'blob' or entry.get('size', 250001) > 250000:
                raise Unavailable('Lien, sous-module ou fichier trop volumineux.')
        blob = api(f"{repo}/git/blobs/{entry['sha']}")
        if blob.get('encoding') != 'base64' or blob.get('size', 250001) > 250000:
            raise Unavailable('Contenu Git non pris en charge.')
        raw = base64.b64decode(blob['content'].replace('\n', ''), validate=True)
        expected = hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\0' + raw).hexdigest()
        if expected != entry['sha'] or len(raw) != blob['size']:
            raise Unavailable('Contenu Git incohérent.')
        return raw.decode('utf-8')

    files = [{'path': f['filename'], 'before': '' if f['status'] == 'added' else read_at(merge_base, f['filename']),
              'after': read_at(job['head_sha'], f['filename'])} for f in changed]
    return canonical_input(files, 'Rechercher uniquement les défauts démontrables introduits par cette PR, avec interactions entre fichiers.')


def decoder_schema(value):
    """Éviter les répétitions géantes de llama.cpp ; Pydantic garde les bornes.

    Les maxLength (jusqu'à 20 000 pour un patch) dépassent le plafond de
    compilation de grammaire d'Ollama. Seul le guidage du décodeur les omet :
    le prompt conserve le schéma complet et parse_review impose ses limites.
    """
    if isinstance(value, dict):
        return {k: decoder_schema(v) for k, v in value.items() if k != 'maxLength'}
    if isinstance(value, list):
        return [decoder_schema(v) for v in value]
    return value


def infer(payload, tokenizer, transport=http):
    messages = messages_for(payload)
    expected = len(tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, return_dict=False))
    if expected + 512 > 2048:
        raise Unavailable('Contexte trop long : revue complète indisponible.')
    result = transport('/api/chat', {'model': MODEL, 'messages': messages, 'format': decoder_schema(REVIEW_SCHEMA),
        'stream': False, 'keep_alive': 0, 'options': {'temperature': 0, 'seed': 3407, 'num_ctx': 2048, 'num_predict': 512}}, timeout=180)
    used = result.get('prompt_eval_count')
    if (result.get('done') is not True or result.get('done_reason') != 'stop' or type(used) is not int or abs(used - expected) > 8):
        raise Unavailable('Sortie tronquée ou template différent.')
    return validate_context(parse_review(result['message']['content']), payload).model_dump()


def run(job, tokenizer_dir, api=github, transport=http, tokenizer=None):
    job = identity(job)
    if not status(tokenizer_dir, transport)['available']:
        raise Unavailable('Modèle attendu ou client indisponible.')
    payload = collect(job, api)
    if tokenizer is None:
        from transformers import AutoTokenizer
        tokenizer = AutoTokenizer.from_pretrained(str(tokenizer_dir), local_files_only=True, trust_remote_code=False)
    review = infer(payload, tokenizer, transport)
    # Ne pas publier comme actuelle une revue dont la PR a changé pendant le calcul.
    verify_pr(job, api)
    if not status(tokenizer_dir, transport)['available']:
        raise Unavailable('Modèle modifié pendant la revue.')
    coverage = {'complete': True, 'visible_ranges': {f['path']: [[1, len(f['after'].splitlines())]] for f in payload['files']}, 'omitted_files': []}
    return {**job, 'input_sha256': hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest(),
            'coverage': coverage, 'review': review}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tokenizer', required=True)
    parser.add_argument('--status', action='store_true')
    args = parser.parse_args()
    try:
        if args.status:
            result = status(args.tokenizer)
        else:
            lock_dir = Path(os.environ.get('XDG_STATE_HOME', str(Path.home() / '.local/state'))) / 'ci-review'
            lock_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
            with (lock_dir / 'review.lock').open('a') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                raw = sys.stdin.buffer.read(16001)
                if len(raw) > 16000:
                    raise Unavailable('Travail trop volumineux.')
                result = run(strict_json(raw), args.tokenizer)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as error:
        # Aucune réponse brute, chemin privé ou erreur réseau susceptible de porter un token.
        message = str(error) if isinstance(error, Unavailable) else 'Revue indisponible : validation, accès ou client en échec.'
        print(json.dumps({'erreur': message}, ensure_ascii=False))
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
