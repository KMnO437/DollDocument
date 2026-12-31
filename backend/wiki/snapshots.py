"""Trusted, offline catalog snapshots. Only allowlisted tables cross environments."""
import hashlib
import json
import re
import sqlite3
from importlib import import_module

from django.apps import apps
from django.conf import settings
from django.core.management.base import CommandError
from django.core.serializers.json import DjangoJSONEncoder
from django.db import connection, transaction
from django.utils.timezone import now

from . import models as m
from .storage import object_key, put_object, validate_image

TABLES = (m.DictEntry, m.Image, m.Brand, m.BrandAccount, m.Project, m.Doll, m.DollImage,
          m.Part, m.ProjectPart, m.DollPart, m.EntitySpec, m.SpecTerm, m.PartMeasurement,
          m.SpecMeasurement, m.Tag, m.EntityTag, m.LegacyIdentifier)
VERSION = 'DollDocument/catalog-v1'


def checksum(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def copy_images(rows, source, destination):
    for row in rows:
        digest = row['sha256']
        if not re.fullmatch('[0-9a-f]{64}', digest) or row['key'] != object_key(digest):
            raise CommandError('Invalid image key')
        data = (source / 'objects' / row['key']).read_bytes()
        if len(data) != row['size'] or validate_image(data) != row['content_type']:
            raise CommandError('Image metadata mismatch')
        put_object(destination / 'objects', data, digest)


def catalog():
    result = {}
    for model in TABLES:
        qs = model.objects.order_by('id')
        if model is m.Image:
            qs = qs.filter(is_catalog=True)
        result[model._meta.model_name] = list(qs.values())
    return result


def manifest(folder, kind, payload, counts):
    info = {'format': kind, 'created': now().isoformat(), 'sha256': checksum(payload), 'counts': counts}
    if kind == VERSION:
        info['schema'] = '0010_doll_extra_tristate'
    (folder / 'manifest.json').write_text(json.dumps(info, indent=2), encoding='utf8')


def export_catalog(folder):
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    with transaction.atomic():
        rows = catalog()
    payload = folder / 'catalog.json'
    payload.write_text(json.dumps(rows, cls=DjangoJSONEncoder, ensure_ascii=False), encoding='utf8')
    copy_images(rows['image'], settings.STATE_DIR, folder)
    manifest(folder, VERSION, payload, {k: len(v) for k, v in rows.items()})


def verify(folder, kind, filename):
    info = json.loads((folder / 'manifest.json').read_bytes())
    if info['format'] != kind or info['sha256'] != checksum(folder / filename):
        raise CommandError('Unexpected snapshot version or checksum')
    return info


@transaction.atomic
def import_catalog(folder):
    info = verify(folder, VERSION, 'catalog.json')
    rows = json.loads((folder / 'catalog.json').read_bytes())
    if set(rows) != {model._meta.model_name for model in TABLES} or info['counts'] != {k: len(v) for k, v in rows.items()}:
        raise CommandError('Incomplete catalog')
    from django.contrib.auth import get_user_model
    initial = import_module('wiki.migrations.0002_dictionary').ENTRIES
    presets = import_module('wiki.migrations.0003_hairstyle_presets')
    schema = info.get('schema')
    if schema == '0010_doll_extra_tristate':
        # Same columns as 0009, with nullable is_extra.
        schema = '0009_doll_variants'
    if 'schema' in info and schema not in ('0003_hairstyle_presets', '0005_brand_description', '0007_direct_brand', '0009_doll_variants'):
        raise CommandError('Unsupported catalog schema')
    if schema != '0009_doll_variants':
        for doll in rows['doll']:
            doll.setdefault('secret_tier', '')
            doll.setdefault('is_blind_box', None)
            doll.setdefault('probability', '')
    if schema not in ('0007_direct_brand', '0009_doll_variants'):
        for kind in ('doll', 'part'):
            for row in rows[kind]:
                row.setdefault('brand_id', None)
    if schema in (None, '0003_hairstyle_presets'):
        for brand in rows['brand']:
            brand.setdefault('description', '')
    hair_id = next(pk for pk, kind, code, *_ in initial if (kind, code) == ('tag_category', 'hair'))
    baseline_tags = [(kind, hair_id, name, name.casefold())
                     for kind in ('part', 'doll') for name in presets.HAIRSTYLES]
    current_tags = m.Tag.objects.order_by('pk').values_list('target_type', 'category_id', 'name', 'normalized_name')
    if (get_user_model().objects.exists() or any(t.objects.exists() for t in TABLES[1:] if t is not m.Tag)
            or list(current_tags) != baseline_tags
            or list(m.DictEntry.objects.order_by('pk').values_list('pk', 'dict_type', 'dict_code', 'name',
                    'sort_order', 'is_enabled')) != initial or m.DictEntry.objects.exclude(extra={}).exists()):
        raise CommandError('Import requires a freshly migrated database')
    if any(row['is_catalog'] is not True for row in rows['image']):
        raise CommandError('Non-catalog image')
    copy_images(rows['image'], folder, settings.STATE_DIR)
    m.Tag.objects.all().delete()
    m.DictEntry.objects.all().delete()
    for model in TABLES:
        fields = {f.attname for f in model._meta.concrete_fields}
        entries = rows[model._meta.model_name]
        if any(set(row) != fields or type(row['id']) is not int or row['id'] <= 0 for row in entries):
            raise CommandError(f'Invalid fields: {model.__name__}')
        model.objects.bulk_create([model(**row) for row in entries])
    # Pre-0003 exports only carried the tags used in catalog relations. Keep their IDs.
    if 'schema' not in info:
        presets.add_presets(apps, connection.alias)
    connection.check_constraints()
    for model in TABLES:
        for obj in model.objects.iterator():
            obj.full_clean(validate_unique=False, validate_constraints=False)
            if isinstance(obj, m.LegacyIdentifier):
                target = {'brand': m.Brand, 'project': m.Project, 'part': m.Part}.get(obj.resource)
                if not target or not target.objects.filter(pk=obj.target_id).exists():
                    raise CommandError('Missing legacy target')


def backup(folder):
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    payload = folder / 'wiki.sqlite3'
    connection.ensure_connection()
    with sqlite3.connect(payload) as db:
        connection.connection.backup(db)
    db.close()
    check_backup(payload, settings.STATE_DIR, folder)
    manifest(folder, 'DollDocument/backup-v1', payload, {})


def check_backup(payload, source, destination):
    db = sqlite3.connect(payload.resolve().as_uri() + '?mode=ro', uri=True)
    try:
        db.row_factory = sqlite3.Row
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok' or db.execute('PRAGMA foreign_key_check').fetchone():
            raise CommandError('Invalid database')
        copy_images(db.execute('SELECT * FROM wiki_image'), source, destination)
    finally:
        db.close()


def restore(folder, destination):
    import shutil
    verify(folder, 'DollDocument/backup-v1', 'wiki.sqlite3')
    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    check_backup(folder / 'wiki.sqlite3', folder, destination)
    shutil.copyfile(folder / 'wiki.sqlite3', destination / 'wiki.sqlite3')
