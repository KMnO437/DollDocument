import json
import unicodedata
from pathlib import Path
from uuid import UUID

from django.apps import apps
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import DEFAULT_DB_ALIAS, transaction

from catalog.legacy_images import seed_image
from catalog.migrations._phase2_evidence import classify, project_for
from catalog.models import LegacyMapping, Part, PartIdentifierSource, PartImage

SEED = Path(__file__).resolve().parents[2] / 'seed/catalog.json'


def title(part):
    return (part.kind, *(unicodedata.normalize('NFKC', text).strip().casefold()
                         for text in (part.series, part.name)))


class Command(BaseCommand):
    help = 'Import the frozen repository catalog; identify rows by provenance, never overwrite edits.'

    @transaction.atomic
    def handle(self, *args, **options):
        rows = json.loads(SEED.read_text(encoding='utf-8'))
        if not rows:
            raise CommandError('Seed is empty.')
        ids, keys, errors, pending = set(), set(), [], []
        mappings = {(source, key): pk for source, key, pk in LegacyMapping.objects.values_list('source', 'key', 'part_id')}
        titles = {title(part) for part in Part.objects.only('kind', 'series', 'name')}
        for row in rows:
            key = row.get('legacy_key')
            try:
                old_uuid = str(UUID(row['id']))
                aliases = row['aliases']
                if not isinstance(aliases, list):
                    raise ValueError('aliases must be a list')
                row_keys = [key, *aliases]
                if old_uuid in ids or any(not isinstance(k, str) or not k.strip() or len(k) > 250 for k in row_keys):
                    raise ValueError('missing/invalid mapping or duplicate UUID')
                if len(set(row_keys)) != len(row_keys) or keys.intersection(row_keys):
                    raise ValueError(f'duplicate legacy key: {row_keys}')
                ids.add(old_uuid)
                keys.update(row_keys)
                existing = mappings.get((PartIdentifierSource.UUID, old_uuid))
                alias_owners = [mappings.get((PartIdentifierSource.OLD_SITE, k)) for k in row_keys]
                if existing is not None:
                    if any(pk != existing for pk in alias_owners):
                        raise ValueError('existing UUID has missing or conflicting aliases')
                    continue  # Preserve the Admin-edited fields, image, and relationships.
                if any(pk is not None for pk in alias_owners):
                    raise ValueError('alias already exists without the expected UUID mapping; review manually')
                fields = {name: row[name] for name in ('kind', 'series', 'name', 'details')}
                candidate = Part(**fields)
                candidate.full_clean()
                if title(candidate) in titles:
                    raise ValueError('same title as an existing row without matching provenance; review manually')
                image = seed_image(row['asset']) if row['asset'] else None
                pending.append((candidate, old_uuid, row_keys, fields, image))
            except (KeyError, TypeError, ValueError, ValidationError) as exc:
                errors.append(f'{key}: {exc}')
        if errors:
            for error in errors:
                self.stderr.write(error)
            raise CommandError(f'{len(errors)} issue(s); no rows imported.')
        projects = {}
        for part, old_uuid, row_keys, fields, image in pending:
            part.review, part.review_note, project = classify(old_uuid, fields, ids)
            part.source_project_id = project_for(apps, DEFAULT_DB_ALIAS, project, projects)
            part.save()
            LegacyMapping.objects.bulk_create([
                LegacyMapping(source=PartIdentifierSource.UUID, key=old_uuid, part=part),
                *(LegacyMapping(source=PartIdentifierSource.OLD_SITE, key=k, part=part) for k in row_keys),
            ])
            if image:
                PartImage.objects.create(part=part, **image)
        self.stdout.write(self.style.SUCCESS(f'{len(pending)} created, {len(rows) - len(pending)} unchanged.'))
