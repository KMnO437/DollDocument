from io import BytesIO
from tempfile import TemporaryDirectory
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.test import TestCase
from PIL import Image
from rest_framework.test import APIClient

from . import models as m


def png():
    stream = BytesIO()
    Image.new('RGB', (2, 2)).save(stream, format='PNG')
    return stream.getvalue()


class WikiTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        override = self.settings(STATE_DIR=Path(temp.name), USE_X_ACCEL=False)
        override.enable()
        self.addCleanup(override.disable)
        self.owner = get_user_model().objects.create_user(username='owner')
        self.other = get_user_model().objects.create_user(username='other')
        self.mine = APIClient()
        self.mine.force_authenticate(self.owner)
        self.guest = APIClient()
        self.visitor = APIClient()
        self.visitor.force_authenticate(self.other)
        kind = m.DictEntry.objects.get(dict_type=m.DictType.PART, dict_code='head')
        self.part = m.Part.objects.create(name='Head', part_type=kind)

    def test_catalog_image_access_and_shared_bytes(self):
        from .storage import save_image
        private = save_image(png())
        image = save_image(png(), is_catalog=True)
        self.assertNotEqual(private.pk, image.pk)
        self.assertEqual(private.key, image.key)
        self.assertEqual(save_image(png(), is_catalog=True), image)
        url = f'/api/v1/images/part/{self.part.pk}/'
        self.assertEqual(self.guest.get(url).status_code, 404)
        self.part.image = image
        self.part.save()
        self.assertEqual(self.guest.get(url).content, png())
        with self.settings(USE_X_ACCEL=True):
            response = self.guest.get(url)
            self.assertEqual(response['X-Accel-Redirect'], '/_objects/' + image.key)
            self.assertEqual(response.content, b'')
            self.part.is_enabled = False
            self.part.save()
            self.assertEqual(self.guest.get(url).status_code, 404)

    def upload(self):
        return SimpleUploadedFile('a.png', png(), content_type='image/png')

    def test_plans_private_in_lists_reverse_lookup_and_images(self):
        client = self.mine
        res = client.post('/api/v1/plans/', {'name': 'Secret', 'is_public': False, 'upload': self.upload()}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        data = res.data
        self.assertFalse(data['is_public'])
        plan = '/api/v1/plans/%s/' % data['id']
        for i in range(2):
            self.assertEqual(client.post(plan + 'items/', {'part': self.part.pk, 'sort_order': i}, format='json').status_code, 201)
        custom = client.post(plan + 'items/', {'custom_name': 'Hat', 'upload': self.upload()}, format='multipart')
        self.assertEqual(custom.status_code, 201, custom.data)
        item_image = custom.data['image_url']
        reverse = f'/api/v1/parts/{self.part.pk}/plans/'
        self.assertEqual(self.guest.get(reverse).data['count'], 0)
        for url in (plan, plan + 'items/', data['image_url'], item_image):
            self.assertEqual(self.visitor.get(url).status_code, 404)
        for url in (data['image_url'], item_image):
            self.assertEqual(client.get(url).content, png())
        self.assertEqual(client.patch(plan, {'is_public': True}, format='json').status_code, 200)
        self.assertEqual(self.guest.get(reverse).data['count'], 1)
        self.assertEqual(self.guest.get(plan + 'items/').data['count'], 3)
        self.assertEqual(self.guest.get(item_image).status_code, 200)
        self.assertEqual(self.visitor.patch(plan, {'name': 'unauthorized'}, format='json').status_code, 404)
        self.assertEqual(self.visitor.post(plan + 'items/', {'custom_name': 'unauthorized'}, format='json').status_code, 404)
        self.assertEqual(client.delete(plan).status_code, 204)
        self.assertEqual(client.get(item_image).status_code, 404)

    def test_outfits_edit_privacy_and_reactions(self):
        import base64
        root = '/api/v1/outfits/'
        content = base64.b64encode(png()).decode()
        old = m.Plan.objects.create(owner=self.owner, name='old', is_public=False)
        self.assertEqual(self.guest.get(root).data['count'], 0)
        self.assertEqual(self.mine.get(root).data['count'], 0)
        self.assertEqual(self.mine.get(root + '?scope=mine').data['count'], 1)
        created = self.mine.post(root, {'name': 'Summer', 'image_content': content, 'items': [
            {'part': self.part.pk}, {'part': self.part.pk, 'quantity': 2},
            {'custom_name': 'Ribbon', 'image_content': content}]}, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        url = f"{root}{created.data['id']}/"
        plan = self.mine.get(url).data
        self.assertTrue(plan['is_public'])
        self.assertTrue(plan['mine'])
        self.assertEqual(len(plan['items']), 3)
        self.assertFalse(self.guest.get(url).data['mine'])
        self.assertEqual(self.guest.get(root + f'?part={self.part.pk}').data['count'], 1)
        self.assertEqual(self.visitor.put(url, plan, format='json').status_code, 404)
        self.assertEqual(self.guest.post(url + 'react/', {}, format='json').status_code, 401)
        for kind, count in [('like', 'like_count'), ('save', 'favorite_count')]:
            for active in (True, True, False, True):
                response = self.visitor.post(url + 'react/', {'kind': kind, 'active': active}, format='json')
                self.assertEqual(response.data[count], int(active))
        self.assertEqual(self.visitor.get(root + '?scope=saved').data['count'], 1)
        self.assertFalse(self.mine.get(url).data['liked'])
        items = list(reversed(plan['items']))
        updated = {**plan, 'items': items, 'is_public': False}
        self.assertEqual(self.mine.put(url, updated, format='json').status_code, 200)
        self.assertEqual(self.mine.get(url).data['items'][0]['custom_name'], 'Ribbon')
        self.assertEqual(self.mine.put(url, plan, format='json').status_code, 400)
        self.assertEqual(self.visitor.get(root + '?scope=saved').data['count'], 0)
        self.assertEqual(self.visitor.post(url + 'react/', {'kind': 'like', 'active': True}, format='json').status_code, 404)
        for path in [url, plan['image_url'], items[0]['image_url'], url + 'photo/', url + f"photo/?item={items[0]['id']}"]:
            self.assertEqual(self.visitor.get(path).status_code, 404)
            self.assertEqual(self.mine.get(path).status_code, 200)
        old.refresh_from_db()
        self.assertFalse(old.is_public)

    def test_append_to_several_plans_and_rank_popular(self):
        root = '/api/v1/outfits/'
        plans = [m.Plan.objects.create(owner=self.owner, name=str(n), is_public=True) for n in range(2)]
        first = plans[0]
        m.PlanPart.objects.create(plan=first, part=self.part, sort_order=8, description='original')
        payload = {'plans': [p.pk for p in plans], 'parts': [self.part.pk]}
        self.assertEqual(self.visitor.post(root + 'append/', payload, format='json').status_code, 400)
        bad = {**payload, 'parts': [self.part.pk, 999999]}
        self.assertEqual(self.mine.post(root + 'append/', bad, format='json').status_code, 400)
        self.assertEqual(first.items.count(), 1)
        self.assertEqual(self.mine.post(root + 'append/', payload, format='json').status_code, 204)
        self.assertEqual(list(first.items.values_list('sort_order', flat=True)), [8, 9])
        self.assertEqual(first.items.first().description, 'original')
        self.assertEqual(plans[1].items.count(), 1)
        self.visitor.post(f'{root}{first.pk}/react/', {'kind': 'like', 'active': True}, format='json')
        top = self.guest.get(root + '?sort=popular').data['results'][0]
        self.assertEqual(top['id'], first.pk)
        self.assertNotIn('parts', top)
        mine = self.mine.get(root + '?scope=mine&sort=popular').data['results'][0]
        self.assertEqual(mine['parts'], [self.part.pk, self.part.pk])

    def test_outfits_atomic_and_pre_migration(self):
        from unittest.mock import patch
        root = '/api/v1/outfits/'
        bad = {'name': 'Incomplete', 'items': [{'custom_name': 'Hat'}, {'part': 999999}]}
        self.assertEqual(self.mine.post(root, bad, format='json').status_code, 400)
        self.assertFalse(m.Plan.objects.exists())
        self.assertFalse(m.PlanPart.objects.exists())
        plan = self.mine.post('/api/v1/plans/', {'name': 'New'}, format='json').data
        self.assertTrue(plan['is_public'])
        with patch('wiki.outfits.likes_ready', return_value=False):
            self.assertIsNone(self.guest.get(root).data['results'][0]['like_count'])
            res = self.mine.post(root + str(plan['id']) + '/react/', {'kind': 'like', 'active': True}, format='json')
            self.assertEqual(res.status_code, 400)

    def test_public_author_history_and_plans(self):
        root = f'/api/v1/users/{self.owner.pk}/'
        for status in ('approved', 'pending', 'withdrawn', 'rejected', 'conflict'):
            m.Revision.objects.create(author=self.owner, status=status, kind='part', target_id=self.part.pk,
                                      before={'name': 'old'}, data={'name': 'hidden'}, comment='private')
        m.Revision.objects.create(author=self.other, status='approved', kind='part', target_id=self.part.pk,
                                  before={}, data={})
        for client in (self.guest, self.mine):
            rows = client.get(root + 'edits/').data['results']
            self.assertEqual(len(rows), 1)
            self.assertEqual(set(rows[0]), {'id', 'action', 'kind', 'target_id', 'reviewed_at'})
            self.assertEqual(rows[0]['target_id'], self.part.pk)
            self.assertEqual(rows[0]['action'], 'edit')
        for owner, public in ((self.owner, True), (self.owner, False), (self.other, True)):
            m.Plan.objects.create(owner=owner, name='Test', is_public=public)
        url = f'/api/v1/outfits/?author={self.owner.pk}'
        for client in (self.guest, self.mine):
            self.assertEqual(client.get(url).data['count'], 1)
        self.assertEqual(self.mine.get(url + '&scope=mine').status_code, 400)

    def test_password_change_revokes_tickets(self):
        client = APIClient()
        root = '/api/v1/account/'
        credentials = {'email': 'profile@example.org', 'password': 'Winter-975-Flower!'}
        token = client.post(root + 'register/', credentials).data['token']
        client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
        data = {'current_password': 'wrong', 'new_password': 'Summer-938-Tree!'}
        self.assertEqual(client.post(root + 'password/', data).status_code, 400)
        data['current_password'] = credentials['password']
        self.assertEqual(client.post(root + 'password/', data).status_code, 200)
        self.assertEqual(client.get('/api/v1/me/').status_code, 401)
        credentials['password'] = data['new_password']
        self.assertEqual(client.post(root + 'login/', credentials).status_code, 200)

    def test_edit_public_profile_with_json_avatar(self):
        import base64
        url = '/api/v1/me/'
        public = f'/api/v1/users/{self.owner.pk}/'
        data = {'nickname': '星星', 'signature': '收藏小人偶', 'image_content': base64.b64encode(png()).decode()}
        self.assertIn(self.guest.patch(url, data, format='json').status_code, (401, 403))
        result = self.mine.patch(url, data, format='json')
        self.assertEqual(result.status_code, 200)
        avatar = result.data['image_url']
        self.assertEqual(self.guest.get(avatar).status_code, 200)
        self.assertEqual(self.guest.get(public).data, {'nickname': '星星', 'signature': '收藏小人偶',
                                                     'is_warehouse_public': False, 'user_id': self.owner.pk, 'image_url': avatar})
        for invalid in ({'image_content': '!'}, {'signature': 'a' * 301}, {'nickname': 'a' * 101}):
            self.assertEqual(self.mine.patch(url, invalid, format='json').status_code, 400)
        self.assertEqual(self.mine.get(url).data['image_url'], avatar)
        self.assertEqual(self.mine.patch(url, {'remove_image': True}, format='json').status_code, 200)
        self.assertIsNone(self.guest.get(public).data['image_url'])
        self.assertEqual(self.mine.get(url).data['nickname'], '星星')

    def test_warehouse_json_photo_is_owner_only(self):
        import base64
        root = '/api/v1/warehouse/'
        content = base64.b64encode(png()).decode()
        result = self.mine.post(root, {'target_type': 'custom', 'custom_name': 'A',
                                       'image_content': content}, format='json')
        self.assertEqual(result.status_code, 201)
        item = f"{root}{result.data['id']}/"
        preview = item + 'preview/'
        self.assertEqual(self.mine.get(preview).data['src'], 'data:image/png;base64,' + content)
        self.assertEqual(self.visitor.get(preview).status_code, 404)
        self.assertEqual(self.guest.get(result.data['image_url']).status_code, 404)
        self.assertEqual(self.mine.patch(item, {'image_content': 'bad!'}, format='json').status_code, 400)
        self.assertEqual(self.mine.patch(item, {'remove_image': True}, format='json').status_code, 200)
        self.assertEqual(self.mine.get(preview).status_code, 404)

    def test_warehouse_privacy_quantity_and_batch_dedup(self):
        root = '/api/v1/warehouse/'
        listing = f'/api/v1/users/{self.owner.pk}/warehouse/'
        res = self.mine.post(root, {'target_type': 'custom', 'custom_name': 'A', 'is_public': 'true',
                                   'upload': self.upload()}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        img = res.data['image_url']
        self.assertEqual(self.guest.get(img).status_code, 404)
        self.assertEqual(self.guest.get(listing).data['count'], 0)
        self.assertEqual(self.mine.patch('/api/v1/me/', {'is_warehouse_public': True}, format='json').status_code, 200)
        self.assertEqual(self.guest.get(listing).data['count'], 1)
        self.assertEqual(self.guest.get(img).content, png())
        self.mine.patch('/api/v1/me/', {'is_warehouse_public': False}, format='json')
        self.assertEqual(self.guest.get(img).status_code, 404)
        self.assertTrue(m.WarehouseItem.objects.get(pk=res.data['id']).is_public)
        project = m.Project.objects.create(name='P')
        doll = m.Doll.objects.create(project=project, name='D')
        m.ProjectPart.objects.create(project=project, part=self.part)
        m.DollPart.objects.create(doll=doll, part=self.part)
        for _ in range(2):
            res = self.mine.post(root + 'add/', {'target_type': 'project', 'target_id': project.pk, 'expand': True}, format='json')
            self.assertEqual(res.status_code, 201, res.data)
            self.assertEqual(len(res.data), 2)
        item = m.WarehouseItem.objects.get(target_type='part')
        self.assertEqual(item.quantity, 2)
        self.assertEqual(self.mine.post(root, {'target_type': 'part', 'target_id': self.part.pk,
                                              'status': 'owned', 'quantity': 3}, format='json').status_code, 201)
        merged = self.mine.patch(f'{root}{item.pk}/', {'status': 'owned'}, format='json')
        self.assertEqual(merged.status_code, 200, merged.data)
        self.assertEqual(merged.data['quantity'], 5)
        item = m.WarehouseItem.objects.get(target_type='part')
        m.Part.objects.filter(pk=self.part.pk).update(is_enabled=False)
        url = f'{root}{item.pk}/'
        self.assertFalse(self.mine.get(url).data['target_available'])
        self.assertEqual(self.mine.patch(url, {'quantity': 0}, format='json').status_code, 204)
        self.assertFalse(m.WarehouseItem.objects.filter(pk=item.pk).exists())

    def test_catalog_visibility_counts_tags_and_dimensions(self):
        project = m.Project.objects.create(name='P')
        m.Doll.objects.create(project=project, name='D')
        m.Doll.objects.create(project=project, name='Extra', is_extra=True)
        m.Doll.objects.create(project=project, name='Hidden', is_enabled=False)
        spec = m.EntitySpec.objects.create(target_type='project', target_id=project.pk)
        m.SpecMeasurement.objects.create(spec=spec, metric_code='chest', value_tenth_mm=1005)
        params = {'size': ['chest:95.5:105', 'waist:60:60']}
        self.assertEqual(self.guest.get('/api/v1/projects/', params).data['count'], 0)
        m.SpecMeasurement.objects.create(spec=spec, metric_code='waist', value_tenth_mm=600)
        self.assertEqual(self.guest.get('/api/v1/projects/', params).data['count'], 1)
        target = {'target_type': 'project', 'target_id': project.pk}
        for expected in (201, 200):
            self.assertEqual(self.mine.post('/api/v1/favorites/', target, format='json').status_code, expected)
        category = m.DictEntry.objects.get(dict_type=m.DictType.TAG, dict_code='size')
        tag = m.Tag.objects.create(target_type='project', category=category, name='Test')
        link = m.EntityTag.objects.create(tag=tag, **target)
        vote = f'/api/v1/entity-tags/{link.pk}/vote/'
        for value in (1, -1):
            self.assertEqual(self.mine.put(vote, {'value': value}, format='json').status_code, 200)
        detail = self.guest.get(f'/api/v1/projects/{project.pk}/').data
        self.assertEqual((detail['doll_count'], detail['extra_doll_count'], detail['favorite_count']), (1, 1, 1))
        self.assertEqual(detail['tags'][0]['supports'], 0)
        self.assertEqual(detail['spec']['measurements'], [
            {'metric_code': 'chest', 'value_mm': 100.5, 'note': ''},
            {'metric_code': 'waist', 'value_mm': 60, 'note': ''},
        ])
        self.assertEqual(self.mine.delete(vote).status_code, 204)
        with self.assertRaises(IntegrityError), transaction.atomic():
            m.WarehouseItem.objects.create(user=self.owner, target_type='custom', quantity=1)

    def test_admin_cannot_bypass_catalog_review(self):
        self.owner.is_staff = self.owner.is_superuser = True
        self.owner.save()
        self.client.force_login(self.owner)
        for model in (m.Brand, m.Project, m.Doll, m.Part, m.PartMeasurement, m.SpecMeasurement,
                      m.EntitySpec, m.SpecTerm, m.EntityTag, m.Revision):
            url = f'/admin/wiki/{model._meta.model_name}/add/'
            self.assertEqual(self.client.post(url, {}).status_code, 403)
        url = f'/admin/wiki/part/{self.part.pk}/change/'
        self.assertEqual(self.client.post(url, {'name': 'changed'}).status_code, 403)

    def test_favorite_counts_are_scoped_by_kind(self):
        doll = m.Doll.objects.create(pk=self.part.pk, name='D')
        fav = self.mine.post('/api/v1/favorites/', {'target_type': 'part', 'target_id': self.part.pk})
        self.assertEqual(self.guest.get('/api/v1/parts/').data['results'][0]['favorite_count'], 1)
        self.assertEqual(self.guest.get(f'/api/v1/dolls/{doll.pk}/').data['favorite_count'], 0)
        self.mine.delete(f"/api/v1/favorites/{fav.data['id']}/")
        self.assertEqual(self.guest.get(f'/api/v1/parts/{self.part.pk}/').data['favorite_count'], 0)

    def test_failed_private_upload_leaves_no_image(self):
        plan = m.Plan.objects.create(owner=self.owner, name='p')
        response = self.mine.post(f'/api/v1/plans/{plan.pk}/items/', {'part': self.part.pk, 'upload': self.upload()}, format='multipart')
        self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(m.Image.objects.exists())
