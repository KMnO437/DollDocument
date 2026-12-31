import base64
import tempfile
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import TestCase
from PIL import Image
from rest_framework.test import APIClient

from . import models as m
from .revisions import snapshot

ROOT = '/api/v1/edits/'


class MaintenanceTests(TestCase):
    def setUp(self):
        self.author = get_user_model().objects.create_user('writer')
        self.staff = get_user_model().objects.create_user('reviewer', is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.author)
        self.admin = APIClient()
        self.admin.force_authenticate(self.staff)
        self.doll = m.Doll.objects.create(name='原名')

    def submit(self, kind, pk, changes, client=None, status=201):
        client = client or self.client
        source = client.get(f'{ROOT}source/{kind}/{pk}/').data
        response = client.post(ROOT, dict(kind=kind, target_id=pk, base=source['base'],
                                         data={**source['data'], **changes}), format='json')
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def approve(self, row, status=200):
        response = self.admin.post(f"{ROOT}{row['id']}/", {'decision': 'approve'}, format='json')
        self.assertEqual(response.status_code, status, response.data)
        return response.data

    def test_tag_review_votes_and_pinning(self):
        path = f'/api/v1/tags/doll/{self.doll.pk}/'
        category = m.DictEntry.objects.filter(dict_type=m.DictType.TAG).first()
        body = {'name': ' New  Tag ', 'category_id': category.pk}
        for _ in range(2):
            self.assertEqual(self.client.post(path, body, format='json').status_code, 202)
        row = m.Revision.objects.get(kind='tag')
        listing = self.admin.get(ROOT, {'scope': 'queue', 'kind': 'tag', 'action': 'create'})
        self.assertEqual(listing.data['ids'], [row.pk])
        self.assertFalse(m.EntityTag.objects.exists())
        self.assertEqual(self.client.post(f'{ROOT}{row.pk}/', {'decision': 'approve'}).status_code, 403)
        self.approve({'id': row.pk})
        link = m.EntityTag.objects.get()
        self.assertEqual(link.tag.name, 'New Tag')
        self.assertEqual(link.votes.get().user, self.author)
        vote = f'/api/v1/entity-tags/{link.pk}/vote/'
        self.admin.put(vote, {'value': -1}, format='json')
        detail = f'/api/v1/dolls/{self.doll.pk}/'
        self.assertEqual(self.client.get(detail).data['tags'][0]['supports'], 1)
        self.assertEqual(self.admin.get(path).data['votes'][link.pk], -1)
        self.admin.put(vote, {'value': 1}, format='json')
        self.assertEqual(self.client.get(detail).data['tags'][0]['supports'], 2)
        for fixed in (True, False):
            self.approve(self.submit('doll', self.doll.pk, {'tags': [link.tag_id] if fixed else []}))
            link.refresh_from_db()
            self.assertEqual(link.is_recommended, fixed)
            self.assertEqual(link.votes.count(), 2)
        another = m.Doll.objects.create(name='另一个')
        self.submit('doll', another.pk, {'tags': [link.tag_id]}, status=400)
        other = f'/api/v1/tags/doll/{another.pk}/'
        self.assertEqual(self.client.post(other, {'tag_id': link.tag_id}, format='json').status_code, 201)
        self.assertEqual(m.Revision.objects.filter(kind='tag').count(), 1)

    def test_accounts_and_logout(self):
        client = APIClient()
        credentials = dict(email='Writer@Example.org', password='Quality-Word-893!')
        url = '/api/v1/account/'
        self.assertEqual(client.post(url + 'register/', {**credentials, 'password': 'a'}).status_code, 400)
        response = client.post(url + 'register/', credentials, format='json')
        self.assertFalse(response.data['staff'])
        credentials['email'] = credentials['email'].lower()
        self.assertEqual(client.post(url + 'register/', credentials).status_code, 400)
        account = client.post(url + 'login/', credentials).data
        self.assertEqual(account['user_id'], response.data['user_id'])
        self.assertIsInstance(account['user_id'], int)
        token = account['token']
        client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
        self.assertEqual(client.get(ROOT).status_code, 200)
        self.assertEqual(client.post(url + 'logout/').status_code, 200)
        self.assertEqual(client.get(ROOT).status_code, 401)

    def test_visibility_and_rejection(self):
        self.assertEqual(APIClient().get(ROOT).status_code, 401)
        row = self.submit('doll', self.doll.pk, {'name': '新名'})
        self.assertEqual(self.admin.get(ROOT).data, [])
        self.assertEqual(len(self.admin.get(ROOT + '?queue=1').data), 1)
        self.assertEqual(self.client.get(ROOT + '?all=1').status_code, 403)
        url = f"{ROOT}{row['id']}/"
        self.assertEqual(self.client.post(url, {'decision': 'approve'}, format='json').status_code, 403)
        self.assertEqual(self.admin.post(url, {'decision': 'reject'}, format='json').status_code, 400)
        self.admin.post(url, {'decision': 'reject', 'comment': '请提供来源'}, format='json')
        self.assertEqual(self.client.get(ROOT).data[0]['status'], 'rejected')
        self.approve(row, 409)
        self.doll.refresh_from_db()
        self.assertEqual(self.doll.name, '原名')

    def test_conflict_and_no_overwrite(self):
        first = self.submit('doll', self.doll.pk, {'name': '甲'})
        second = self.submit('doll', self.doll.pk, {'name': '乙'})
        self.assertEqual(m.Doll.objects.get().name, '原名')
        self.approve(first)
        self.approve(first, 409)
        self.approve(second, 409)
        self.assertEqual(self.client.post(ROOT, second, format='json').status_code, 409)
        self.assertEqual(m.Doll.objects.get().name, '甲')
        stale = m.Revision.objects.get(pk=second['id'])
        self.assertEqual((stale.status, stale.reviewer, stale.before['name']), ('conflict', self.staff, '原名'))

    def test_direct_brand_and_part_owners(self):
        brand = m.Brand.objects.create(name='品牌')
        project = m.Project.objects.create(name='企划', brand=brand)
        doll = self.approve(self.submit('doll', 0, dict(name='人偶', brand=brand.pk)))['target_id']
        part_type = m.DictEntry.objects.filter(dict_type='part_type').first()
        row = self.submit('part', 0, dict(name='部件', brand=brand.pk, part_type=part_type.pk,
                                         projects=[project.pk], dolls=[doll]))
        self.assertFalse(m.Part.objects.exists())
        part = self.approve(row)['target_id']
        index = {item['key']: item for item in self.client.get('/api/v1/catalog/').data['items']}
        self.assertEqual(index[f'doll/{doll}']['parents'], [f'brand/{brand.pk}'])
        self.assertCountEqual(index[f'part/{part}']['parents'],
                              [f'brand/{brand.pk}', f'project/{project.pk}', f'doll/{doll}'])
        self.assertEqual(self.client.get(f'/api/v1/brands/{brand.pk}/').data['doll_count'], 1)
        self.submit('part', part, dict(dolls=[999999]), status=400)
        stale = self.submit('part', part, dict(name='旧修改'))
        self.approve(self.submit('doll', doll, dict(parts=[])))
        self.approve(stale, status=409)
        self.assertEqual(snapshot('part', part)[1]['projects'], [project.pk])
        self.assertEqual(snapshot('part', part)[1]['dolls'], [])

    def test_brand_description_review(self):
        brand = m.Brand.objects.create(name='品牌')
        url = f'/api/v1/brands/{brand.pk}/'
        guest = APIClient()
        text = '品牌介绍\n第二行'
        row = self.submit('brand', brand.pk, {'description': text})
        self.assertEqual(guest.get(url).data['description'], '')
        self.approve(row)
        self.assertEqual(guest.get(url).data['description'], text)
        self.assertEqual(snapshot('brand', brand.pk)[1]['description'], text)
        self.submit('brand', brand.pk, {'description': '字' * 50001}, status=400)
        self.approve(self.submit('brand', brand.pk, {'description': ''}))
        self.assertEqual(guest.get(url).data['description'], '')

    def test_pending_brand_before_description_migration(self):
        row = self.submit('brand', 0, {'name': '旧版提交'})
        revision = m.Revision.objects.get(pk=row['id'])
        del revision.before['description'], revision.data['description']
        revision.save()
        pk = self.approve(row)['target_id']
        self.assertEqual(m.Brand.objects.get(pk=pk).description, '')

    def test_create_all_kinds_and_direct_values(self):
        brand = self.approve(self.submit('brand', 0, {'name': '品牌', 'accounts': [
            {'platform': '官网', 'url': 'https://example.org'}]}, self.admin))['target_id']
        size = {'metric_code': 'waist', 'value_tenth_mm': 123, 'note': '实测'}
        project = self.approve(self.submit('project', 0, dict(name='企划', brand=brand,
            measurements=[size], open_eyes='no')))['target_id']
        part_type = m.DictEntry.objects.filter(dict_type='part_type').first()
        part = self.approve(self.submit('part', 0, dict(name='素体', part_type=part_type.pk,
            measurements=[size])))['target_id']
        doll = self.approve(self.submit('doll', 0, dict(name='人偶', project=project, parts=[part])))['target_id']
        data = snapshot('doll', doll)[1]
        self.assertEqual((data['open_eyes'], data['measurements'], data['parts']), ('pending', [], [part]))
        self.assertEqual(m.PartMeasurement.objects.get().format_mm(), '12.3')
        self.assertEqual(m.SpecMeasurement.objects.get().value_tenth_mm, 123)
        self.assertEqual(m.BrandAccount.objects.get().brand_id, brand)
        self.submit('doll', doll, dict(measurements=[size, size]), status=400)
        self.submit('doll', doll, dict(parts=[999999]), status=400)
        self.submit('doll', doll, dict(is_enabled=False), status=400)
        self.submit('part', part, dict(related_part_ids=[part]), status=400)

    def test_failed_publication_rolls_back_even_after_saving_parent(self):
        row = self.submit('doll', self.doll.pk, {'name': '不应生效', 'open_eyes': 'yes'})
        with patch.object(m.EntitySpec.objects, 'update_or_create', side_effect=RuntimeError('storage')):
            with self.assertRaises(RuntimeError):
                self.approve(row)
        self.assertEqual(m.Doll.objects.get().name, '原名')
        self.assertEqual(m.Revision.objects.get().status, 'pending')
        self.approve(row)
        self.assertEqual(m.EntitySpec.objects.get().open_eyes, 'yes')

    def test_hidden_targets_and_disappearing_parent(self):
        project = m.Project.objects.create(name='企划')
        row = self.submit('doll', self.doll.pk, {'project': project.pk})
        project.is_enabled = False
        project.save()
        self.assertEqual(self.client.get(f'{ROOT}source/project/{project.pk}/').status_code, 404)
        self.approve(row, 409)
        self.assertIsNone(m.Doll.objects.get().project_id)

    def test_doll_variants_and_probability(self):
        for tier in ('big', 'small', ''):
            changes = dict(is_secret=True, secret_tier=tier, is_carded=False,
                           is_blind_box=True, probability='1/6')
            self.approve(self.submit('doll', self.doll.pk, changes))
            self.doll.refresh_from_db()
            for field, expected in changes.items():
                self.assertEqual(getattr(self.doll, field), expected)
        for changes in (dict(is_secret=False, secret_tier='big'), dict(secret_tier='other'),
                        dict(is_blind_box=False), dict(is_blind_box=None)):
            self.submit('doll', self.doll.pk, changes, status=400)
        self.approve(self.submit('doll', self.doll.pk, dict(is_blind_box=False, probability='')))
        self.doll.refresh_from_db()
        self.assertEqual(self.doll.probability, '')

    def test_extra_tristate(self):
        self.assertIsNone(snapshot('doll', 0)[1]['is_extra'])
        for value in (False, True, None):
            self.approve(self.submit('doll', self.doll.pk, {'is_extra': value}))
            self.doll.refresh_from_db()
            self.assertIs(self.doll.is_extra, value)
        self.submit('doll', self.doll.pk, {'is_extra': 0}, status=400)

    def test_pending_doll_before_variants(self):
        base, before = snapshot('doll', self.doll.pk)
        for key in ('secret_tier', 'is_blind_box', 'probability'):
            del before[key]
        row = m.Revision.objects.create(author=self.author, kind='doll', target_id=self.doll.pk,
                                        before=before, base=base, data={**before, 'is_secret': True})
        self.approve({'id': row.pk})
        self.doll.refresh_from_db()
        self.assertTrue(self.doll.is_secret)
        self.assertEqual(self.doll.secret_tier, '')
        self.assertIsNone(self.doll.is_blind_box)

    def test_large_image_uses_its_own_limit(self):
        image = BytesIO()
        Image.new('RGB', (512, 512)).save(image, 'PNG', compress_level=0)
        self.assertGreater(image.tell(), 512 * 1024)
        payload = {'content': base64.b64encode(image.getvalue()).decode()}
        with tempfile.TemporaryDirectory() as tmp, self.settings(STATE_DIR=Path(tmp)):
            result = self.client.post(ROOT + 'images/', payload, format='json')
            self.assertEqual(result.status_code, 201)
            preview = self.client.get(f"{ROOT}images/{result.data['id']}/")
            self.assertEqual(preview.data['src'], 'data:image/png;base64,' + payload['content'])
            image.seek(0)
            direct = self.client.post(ROOT + 'images/', {'image': image}, format='multipart')
            self.assertEqual(direct.status_code, 201)
            self.assertEqual(direct.data, result.data)
            oversized = {'content': 'A' * (14 * 1024 * 1024)}
            result = self.client.post(ROOT + 'images/', oversized, format='json')
            self.assertEqual(result.status_code, 400)
            self.assertIn('detail', result.data)
            self.assertEqual(m.EditUpload.objects.count(), 1)

    def test_image_is_private_until_approved(self):
        image = BytesIO()
        Image.new('RGB', (1, 1)).save(image, 'PNG')
        with tempfile.TemporaryDirectory() as tmp, self.settings(STATE_DIR=Path(tmp)):
            response = self.client.post(ROOT + 'images/', {'content': base64.b64encode(image.getvalue()).decode()}, format='json')
            pk = response.data['id']
            other = APIClient()
            other.force_authenticate(get_user_model().objects.create_user('other'))
            self.assertEqual(other.get(f'{ROOT}images/{pk}/').status_code, 404)
            self.assertFalse(m.Image.objects.filter(is_catalog=True).exists())
            self.approve(self.submit('doll', self.doll.pk, dict(image=pk)))
            self.doll.refresh_from_db()
            self.assertTrue(self.doll.image.is_catalog)
            self.assertEqual(other.get(f'{ROOT}images/{self.doll.image_id}/').status_code, 200)
            self.assertEqual(self.client.get(f'{ROOT}images/{pk}/').status_code, 200)
            self.assertEqual(other.get(f'{ROOT}images/{pk}/').status_code, 404)
            self.submit('brand', 0, dict(name='复用上传', image=pk))
            self.submit('brand', 0, dict(name='别人的上传', image=pk), other, status=400)

    def test_filtered_pages_include_all_matching_ids_and_independent_pending_count(self):
        approved = self.approve(self.submit('brand', 0, {'name': '已上架'}))
        edit = self.submit('doll', self.doll.pk, {'name': '更名'})
        new = self.submit('brand', 0, {'name': '新品牌'})
        own = self.submit('project', 0, {'name': '新企划'}, self.admin)
        self.assertGreater(approved['target_id'], 0)
        page = self.admin.get(ROOT, {'scope': 'queue', 'order': 'asc', 'page_size': 1, 'page': 2}).data
        self.assertEqual(page['ids'], [edit['id'], new['id'], own['id']])
        self.assertEqual((page['count'], page['pending_count']), (3, 3))
        self.assertEqual(page['results'], [{**new, 'mine': False}])
        mine = self.client.get(ROOT, {'status': 'approved', 'action': 'create'}).data
        self.assertEqual(mine, dict(results=[{**approved, 'mine': True}], ids=[approved['id']], count=1, pending_count=2))
        self.assertEqual(self.admin.get(ROOT, {'scope': 'mine'}).data['pending_count'], 3)
        for search in ['writer', f'用户 #{self.author.pk}', '原名', '更名']:
            filters = dict(scope='all', kind='doll', q=search, action='update')
            self.assertEqual(self.admin.get(ROOT, filters).data['ids'], [edit['id']])
        self.assertEqual(self.admin.get(ROOT, {'scope': 'all', 'q': '新'}).data['ids'], [own['id'], new['id']])
        self.assertEqual(self.admin.get(ROOT, {'scope': 'queue', 'status': 'approved'}).data['count'], 0)
        for scope in ['all', 'queue']:
            self.assertEqual(self.client.get(ROOT, {'scope': scope}).status_code, 403)
        for invalid in [dict(scope='own'), dict(page=0), dict(page_size='abc'), dict(order='reverse'),
                        dict(action='edit'), dict(kind='unknown'), dict(status='invalid')]:
            self.assertEqual(self.admin.get(ROOT, invalid).status_code, 400)

    def test_detail_and_author_withdrawal(self):
        row = self.submit('brand', 0, {'name': '撤回'})
        path = f"{ROOT}{row['id']}/"
        other = APIClient()
        other.force_authenticate(get_user_model().objects.create_user('other'))
        self.assertEqual(other.get(path).status_code, 403)
        self.assertEqual(self.client.get(path).data, row)
        self.assertEqual(self.admin.get(path).data, {**row, 'mine': False})
        withdraw = {'decision': 'withdraw'}
        for client in [other, self.admin]:
            self.assertEqual(client.post(path, withdraw, format='json').status_code, 403)
        result = self.client.post(path, withdraw, format='json')
        self.assertEqual(result.data, {**row, 'status': 'withdrawn'})
        self.assertEqual(self.client.get(ROOT, {'status': 'withdrawn'}).data['ids'], [row['id']])
        self.assertEqual(self.admin.get(ROOT, {'scope': 'queue'}).data['pending_count'], 0)
        self.assertEqual(self.client.post(path, withdraw, format='json').status_code, 409)
        self.approve(row, 409)
        self.assertFalse(m.Brand.objects.exists())

    def test_approve_on_submit_and_per_user_retry_after_publication(self):
        base, data = snapshot('doll', self.doll.pk)
        body = dict(kind='doll', base=base, target_id=self.doll.pk, data={**data, 'name': '新名'},
                    client_id=str(uuid4()), approve=True)
        self.assertEqual(self.client.post(ROOT, body, format='json').status_code, 403)
        for invalid in [dict(approve=1), dict(client_id='bad'), dict(client_id=True)]:
            self.assertEqual(self.admin.post(ROOT, {**body, **invalid}, format='json').status_code, 400)
        self.assertFalse(m.Revision.objects.exists())
        pending = self.client.post(ROOT, {**body, 'approve': False}, format='json').data
        row = self.admin.post(ROOT, body, format='json').data
        self.assertNotEqual(row['id'], pending['id'])
        self.assertEqual(row['status'], 'approved')
        self.assertEqual(row['reviewer'], f'管理员 #{self.staff.pk}')
        self.assertGreaterEqual(row['reviewed_at'], row['created_at'])
        self.assertEqual(m.Doll.objects.get().name, '新名')
        self.assertEqual(self.admin.post(ROOT, body, format='json').data, row)
        self.assertEqual(m.Revision.objects.count(), 2)
        self.approve(pending, 409)

    def test_review_batch_conflicts_missing_and_processed_rows(self):
        first = self.submit('doll', self.doll.pk, {'name': '甲'})
        stale = self.submit('doll', self.doll.pk, {'name': '乙'})
        last = self.submit('brand', 0, {'name': '丙'})
        ids = [first['id'], stale['id'], 99999, first['id'], last['id']]
        url = ROOT + 'batch/'
        body = dict(ids=ids, decision='approve', comment='通过')
        self.assertEqual(self.client.post(url, body, format='json').status_code, 403)
        for invalid in [dict(ids=[]), dict(ids=[True]), dict(ids=[1] * 101), dict(decision='withdraw'),
                        dict(decision='reject', comment=' ')]:
            self.assertEqual(self.admin.post(url, {**body, **invalid}, format='json').status_code, 400)
        results = self.admin.post(url, body, format='json').data['results']
        self.assertEqual([r['id'] for r in results], ids)
        self.assertEqual([r['ok'] for r in results], [True, False, False, False, True])
        self.assertTrue(all(r['error'] for r in results if not r['ok']))
        self.assertEqual(m.Doll.objects.get().name, '甲')
        self.assertEqual(m.Brand.objects.get().name, '丙')
        self.assertEqual(m.Revision.objects.get(pk=stale['id']).status, 'conflict')
        new = self.submit('brand', 0, {'name': '丁'})
        reject = dict(ids=[new['id']], decision='reject', comment=' 请补充 ')
        self.assertEqual(self.admin.post(url, reject, format='json').data['results'], [dict(id=new['id'], ok=True)])
        rejected = m.Revision.objects.get(pk=new['id'])
        self.assertEqual((rejected.status, rejected.comment, rejected.reviewer), ('rejected', '请补充', self.staff))

    def test_submit_batch_validation_partial_success_and_idempotency(self):
        url = ROOT + 'submit-batch/'
        base, data = snapshot('brand', 0)
        items = [dict(kind='brand', target_id=0, base=base, data={**data, 'name': name}, client_id=str(uuid4()))
                 for name in ['甲', ' ', '丙']]
        body = dict(items=items, approve=True)
        self.assertEqual(self.client.post(url, body, format='json').status_code, 403)
        for invalid in [[], items * 17, [items[0], {**items[2], 'kind': 'doll'}], [{**items[0], 'target_id': 1}]]:
            self.assertEqual(self.admin.post(url, dict(items=invalid), format='json').status_code, 400)
        self.assertFalse(m.Revision.objects.exists())
        results = self.admin.post(url, body, format='json').data['results']
        self.assertEqual([r['ok'] for r in results], [True, False, True])
        self.assertTrue(results[1]['error'])
        for index in [0, 2]:
            record = results[index]['record']
            self.assertEqual(record['status'], 'approved')
            self.assertEqual(record['data']['name'], items[index]['data']['name'])
            self.assertEqual(self.admin.get(f"{ROOT}{record['id']}/").data, record)
        self.assertEqual(self.admin.post(url, body, format='json').data['results'], results)
        self.assertEqual(m.Brand.objects.count(), 2)
        self.assertEqual(m.Revision.objects.count(), 2)
        pending = self.client.post(url, dict(items=items[:1], approve=False), format='json').data['results']
        self.assertEqual(pending[0]['record']['status'], 'pending')
        self.assertEqual(self.client.post(ROOT, items[0], format='json').data, pending[0]['record'])

    def test_submit_batch_accepts_combined_descriptions_over_single_edit_limit(self):
        base, data = snapshot('brand', 0)
        items = [dict(kind='brand', target_id=0, base=base, data={**data, 'name': str(i), 'description': '文' * 50000})
                 for i in range(4)]
        response = self.client.post(ROOT + 'submit-batch/', dict(items=items), format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(m.Revision.objects.filter(status='pending').count(), 4)

    def test_submit_batch_rolls_back_only_the_failed_publication(self):
        base, data = snapshot('doll', 0)
        items = [dict(kind='doll', target_id=0, base=base, data={**data, 'name': name, 'open_eyes': state})
                 for name, state in [('失败', 'yes'), ('成功', 'pending')]]
        with patch.object(m.EntitySpec.objects, 'update_or_create', side_effect=RuntimeError('storage')):
            with self.assertLogs('wiki.maintenance', level='ERROR'):
                response = self.admin.post(ROOT + 'submit-batch/', dict(items=items, approve=True), format='json')
        self.assertEqual([r['ok'] for r in response.data['results']], [False, True])
        self.assertEqual(m.Revision.objects.get().data['name'], '成功')
        self.assertEqual(m.Doll.objects.exclude(pk=self.doll.pk).get().name, '成功')
