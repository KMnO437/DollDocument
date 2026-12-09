import hashlib
import json
import sqlite3
import uuid
from contextlib import closing
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core.management import call_command, CommandError
from django.test import TestCase

from . import models as m
from .tests import png


class RestoreTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = self.root / 'backup.sqlite3'
        override = self.settings(STATE_DIR=self.root, S3_BUCKET=None)
        override.enable()
        self.addCleanup(override.disable)
        self.live_uuid, self.dead_uuid = uuid.uuid4(), uuid.uuid4()
        with closing(sqlite3.connect(self.source)) as db, db:
            db.executescript('''
                CREATE TABLE auth_user(id INTEGER PRIMARY KEY AUTOINCREMENT, username, password, first_name,
                  last_name, email, is_staff, is_superuser, is_active, date_joined, last_login);
                CREATE TABLE auth_group(id INTEGER PRIMARY KEY, name);
                CREATE TABLE auth_permission(id INTEGER PRIMARY KEY, name, content_type_id, codename);
                CREATE TABLE django_content_type(id INTEGER PRIMARY KEY, app_label, model);
                CREATE TABLE auth_user_user_permissions(id INTEGER PRIMARY KEY, user_id, permission_id);
                CREATE TABLE auth_group_permissions(id INTEGER PRIMARY KEY, group_id, permission_id);
                CREATE TABLE auth_user_groups(id INTEGER PRIMARY KEY, user_id, group_id);
                CREATE TABLE catalog_brand(id INTEGER PRIMARY KEY, name, bootstrap_key);
                CREATE TABLE catalog_project(id INTEGER PRIMARY KEY, name, bootstrap_key, brand_id);
                CREATE TABLE catalog_doll(id INTEGER PRIMARY KEY, name, project_id);
                CREATE TABLE catalog_v2_part(id INTEGER PRIMARY KEY, kind, series, name, source_project_id,
                  review, review_note, details);
                CREATE TABLE catalog_dollpart(id INTEGER PRIMARY KEY, doll_id, part_id, slot, position);
                CREATE TABLE catalog_v2_legacymapping(id INTEGER PRIMARY KEY, source, key, part_id);
                CREATE TABLE catalog_v2_plan(id INTEGER PRIMARY KEY, owner_id, name, updated_at);
                CREATE TABLE catalog_planitem(id INTEGER PRIMARY KEY, plan_id, part_id, slot, position);
                CREATE TABLE catalog_planlegacymapping(id INTEGER PRIMARY KEY, old_uuid, plan_id, target_id);
                CREATE TABLE catalog_v2_partimage(id INTEGER PRIMARY KEY, part_id, content_type, data BLOB);
                INSERT INTO auth_group VALUES (2, 'Moderators');
                INSERT INTO django_content_type VALUES (3, 'auth', 'user'), (4, 'catalog', 'part');
                INSERT INTO auth_permission VALUES (20, 'Can view user', 3, 'view_user'), (21, 'Can edit old part', 4, 'change_part');
                INSERT INTO auth_user_groups VALUES (1, 9, 2);
                INSERT INTO auth_group_permissions VALUES (1, 2, 20), (2, 2, 21);
                INSERT INTO catalog_brand VALUES (1, 'B', 'b-seed');
                INSERT INTO catalog_project VALUES (4, 'P', 'p-seed', 1);
                INSERT INTO catalog_doll VALUES (6, 'D', 4);
                INSERT INTO catalog_dollpart VALUES (1, 6, 10, 'body', 0), (2, 6, 10, 'head', 0);
                INSERT INTO catalog_v2_legacymapping VALUES (1, 'old_site', 'old-part', 10);
                INSERT INTO catalog_v2_plan VALUES (10, 9, 'P', '2026-01-01 00:00:00');
                INSERT INTO catalog_planitem VALUES (2, 10, 10, 'head', 0), (3, 10, 10, 'body', 0);
            ''')
            db.execute("INSERT INTO auth_user VALUES (9, 'owner', ?, 'N', '', 'test@example.com', 0, 0, 1, '2026-01-01 00:00:00', NULL)",
                       (make_password('demo-pass'),))
            payload = {'metrics': {'chest': '1/2', 'waist': 4.55, 'height': 23}}
            db.execute("INSERT INTO catalog_v2_part VALUES (10, 'body', 'B', '', 4, 'linked', '', ?), (11, 'face', '', 'F', NULL, 'review', '', '{}')",
                       (json.dumps(payload),))
            db.execute('INSERT INTO catalog_planlegacymapping VALUES (7, ?, 10, 10), (8, ?, NULL, 90)',
                       (self.live_uuid.hex, self.dead_uuid.hex))
            db.execute("INSERT INTO catalog_v2_partimage VALUES (1, 10, 'image/png', ?)", (png(),))

    def restore(self):
        out = StringIO()
        call_command('restore_v2', self.source, stdout=out)
        return json.loads(out.getvalue())

    def test_restore_preserves_ids_privacy_and_verified_bytes(self):
        before = hashlib.sha256(self.source.read_bytes()).digest()
        report = self.restore()
        self.assertEqual(hashlib.sha256(self.source.read_bytes()).digest(), before)
        user = get_user_model().objects.get(pk=9)
        self.assertTrue(user.check_password('demo-pass'))
        self.assertTrue(user.has_perm('auth.view_user'))
        self.assertFalse(user.has_perm('wiki.change_part'))
        self.assertFalse(user.wiki_profile.is_warehouse_public)
        plan = m.Plan.objects.get(pk=10)
        self.assertFalse(plan.is_public)
        self.assertEqual(plan.owner_id, 9)
        self.assertEqual(list(plan.items.values_list('pk', flat=True)), [3, 2])
        self.assertGreater(m.Plan.objects.create(name='new', owner=user).pk, 90)
        dead = m.LegacyIdentifier.objects.get(resource='plan', source='phase1_uuid', key=str(self.dead_uuid))
        self.assertEqual(dead.target_id, 90)
        self.assertTrue(m.ProjectPart.objects.filter(project_id=4, part_id=10).exists())
        self.assertEqual(m.DollPart.objects.count(), 1)
        reading = m.PartMeasurement.objects.get(part_id=10, metric_code='waist')
        self.assertEqual(reading.value_tenth_mm, 455)
        self.assertEqual(reading.format_mm(), '45.5')
        height_reading = m.PartMeasurement.objects.get(part_id=10, metric_code='height_without_head')
        self.assertEqual(height_reading.value_tenth_mm, 2300)
        self.assertEqual(height_reading.format_mm(), '230')
        self.assertEqual(reading.note, '')
        self.assertEqual(report['review']['ambiguous_multivalue_cm:chest'], 1)
        image = m.Part.objects.get(pk=10).image
        self.assertEqual((self.root / 'objects' / image.key).read_bytes(), png())
        self.assertEqual(image.sha256, hashlib.sha256(png()).hexdigest())
        with self.assertRaisesMessage(CommandError, 'newly migrated target'):
            self.restore()
        self.assertEqual(m.Image.objects.count(), 1)

    def test_failed_import_rolls_back_db_and_new_objects(self):
        with closing(sqlite3.connect(self.source)) as db, db:
            db.execute("INSERT INTO catalog_v2_partimage VALUES (2, 11, 'image/png', x'00')")
        with self.assertRaises(CommandError):
            self.restore()
        self.assertFalse(m.Part.objects.exists())
        self.assertFalse(m.Image.objects.exists())
        self.assertFalse(get_user_model().objects.exists())
        self.assertFalse(any(p.is_file() for p in (self.root / 'objects').rglob('*')))
