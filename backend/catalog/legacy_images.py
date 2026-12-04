"""Immutable original-photo source for the initial seed and migration 0002 only."""
import os
from io import BytesIO
from pathlib import Path, PurePosixPath
import subprocess

from PIL import Image

SOURCE_COMMIT = '0a4e3bcaecbb497c9a7c39963f5f702acc023119'
SOURCE_PATH = 'frontend/public/catalog'
ROOT = Path(__file__).resolve().parents[2]
MIME = {'JPEG': 'image/jpeg', 'PNG': 'image/png', 'WEBP': 'image/webp'}


def image_fields(data):
    if not data or len(data) > 5 * 1024 * 1024:
        raise ValueError('image is empty or exceeds 5 MiB')
    try:
        with Image.open(BytesIO(data), formats=tuple(MIME)) as image:
            if image.width * image.height > 12_000_000 or getattr(image, 'is_animated', False):
                raise ValueError('image dimensions or animation not supported')
            image.load()
            return {'data': data, 'content_type': MIME[image.format]}
    except (OSError, Image.DecompressionBombError, SyntaxError) as exc:
        raise ValueError('invalid image content') from exc


def seed_image(name):
    path = PurePosixPath(name)
    if path.is_absolute() or '..' in path.parts or not name or any(
        not (c.isascii() and (c.isalnum() or c in '/-_.')) for c in name
    ):
        raise ValueError(f'invalid original image name: {name!r}')
    try:
        if directory := os.getenv('DOLL_SEED_IMAGES_DIR'):
            data = (Path(directory) / name).read_bytes()
        else:
            data = subprocess.run(['git', 'show', f'{SOURCE_COMMIT}:{SOURCE_PATH}/{name}'],
                                  cwd=ROOT, capture_output=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError) as exc:
        raise ValueError(f'missing original {name}; fetch Git history at {SOURCE_COMMIT} or set DOLL_SEED_IMAGES_DIR') from exc
    return image_fields(data)
