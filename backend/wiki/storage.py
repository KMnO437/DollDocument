import hashlib
import os
import re
import tempfile
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files import locks
from PIL import Image as PillowImage, ImageOps, UnidentifiedImageError

from .models import Image

MAX_BYTES = 10 * 1024 * 1024
TYPES = {'JPEG': 'image/jpeg', 'PNG': 'image/png', 'WEBP': 'image/webp'}
# Bump this when changing rendering: it namespaces both files and immutable URLs.
VARIANT_VERSION = 'webp1'
WEBP_QUALITY = {128: 80, 384: 82, 960: 85, 1920: 88}
VARIANT_SIZES = tuple(WEBP_QUALITY)
UPLOAD_SIZES = (128, 384, 960)


def object_key(digest):
    return f'{digest[:2]}/{digest[2:4]}/{digest}'


def validate_image(data, expected_type=None):
    if not data or len(data) > MAX_BYTES:
        raise ValidationError('Image must be between 1 byte and 10 MiB.')
    try:
        with PillowImage.open(BytesIO(data)) as photo:
            content_type = TYPES.get(photo.format)
            if photo.width * photo.height > 25_000_000 or not content_type:
                raise ValidationError('Use JPEG, PNG or WebP up to 25 megapixels.')
            photo.verify()
        with PillowImage.open(BytesIO(data)) as photo:
            photo.load()
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, PillowImage.DecompressionBombError) as exc:
        raise ValidationError('Invalid image.') from exc
    if expected_type and expected_type != content_type:
        raise ValidationError('Image content type does not match source metadata.')
    return content_type


def atomic_write(target, data):
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = tempfile.NamedTemporaryFile(dir=target.parent, delete=False)
    try:
        with tmp:
            tmp.write(data)
        if os.name == 'posix':
            os.chmod(tmp.name, 0o640)
        os.replace(tmp.name, target)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def put_object(root, data, digest):
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValidationError('Image checksum mismatch.')
    target = root / object_key(digest)
    if not target.exists():
        atomic_write(target, data)
    if target.read_bytes() != data:
        raise ValidationError('Stored image failed verification.')


def variant_key(digest, size):
    return f'variants/{VARIANT_VERSION}/{object_key(digest)}/{size}.webp'


def render_webp(photo, size):
    longest = max(photo.size)
    if longest > size:
        dimensions = tuple(max(1, round(edge * size / longest)) for edge in photo.size)
        photo = photo.resize(dimensions, PillowImage.Resampling.LANCZOS, reducing_gap=3)
    stream = BytesIO()
    photo.save(stream, 'WEBP', quality=WEBP_QUALITY[size])
    return stream.getvalue()


def generate_variants(digest, sizes):
    if not re.fullmatch('[0-9a-f]{64}', digest):
        raise ValidationError('Invalid image digest.')
    root = settings.STATE_DIR / 'objects'
    targets = {size: root / variant_key(digest, size) for size in sizes}
    if all(target.is_file() for target in targets.values()):
        return 0

    # One lock per content hash across workers. Keep the inode so waiters always
    # share the same lock, and never lock the original (also served by Nginx).
    folder = next(iter(targets.values())).parent
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / '.lock').open('ab') as lock:
        if not locks.lock(lock, locks.LOCK_EX):
            raise OSError('Could not lock image variants.')
        missing = {size: target for size, target in targets.items() if not target.is_file()}
        if not missing:
            return 0
        data = (root / object_key(digest)).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValidationError('Image checksum mismatch.')
        with PillowImage.open(BytesIO(data)) as source:
            ImageOps.exif_transpose(source, in_place=True)
            mode = 'RGBA' if source.has_transparency_data else 'RGB'
            photo = source if source.mode == mode else source.convert(mode)
            photo.info.clear()
            for size, target in missing.items():
                atomic_write(target, render_webp(photo, size))
        return len(missing)


def save_image(data, *, is_catalog=False):
    content_type = validate_image(data)
    digest = hashlib.sha256(data).hexdigest()
    # Deduplicate bytes, not permissions. Never unlink shared files on SQL rollback.
    put_object(settings.STATE_DIR / 'objects', data, digest)
    generate_variants(digest, UPLOAD_SIZES)
    image, _ = Image.objects.get_or_create(key=object_key(digest), is_catalog=is_catalog,
        defaults={'size': len(data), 'sha256': digest, 'content_type': content_type})
    return image
