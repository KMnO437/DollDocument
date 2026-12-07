import hashlib
from io import BytesIO
from uuid import uuid4

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from PIL import Image as PillowImage, UnidentifiedImageError

from .models import Image

MAX_BYTES = 10 * 1024 * 1024
TYPES = {'JPEG': 'image/jpeg', 'PNG': 'image/png', 'WEBP': 'image/webp'}


class ObjectStore:
    def __init__(self):
        self.bucket = settings.S3_BUCKET
        if self.bucket:
            import boto3
            self.client = boto3.client('s3', endpoint_url=settings.S3_ENDPOINT, region_name=settings.S3_REGION)
        else:
            self.local = FileSystemStorage(location=settings.STATE_DIR / 'objects')

    def put(self, key, data, content_type):
        if self.bucket:
            self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)
        else:
            if self.local.save(key, ContentFile(data)) != key:
                raise RuntimeError('Object key collision.')

    def read(self, key):
        if self.bucket:
            body = self.client.get_object(Bucket=self.bucket, Key=key)['Body']
            try:
                return body.read()
            finally:
                body.close()
        with self.local.open(key, 'rb') as stream:
            return stream.read()

    def delete(self, key):
        if self.bucket:
            self.client.delete_object(Bucket=self.bucket, Key=key)
        else:
            self.local.delete(key)


def save_image(data, *, store, written, expected_type=None, verify_readback=False, is_catalog=False):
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
    digest = hashlib.sha256(data).hexdigest()
    key = f'images/{uuid4().hex}'
    written.append(key)
    store.put(key, data, content_type)
    if verify_readback:
        copy = store.read(key)
        if len(copy) != len(data) or hashlib.sha256(copy).hexdigest() != digest:
            raise ValidationError('Stored image failed size/SHA-256 verification.')
    return Image.objects.create(key=key, size=len(data), sha256=digest, content_type=content_type,
                                is_catalog=is_catalog)


def cleanup(store, keys):
    failures = []
    for key in keys:
        try:
            store.delete(key)
        except Exception:
            failures.append(key)
    return failures
