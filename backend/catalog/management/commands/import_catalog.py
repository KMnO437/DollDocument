import json
import unicodedata
from collections import defaultdict
from pathlib import Path
from uuid import UUID

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from catalog.models import LegacyMapping, Part

SEED = Path(__file__).resolve().parents[2] / 'seed/catalog.json'


def title(part):
    return (part.kind, *(unicodedata.normalize('NFKC', text).strip().casefold()
                         for text in (part.series, part.name)))


class Command(BaseCommand):
    help = 'Import the frozen repository catalog; never overwrite existing part data.'

    @transaction.atomic
    def handle(self, *args, **options):
        rows = json.loads(SEED.read_text(encoding='utf-8'))
        if not rows:
            raise CommandError('Seed is empty.')
        parts = dict(Part.objects.in_bulk())
        mappings = dict(LegacyMapping.objects.values_list('key', 'part_id'))
        keys_by_part = defaultdict(set)
        for key, part_id in mappings.items():
            keys_by_part[part_id].add(key)
        titles = defaultdict(list)
        for part in parts.values():
            titles[title(part)].append(part.id)
        ids, keys, errors, pending = set(), set(), [], []
        public = settings.BASE_DIR.parent / 'frontend/public/catalog'
        for row in rows:
            key = row.get('legacy_key')
            try:
                part_id = UUID(row['id'])
                aliases = row['aliases']
                if not isinstance(aliases, list):
                    raise ValueError('aliases must be a list')
                row_keys = [key, *aliases]
                if part_id in ids or any(not isinstance(k, str) or not k.strip() or len(k) > 250 for k in row_keys):
                    raise ValueError('missing/invalid mapping or duplicate UUID')
                if len(set(row_keys)) != len(row_keys) or keys.intersection(row_keys):
                    raise ValueError(f'duplicate legacy key: {row_keys}')
                ids.add(part_id)
                keys.update(row_keys)
                fields = {name: row[name] for name in ('kind', 'series', 'name', 'details', 'asset')}
                candidate = Part(id=part_id, **fields)
                candidate.full_clean(validate_unique=False)
                if candidate.asset and not (public / candidate.asset).is_file():
                    raise ValueError(f'missing repository image: {candidate.asset}')
                if any(k in mappings and mappings[k] != part_id for k in row_keys):
                    raise ValueError(f'legacy key already points elsewhere: {row_keys}')
                same_title = [other for other in titles[title(candidate)] if other != part_id]
                if same_title:
                    self.stderr.write(f'{key}: same title as {same_title}; UUIDs kept distinct, review manually.')
                    if part_id not in parts and any(other in parts for other in same_title):
                        raise ValueError('new part has same title as existing part; review mapping')
                titles[title(candidate)].append(part_id)
                if part_id in parts:
                    existing = parts[part_id]
                    if keys_by_part[part_id] != set(row_keys):
                        raise ValueError('existing UUID has missing/different migration keys')
                    if any(getattr(existing, field) != value for field, value in fields.items()):
                        raise ValueError('stored catalog differs from seed; kept unchanged')
                else:
                    pending.append((candidate, row_keys))
            except (KeyError, TypeError, ValueError, ValidationError) as exc:
                errors.append(f'{key}: {exc}')
        if errors:
            for error in errors:
                self.stderr.write(error)
            raise CommandError(f'{len(errors)} issue(s); no rows imported.')
        Part.objects.bulk_create([part for part, _ in pending])
        LegacyMapping.objects.bulk_create([LegacyMapping(key=k, part=part) for part, items in pending for k in items])
        self.stdout.write(self.style.SUCCESS(f'{len(pending)} created, {len(rows) - len(pending)} unchanged.'))
