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
        res = client.post('/api/v1/plans/', {'name': 'Secret', 'upload': self.upload()}, format='multipart')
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
        self.assertEqual(detail['tags'][0]['score'], -1)
        self.assertEqual(detail['spec']['measurements'], [
            {'metric_code': 'chest', 'value_mm': 100.5, 'note': ''},
            {'metric_code': 'waist', 'value_mm': 60, 'note': ''},
        ])
        self.assertEqual(self.mine.delete(vote).status_code, 204)
        with self.assertRaises(IntegrityError), transaction.atomic():
            m.WarehouseItem.objects.create(user=self.owner, target_type='custom', quantity=1)

    def test_measurement_admin_uses_mm(self):
        self.owner.is_staff = self.owner.is_superuser = True
        self.owner.save()
        self.client.force_login(self.owner)
        spec = m.EntitySpec.objects.create(target_type='doll', target_id=m.Doll.objects.create(name='D').pk)
        for model, parent in [(m.PartMeasurement, {'part': self.part.pk}), (m.SpecMeasurement, {'spec': spec.pk})]:
            root = f'/admin/wiki/{model._meta.model_name}/'
            data = {**parent, 'metric_code': 'waist', 'value_mm': '12.3'}
            self.assertEqual(self.client.post(root + 'add/', data).status_code, 302)
            obj = model.objects.get()
            self.assertEqual(obj.value_tenth_mm, 123)
            url = f'{root}{obj.pk}/change/'
            form = self.client.get(url).context['adminform'].form
            self.assertNotIn('value_tenth_mm', form.fields)
            self.assertEqual(form.initial['value_mm'], '12.3')
            for value in ['1.23', '-1', '214748364.8']:
                invalid = self.client.post(url, {**data, 'value_mm': value})
                self.assertIn('value_mm', invalid.context['adminform'].form.errors)
            self.assertEqual(self.client.post(url, {**data, 'value_mm': '15'}).status_code, 302)
            obj.refresh_from_db()
            self.assertEqual(obj.value_tenth_mm, 150)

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
