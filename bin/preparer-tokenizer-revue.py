#!/usr/bin/env python3
"""Télécharger uniquement les trois fichiers publics du tokenizer épinglé, sans poids."""
import argparse
import hashlib
from pathlib import Path
import sys
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src/revue-locale'))
from client import REVISION, TOKENIZER_HASHES


def preparer(sortie):
    sortie.mkdir(parents=True, exist_ok=True)
    for name, digest in TOKENIZER_HASHES.items():
        target = sortie / name
        if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == digest:
            continue
        url = f'https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct/resolve/{REVISION}/{name}'
        with urllib.request.urlopen(url, timeout=30) as response:
            raw = response.read(20_000_001)
        if len(raw) > 20_000_000 or hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError('Tokenizer refusé : taille ou empreinte incorrecte.')
        temporary = sortie / (name + '.part')
        temporary.write_bytes(raw)
        temporary.replace(target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sortie', required=True, type=Path)
    preparer(parser.parse_args().sortie)
