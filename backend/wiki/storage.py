import hashlib
import os
import tempfile
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.core.exceptions import ValidationError
from PIL import Image as PillowImage, UnidentifiedImageError

from .models import Image

MAX_BYTES = 10 * 1024 * 1024
TYPES = {'JPEG': 'image/jpeg', 'PNG': 'image/png', 'WEBP': 'image/webp'}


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


def put_object(root, data, digest):
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValidationError('Image checksum mismatch.')
    target = root / object_key(digest)
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
            tmp.write(data)
        try:
            if os.name == 'posix':
                os.chmod(tmp.name, 0o640)
            os.replace(tmp.name, target)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    if target.read_bytes() != data:
        raise ValidationError('Stored image failed verification.')


def save_image(data, *, is_catalog=False):
    content_type = validate_image(data)
    digest = hashlib.sha256(data).hexdigest()
    # Deduplicate bytes, not permissions. Never unlink shared files on SQL rollback.
    put_object(settings.STATE_DIR / 'objects', data, digest)
    image, _ = Image.objects.get_or_create(key=object_key(digest), is_catalog=is_catalog,
        defaults={'size': len(data), 'sha256': digest, 'content_type': content_type})
    return image
