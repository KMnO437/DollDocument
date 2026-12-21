"""Build an isolated development copy from a local or SSH-hosted catalog export."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

MANAGE = Path(__file__).resolve().parents[1] / 'backend' / 'manage.py'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', help='local export directory or user@host:/absolute/export')
    parser.add_argument('--dev', required=True, type=Path, help='dedicated development state directory')
    args = parser.parse_args()
    dev = args.dev.resolve()
    if dev.exists() and not (dev / '.development').is_file():
        parser.error('Refusing to replace an unmarked directory; use a new --dev path')
    dev.parent.mkdir(parents=True, exist_ok=True)
    remote = re.fullmatch(r'[\w][\w.@-]*:/[\w./-]+', args.source) and not Path(args.source).is_absolute()

    def fetch(name, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        if remote:
            subprocess.run(['scp', args.source.rstrip('/') + '/' + name, str(path)], check=True)
        else:
            shutil.copyfile(Path(args.source) / name, path)

    with tempfile.TemporaryDirectory(dir=dev.parent) as temp:
        folder = Path(temp)
        state = folder / 'state'
        env = dict(os.environ, WIKI_DEBUG='1', WIKI_STATE_DIR=str(state), WIKI_X_ACCEL='0')
        for name in ['manifest.json', 'catalog.json']:
            fetch(name, folder / name)
        info = json.loads((folder / 'manifest.json').read_bytes())
        raw = (folder / 'catalog.json').read_bytes()
        if info['format'] != 'DollDocument/catalog-v1' or hashlib.sha256(raw).hexdigest() != info['sha256']:
            raise ValueError('Invalid snapshot')
        for row in json.loads(raw)['image']:
            digest = row['sha256']
            if not re.fullmatch('[0-9a-f]{64}', digest):
                raise ValueError('Invalid digest')
            name = f'objects/{digest[:2]}/{digest[2:4]}/{digest}'
            cache = dev / name
            if cache.is_file() and hashlib.sha256(cache.read_bytes()).hexdigest() == digest:
                (folder / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(cache, folder / name)
            else:
                fetch(name, folder / name)
        for command in [('migrate', '--noinput'), ('wiki_data', 'import', str(folder))]:
            subprocess.run([sys.executable, str(MANAGE), *command], env=env, check=True)
        (state / '.development').touch()
        old = dev.with_name(dev.name + datetime.now(timezone.utc).strftime('.backup-%Y%m%dT%H%M%S%fZ'))
        if dev.exists():
            dev.rename(old)
            print('Previous development state:', old)
        try:
            state.rename(dev)
        except OSError:
            if old.exists():
                old.rename(dev)
            raise
    print('Ready:', dev)


if __name__ == '__main__':
    main()
