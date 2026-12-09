import json
import sqlite3
from collections import Counter
from contextlib import closing
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
from uuid import UUID

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from wiki import models as m
from wiki.storage import ObjectStore, cleanup, save_image


PART_TYPES = {'body': 'body', 'special': 'body', 'skin': 'body', 'rooted': 'head', 'sculpted': 'head', 'face': 'head'}
METRIC_MAP = {
    'height': 'height_without_head', 'heightWithHead': 'height_with_head',
    'head': 'head_circumference', 'neck': 'neck_circumference',
    'neckWidth': 'neck_width', 'shoulder': 'shoulder_width', 'hand': 'hand_length', 'wrist': 'wrist',
    'arm': 'arm_without_hand', 'armWithHand': 'arm_with_hand',
    'armCircumference': 'arm_circumference', 'chest': 'chest', 'waist': 'waist', 'hip': 'hip',
    'thighCircumference': 'thigh_circumference', 'calfCircumference': 'calf_circumference',
    'leg': 'leg_length', 'thighLength': 'thigh_length', 'calfLength': 'calf_length',
    'foot': 'foot_length', 'footWidth': 'foot_width',
}
SLOTS = {'body': 0, 'head': 1, 'face': 2, 'eye': 3, 'accessory': 4}
SOURCE_TABLES = (
    'auth_user', 'auth_group', 'auth_permission', 'django_content_type', 'auth_group_permissions',
    'auth_user_groups', 'auth_user_user_permissions', 'catalog_brand', 'catalog_project', 'catalog_doll',
    'catalog_v2_part', 'catalog_dollpart', 'catalog_v2_legacymapping', 'catalog_v2_plan',
    'catalog_planitem', 'catalog_planlegacymapping', 'catalog_v2_partimage',
)


def timestamp(value):
    if value is None:
        return None
    result = parse_datetime(value)
    if result is None:
        raise ValueError('Invalid v2 timestamp.')
    return timezone.make_aware(result) if timezone.is_naive(result) else result


def ensure_empty():
    entities = (get_user_model(), Group, m.Profile, *m.FAVORITABLE.values(), m.Image, m.LegacyRecord,
                m.LegacyIdentifier, m.WarehouseItem, m.EntitySpec, m.EntityTag)
    if any(model.objects.exists() for model in entities):
        raise CommandError('Restore requires a newly migrated target with no users, groups, media or business data.')


class Restore:
    def __init__(self, source, written):
        self.source = source
        self.written = written
        self.store = None
        self.summary = Counter()
        self.issues = Counter()

    def rows(self, table):
        assert table in SOURCE_TABLES
        return (dict(row) for row in self.source.execute(f'SELECT * FROM {table} ORDER BY id'))

    def archive(self, table, row, issues=()):
        m.LegacyRecord.objects.create(table=table, old_id=row['id'], payload=row, issues=list(issues))
        self.issues.update(issues)

    def identifier(self, resource, source, key, target_id):
        m.LegacyIdentifier.objects.create(resource=resource, source=source, key=str(key), target_id=target_id)
        self.summary[f'{resource}_identifiers'] += 1

    def copy_users(self):
        User = get_user_model()
        for row in self.rows('auth_user'):
            row['date_joined'] = timestamp(row['date_joined'])
            row['last_login'] = timestamp(row['last_login'])
            user = User.objects.create(**row)  # Retain Django password hashes; never copy sessions/tokens.
            m.Profile.objects.create(user=user, nickname=user.get_full_name()[:100])
            self.summary['users'] += 1
        for row in self.rows('auth_group'):
            Group.objects.create(**row)
            self.summary['groups'] += 1
        for row in self.rows('auth_user_groups'):
            User.groups.through.objects.create(**row)
        permission_ids = {}
        target_permissions = {(p.content_type.app_label, p.content_type.model, p.codename): p.pk
                              for p in Permission.objects.select_related('content_type')
                              if p.content_type.app_label in {'auth', 'admin', 'contenttypes', 'sessions'}}
        content_types = {x['id']: (x['app_label'], x['model']) for x in self.rows('django_content_type')}
        for row in self.rows('auth_permission'):
            permission_ids[row['id']] = target_permissions.get((*content_types[row['content_type_id']], row['codename']))
        for table, through in [('auth_group_permissions', Group.permissions.through),
                               ('auth_user_user_permissions', User.user_permissions.through)]:
            for row in self.rows(table):
                new_id = permission_ids[row['permission_id']]
                if new_id:
                    row['permission_id'] = new_id
                    through.objects.create(**row)
                    self.summary['permission_assignments'] += 1
                else:
                    self.issues['unmapped_permission_assignment'] += 1

    def copy_catalog(self):
        for table, model, fields in [('catalog_brand', m.Brand, ('name',)),
                                     ('catalog_project', m.Project, ('name', 'brand_id')),
                                     ('catalog_doll', m.Doll, ('name', 'project_id'))]:
            kind = model._meta.model_name
            for row in self.rows(table):
                model.objects.create(pk=row['id'], **{field: row[field] for field in fields})
                self.identifier(kind, 'v2_int', row['id'], row['id'])
                if row.get('bootstrap_key'):
                    self.identifier(kind, 'v2_bootstrap', row['bootstrap_key'], row['id'])
                self.archive(table, row)
                self.summary[table] += 1

        part_types = {x.dict_code: x for x in m.DictEntry.objects.filter(dict_type=m.DictType.PART)}
        for row in self.rows('catalog_v2_part'):
            pk, kind = row['id'], row['kind']
            issues = []
            if kind not in PART_TYPES:
                issues.append('unmapped_part_type')
            name, series = row['name'].strip(), row['series'].strip()
            part = m.Part.objects.create(pk=pk, name=name or series or f'旧部件 #{pk}',
                                         part_type=part_types[PART_TYPES.get(kind, 'other')])
            if row['source_project_id'] and row['review'] == 'linked':
                m.ProjectPart.objects.create(part=part, project_id=row['source_project_id'])
                self.summary['project_links'] += 1
            if row['review'] == 'review' or (row['source_project_id'] and row['review'] != 'linked'):
                issues.append('affiliation_needs_review')
            details = row['details'] = json.loads(row['details'])
            if not isinstance(details, dict) or not isinstance(details.get('metrics', {}), dict):
                raise ValueError('Malformed v2 part details.')
            spec = {'target_type': 'part', 'target_id': pk}
            if kind == 'special':
                spec['special_body'] = m.SpecStatus.YES
            if kind == 'rooted':
                spec['rooted_hair'] = m.SpecStatus.YES
            if kind == 'face' and details.get('type') in ('印妆', '开眼'):
                spec['makeup' if details['type'] == '印妆' else 'open_eyes'] = m.SpecStatus.YES
            if len(spec) > 2:
                m.EntitySpec.objects.create(**spec)
            readings = dict(details.get('metrics', {}))
            if kind in ('rooted', 'sculpted') and details.get('head') is not None:
                if details.get('headReference'):
                    issues.append('reference_only_measurement:head')
                else:
                    readings['head'] = details['head']
            for old_name, value in readings.items():
                self.measurement(part, old_name, value, issues)
            self.identifier('part', 'v2_int', pk, pk)
            self.archive('catalog_v2_part', row, issues)
            self.summary['parts'] += 1

        for row in self.rows('catalog_dollpart'):
            _, created = m.DollPart.objects.get_or_create(doll_id=row['doll_id'], part_id=row['part_id'])
            self.archive('catalog_dollpart', row, [] if created else ['duplicate_doll_part_relation'])
            self.summary['doll_links'] += int(created)
        for row in self.rows('catalog_v2_legacymapping'):
            if not m.Part.objects.filter(pk=row['part_id']).exists():
                raise ValueError('Orphan part legacy identifier.')
            self.identifier('part', row['source'], row['key'], row['part_id'])

    def measurement(self, part, old_name, value, issues):
        if isinstance(value, str) and '/' in value:
            issues.append('ambiguous_multivalue_cm:' + old_name)
            return
        metric = METRIC_MAP.get(old_name)
        if not metric:
            issues.append('unmapped_measurement:' + old_name)
            return
        try:
            exact_tenth = Decimal(str(value)) * 100
            if not exact_tenth.is_finite() or not 0 <= exact_tenth <= 2_147_483_647:
                raise ValueError
            rounded = int(exact_tenth.quantize(Decimal('1'), rounding=ROUND_HALF_UP))
        except (InvalidOperation, TypeError, ValueError):
            issues.append('invalid_measurement:' + old_name)
            return
        exact_mm = (Decimal(str(value)) * 10).normalize()
        note = f'旧数据：{value} cm（{exact_mm:f} mm）' if exact_tenth != rounded else ''
        m.PartMeasurement.objects.create(part=part, metric_code=metric, value_tenth_mm=rounded, note=note)
        self.summary['measurements'] += 1

    def copy_plans(self):
        for row in self.rows('catalog_v2_plan'):
            m.Plan.objects.create(pk=row['id'], owner_id=row['owner_id'], name=row['name'], is_public=False)
            m.Plan.objects.filter(pk=row['id']).update(updated_at=timestamp(row['updated_at']))
            self.identifier('plan', 'v2_int', row['id'], row['id'])
            self.summary['plans'] += 1
        items = list(self.rows('catalog_planitem'))
        items.sort(key=lambda r: (r['plan_id'], SLOTS.get(r['slot'], 99), r['position'], r['id']))
        for row in items:
            sort_order = self.summary['plan_items']
            m.PlanPart.objects.create(pk=row['id'], plan_id=row['plan_id'], part_id=row['part_id'], sort_order=sort_order)
            self.archive('catalog_planitem', row, [] if row['slot'] in SLOTS else ['unknown_plan_slot'])
            self.summary['plan_items'] += 1
        reserve = 0
        for row in self.rows('catalog_planlegacymapping'):
            reserve = max(reserve, row['target_id'])
            if row['plan_id'] is not None and row['plan_id'] != row['target_id']:
                raise ValueError('Plan legacy identifier does not match target.')
            self.identifier('plan', 'phase1_uuid', UUID(row['old_uuid']), row['target_id'])
            if row['plan_id'] is None:
                if m.Plan.objects.filter(pk=row['target_id']).exists():
                    raise ValueError('Deleted plan identifier collides with a live plan.')
                self.identifier('plan', 'v2_int', row['target_id'], row['target_id'])
                self.summary['deleted_plan_mappings'] += 1
        # Reserve deleted IDs and any numbers already consumed in the original AUTOINCREMENT tables.
        for source_table, dest_table in [('auth_user', get_user_model()._meta.db_table), ('auth_group', Group._meta.db_table),
                ('catalog_brand', m.Brand._meta.db_table), ('catalog_project', m.Project._meta.db_table),
                ('catalog_doll', m.Doll._meta.db_table), ('catalog_v2_part', m.Part._meta.db_table),
                ('catalog_v2_plan', m.Plan._meta.db_table), ('catalog_planitem', m.PlanPart._meta.db_table)]:
            record = self.source.execute('SELECT seq FROM sqlite_sequence WHERE name=?', (source_table,)).fetchone()
            number = max(record[0] if record else 0, reserve if source_table == 'catalog_v2_plan' else 0)
            if number:
                with connection.cursor() as cursor:
                    cursor.execute('UPDATE sqlite_sequence SET seq=max(seq, %s) WHERE name=%s', [number, dest_table])
                    if cursor.rowcount == 0:
                        cursor.execute('INSERT INTO sqlite_sequence(name, seq) VALUES (%s, %s)', [dest_table, number])

    def copy_images(self):
        for row in self.rows('catalog_v2_partimage'):
            if self.store is None:
                self.store = ObjectStore()
            image = save_image(row['data'], store=self.store, written=self.written, expected_type=row['content_type'],
                               verify_readback=True, is_catalog=True)
            if m.Part.objects.filter(pk=row['part_id'], image__isnull=True).update(image=image) != 1:
                raise ValueError('Image cannot be attached to a unique legacy part.')
            self.archive('catalog_v2_partimage', {k: v for k, v in row.items() if k != 'data'} |
                         {'size': image.size, 'sha256': image.sha256})
            self.summary['images_verified'] += 1


class Command(BaseCommand):
    help = 'Restore a trusted read-only phase-2 SQLite backup into a newly migrated target.'

    def add_arguments(self, parser):
        parser.add_argument('source', type=Path)

    def handle(self, *args, source, **options):
        source = source.resolve()
        destination = Path(connection.settings_dict['NAME'])
        if not source.is_file() or (destination.exists() and source.samefile(destination)):
            raise CommandError('Source must be an existing SQLite backup distinct from the destination.')
        restore = None
        written = []
        try:
            with closing(sqlite3.connect(source.as_uri() + '?mode=ro', uri=True)) as db:
                db.row_factory = sqlite3.Row
                db.execute('PRAGMA query_only=ON')
                db.execute('BEGIN')
                db.execute('PRAGMA trusted_schema=OFF')
                if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok' or db.execute('PRAGMA foreign_key_check').fetchone():
                    raise CommandError('Source SQLite integrity/foreign-key check failed.')
                tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
                absent = set(SOURCE_TABLES) - tables
                if absent:
                    raise CommandError(f'Source is not a phase-2 SQLite database (missing {", ".join(sorted(absent))}).')
                with transaction.atomic():
                    ensure_empty()
                    restore = Restore(db, written)
                    restore.copy_users()
                    restore.copy_catalog()
                    restore.copy_plans()
                    restore.copy_images()
                    connection.check_constraints()
                    report = {'imported': dict(restore.summary), 'review': dict(restore.issues)}
                    m.LegacyRecord.objects.create(table='restore_manifest', old_id=1, payload=report)
        except BaseException as exc:
            failures = cleanup(restore.store, written) if written else []
            if failures:
                self.stderr.write('Rollback could not delete these newly written object keys: ' + ', '.join(failures))
            if isinstance(exc, (sqlite3.Error, ValueError, ValidationError)):
                raise CommandError(f'Invalid source or object data: {exc}') from exc
            raise
        self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2, sort_keys=True))
