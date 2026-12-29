import base64
import tempfile
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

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
        token = client.post(url + 'login/', credentials).data['token']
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
