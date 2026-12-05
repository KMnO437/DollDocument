"""Offline rehearsal. Read the supplied 0002 SQLite file only via SQLite backup.

Run with the project's Python: python backend/scripts/verify_phase2.py DB OLD_CHECKOUT OUTPUT_DIR
OLD_CHECKOUT must be at dee30d7. OUTPUT_DIR must not already exist.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
from contextlib import closing


NEW = Path(__file__).resolve().parents[2]


def connect(path):
    return closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True))


def backup(source, target):
    with connect(source) as old, closing(sqlite3.connect(target)) as new:
        old.backup(new)


def integrity(path):
    with connect(path) as db:
        assert db.execute('pragma integrity_check').fetchall() == [('ok',)]
        assert db.execute('pragma foreign_key_check').fetchall() == []


def django(root, file, *args, fail=None, code=None):
    env = dict(os.environ, DOLL_DB_PATH=str(file), DOLL_DEBUG='1', DOLL_ALLOWED_HOSTS='testserver',
               DOLL_STATIC_ROOT=str(file.parent / 'static'), PYTHONIOENCODING='utf-8')
    if code is not None:
        args = (*args, '-c', code)
    result = subprocess.run([sys.executable, str(root / 'backend/manage.py'), *args],
                            text=True, encoding='utf-8', stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, env=env, cwd=root)
    if fail:
        assert result.returncode and fail in result.stdout, result.stdout
        print('Expected failure:', fail)
    else:
        assert not result.returncode, result.stdout
    return result.stdout


FILL_V1 = '''
from io import BytesIO
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from PIL import Image
from catalog.models import LegacyMapping, Part, Plan
users = get_user_model().objects
admin = users.create_superuser('phase2-rehearsal-admin')
owner = users.create_user('phase2-rehearsal-owner')
other = users.create_user('phase2-rehearsal-other')
client = Client()
client.force_login(admin)
image = BytesIO()
Image.new('RGB', (42, 27), (150, 32, 47)).save(image, 'PNG')
response = client.post('/admin/catalog/part/add/', {
    'kind':'rooted', 'series':'Rehearsal series', 'name':'Rehearsal upload', 'details':'{"color":["red"]}',
    'photo':SimpleUploadedFile('rehearsal.png', image.getvalue(), content_type='image/png'),
})
assert response.status_code == 302, response.content[:500]
head = Part.objects.get(name='Rehearsal upload')
body = LegacyMapping.objects.get(pk='body-2').part
face = Part.objects.create(kind='face', series='Rehearsal series', name='Rehearsal face', details={'type':'开眼'})
eye = Part.objects.create(kind='face', series='Rehearsal series', name='Rehearsal eye', details={'type':'开眼','eye':'red'})
client.force_login(owner)
response = client.post('/api/v1/plans/', {
    'name':'Rehearsal plan','body':str(body.pk),'head':str(head.pk),'face':str(face.pk),'eye':str(eye.pk),
}, content_type='application/json')
assert response.status_code == 201, response.content
# Reproduce a valid stored choice whose compatibility later changed in the catalog.
Part.objects.filter(pk=eye.pk).update(series='Changed after saving')
assert Plan.objects.get(pk=response.json()['id']).eye_id == eye.pk
'''

CHECK_V2 = '''
from io import BytesIO
from PIL import Image
from django.contrib.auth import get_user_model
from django.test import Client
from catalog.models import PartImage, Plan, PlanLegacyMapping
users = get_user_model().objects
owner = users.get(username='phase2-rehearsal-owner')
other = users.get(username='phase2-rehearsal-other')
plan = Plan.objects.get(owner=owner, name='Rehearsal plan')
url = f'/api/v2/plans/{plan.pk}/'
client = Client()
client.force_login(other)
for response in (client.get(url), client.patch(url, {'name':'not allowed'}, content_type='application/json'), client.delete(url)):
    assert response.status_code == 404, response.content
client.force_login(owner)
data = client.get(url).json()
assert len(data['items']) == 4
response = client.patch(url, {'name':plan.name, 'items':data['items']}, content_type='application/json')
assert response.status_code == 200, response.content
assert response.json()['items'] == data['items']
for image in PartImage.objects.all():
    response = client.get(f'/api/v2/catalog/{image.part_id}/image/')
    assert response.content == bytes(image.data) and response['Content-Type'] == image.content_type
    with Image.open(BytesIO(response.content)) as decoded:
        decoded.load()
assert client.delete(url).status_code == 204
mapping = PlanLegacyMapping.objects.get(target_id=plan.pk)
assert mapping.plan_id is None
print('HTTP: images decode; historical eye retained; owner isolated; deleted plan keeps ID mapping')
'''


def reconcile(before, after):
    with connect(before) as old, connect(after) as new:
        def query(db, sql):
            return sorted(db.execute(sql).fetchall())

        ids = dict(new.execute("select replace(key, '-', ''), part_id from catalog_v2_legacymapping where source='phase1_uuid'"))
        parts = query(old, 'select id, kind, series, name, details from catalog_part')
        assert len(ids) == len(set(ids.values())) == len(parts)
        assert sorted((ids[uuid], *row) for uuid, *row in parts) == query(
            new, 'select id, kind, series, name, details from catalog_v2_part')
        aliases = query(old, 'select key, part_id from catalog_legacymapping')
        assert [(key, ids[uuid]) for key, uuid in aliases] == query(
            new, "select key, part_id from catalog_v2_legacymapping where source='old_site'")
        images = query(old, 'select part_id, content_type, data from catalog_partimage')
        assert sorted((ids[uuid], *row) for uuid, *row in images) == query(
            new, 'select part_id, content_type, data from catalog_v2_partimage')
        uploaded = next(data for uuid, mime, data in images if uuid ==
                        next(uuid for uuid, _, _, name, _ in parts if name == 'Rehearsal upload'))
        assert query(old, 'select id, username, password from auth_user') == query(
            new, 'select id, username, password from auth_user')
        plans = query(old, 'select id, owner_id, name, updated_at, body_id, head_id, face_id, eye_id from catalog_plan')
        plan_ids = dict(new.execute('select old_uuid, target_id from catalog_planlegacymapping where plan_id=target_id'))
        assert len(plan_ids) == len(set(plan_ids.values())) == len(plans)
        assert sorted((plan_ids[uid], owner, name, updated) for uid, owner, name, updated, *_ in plans) == query(
            new, 'select id, owner_id, name, updated_at from catalog_v2_plan')
        items = sorted((plan_ids[uid], slot, 0, ids[uuid]) for uid, _, _, _, *slots in plans
                       for slot, uuid in zip(('body','head','face','eye'), slots) if uuid is not None)
        assert items == query(new, 'select plan_id, slot, position, part_id from catalog_planitem')
        old_log = old.execute("select object_id from django_admin_log where object_repr like '%Rehearsal upload%' limit 1").fetchone()
        new_log = new.execute("select object_id from django_admin_log where object_repr like '%Rehearsal upload%' limit 1").fetchone()
        assert new_log == (str(ids[old_log[0].replace('-', '')]),)
        print(f'{len(parts)} parts, {len(aliases)} aliases, {len(images)} identical BLOBs, '
              f'{len(plans)} plans, {len(items)} items, upload SHA-256 {hashlib.sha256(uploaded).hexdigest()}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    parser.add_argument('old_checkout', type=Path)
    parser.add_argument('output_dir', type=Path)
    args = parser.parse_args()
    source, old, out = (p.resolve() for p in (args.database, args.old_checkout, args.output_dir))
    revision = subprocess.check_output(['git', '-C', str(old), 'rev-parse', '--short=7', 'HEAD'], text=True).strip()
    if revision != 'dee30d7':
        parser.error('old_checkout must be at dee30d7')
    out.mkdir()
    snapshot, fixture, upgraded, broken, web, restored = [out / (s + '.sqlite3') for s in
                                                           ('snapshot','fixture-0002','upgraded','broken','web','restored')]
    backup(source, snapshot)
    integrity(snapshot)
    backup(snapshot, fixture)
    django(old, fixture, 'shell', code=FILL_V1)
    integrity(fixture)
    backup(fixture, upgraded)
    backup(fixture, broken)
    with closing(sqlite3.connect(broken)) as db, db:
        db.execute('pragma foreign_keys=off')
        db.execute("update catalog_plan set eye_id=? where name='Rehearsal plan'", ('f' * 32,))
    django(NEW, broken, 'migrate', fail='Cannot reconnect')
    with connect(broken) as db:
        assert db.execute("select eye_id from catalog_plan where name='Rehearsal plan'").fetchone() == ('f' * 32,)
        assert not db.execute("select 1 from sqlite_master where name='catalog_v2_plan'").fetchone()
    print(django(NEW, upgraded, 'migrate').strip())
    integrity(upgraded)
    reconcile(fixture, upgraded)
    for _ in range(2):
        print(django(NEW, upgraded, 'import_catalog').strip())
    report = json.loads(django(NEW, upgraded, 'catalog_migration_report'))
    (out / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(report['imported_part_review'])
    backup(upgraded, web)
    print(django(NEW, web, 'shell', code=CHECK_V2).strip())
    backup(fixture, restored)
    integrity(restored)
    django(old, restored, 'shell', '-c', "from catalog.models import Plan; assert Plan.objects.filter(name='Rehearsal plan').exists()")
    print(f'Rollback restore verified. Artifacts: {out}')


if __name__ == '__main__':
    main()
