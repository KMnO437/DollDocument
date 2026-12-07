import hashlib
import json
from collections import defaultdict
from pathlib import Path

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from wiki import models as m
from wiki.review_logic import prepare_review
from wiki.storage import cleanup
from .restore_v2 import Restore, ensure_empty


class ExportRestore(Restore):
    def rows(self, table):
        return (dict(item) for item in self.source[table])


class Command(BaseCommand):
    help = 'Populate review drafts from the bundled catalog-only evidence. No accounts are included.'

    def handle(self, *args, **options):
        if Path(settings.STATE_DIR).name != 'review':
            raise CommandError('Set WIKI_STATE_DIR to a new, isolated directory named review.')
        location = settings.BASE_DIR / 'evidence'
        written = []
        restore = None
        try:
            payload = json.loads((location / 'catalog-export.json').read_text(encoding='utf-8'))
            tables = defaultdict(list)
            sources = {x['id']: x for x in payload['images']}
            for record in payload['records']:
                table = record['table']
                row = dict(record['payload'])
                if table == 'catalog_v2_part':
                    row['details'] = json.dumps(row['details'], ensure_ascii=False)
                elif table == 'catalog_v2_partimage':
                    image = sources[row['id']]
                    path = (location / image['file']).resolve()
                    if not path.is_relative_to(location / 'images'):
                        raise ValueError('Invalid evidence image path.')
                    data = path.read_bytes()
                    if len(data) != image['size'] or hashlib.sha256(data).hexdigest() != image['sha256']:
                        raise ValueError(f'Image {row["id"]} does not match the bundle manifest.')
                    row['data'] = data
                tables[table].append(row)
            for idx, row in enumerate(payload['identifiers'], 1):
                if row['resource'] == 'part' and row['source'] != 'v2_int':
                    tables['catalog_v2_legacymapping'].append({'id': idx, 'part_id': row['target_id'],
                                                               'source': row['source'], 'key': row['key']})
            with transaction.atomic():
                ensure_empty()
                restore = ExportRestore(tables, written)
                restore.copy_catalog()
                restore.copy_images()
                groups, rows = prepare_review()
                connection.check_constraints()
                m.LegacyRecord.objects.create(table='restore_manifest', old_id=1, payload={
                    'source': 'public catalog-only development bundle', 'imported': dict(restore.summary),
                    'review': dict(restore.issues)})
        except BaseException as exc:
            failures = cleanup(restore.store, written) if written else []
            if failures:
                self.stderr.write('Could not clean up: ' + ', '.join(failures))
            if isinstance(exc, (OSError, ValueError, KeyError, ValidationError)):
                raise CommandError(str(exc)) from exc
            raise
        self.stdout.write(f'Created {groups} review groups for {rows} source rows; nothing published. Create a local superuser next.')
