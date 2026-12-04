from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from .models import LegacyMapping, Part


class CatalogImportTests(TestCase):
    def test_repeat_and_conflict(self):
        output = StringIO()
        call_command('import_catalog', stdout=output)
        call_command('import_catalog', stdout=output)
        self.assertIn('218 created, 0 unchanged', output.getvalue())
        self.assertIn('0 created, 218 unchanged', output.getvalue())
        self.assertEqual(Part.objects.count(), 218)
        alias = LegacyMapping.objects.get(pk='series-body')
        self.assertEqual(alias.part_id, LegacyMapping.objects.get(pk='body-2').part_id)
        Part.objects.filter(pk=alias.part_id).update(name='管理员编辑')
        with self.assertRaises(CommandError):
            call_command('import_catalog', stderr=StringIO())
        self.assertEqual(Part.objects.get(pk=alias.part_id).name, '管理员编辑')
        LegacyMapping.objects.filter(pk='series-body').delete()
        with self.assertRaises(CommandError):
            call_command('import_catalog', stderr=StringIO())
        self.assertFalse(LegacyMapping.objects.filter(pk='series-body').exists())


class WebTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        user = get_user_model()
        cls.alice = user.objects.create_user('alice', password='a password for alice')
        cls.bob = user.objects.create_user('bob', password='a password for bob')
        cls.admin = user.objects.create_superuser('admin', password='a password for admin')
        cls.body = Part.objects.create(kind='body', series='企划', details={'metrics':{'height':15}})
        cls.head = Part.objects.create(kind='rooted', series='企划', name='植发头')
        cls.face = Part.objects.create(kind='face', series='企划', name='面妆', details={'type':'印妆','eye':'蓝色'})

    def sign_in(self, username):
        client = APIClient(enforce_csrf_checks=True)
        token = client.get('/api/v1/me/').json()['csrf_token']
        login = '/api/v1/login/'
        credentials = {'username':username, 'password':f'a password for {username}'}
        self.assertEqual(client.post(login, credentials, format='json').status_code, 403)
        response = client.post(login, credentials, format='json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertNotEqual(token, response.json()['csrf_token'])
        client.credentials(HTTP_X_CSRFTOKEN=response.json()['csrf_token'])
        return client

    def test_plans_isolated_and_persist_across_sessions(self):
        url = '/api/v1/plans/'
        guest = APIClient()
        self.assertEqual(guest.get(url).status_code, 403)
        alice = self.sign_in('alice')
        alice.credentials()
        self.assertEqual(alice.post(url, {'name':'无令牌'}, format='json').status_code, 403)
        alice.credentials(HTTP_X_CSRFTOKEN=alice.get('/api/v1/me/').json()['csrf_token'])
        response = alice.post(url, {'name':'搭配', 'body':self.body.id, 'head':self.head.id, 'face':self.face.id,
                                    'owner':self.bob.id}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        detail = url + response.json()['id'] + '/'
        self.assertEqual(alice.post(url, {'name':'另一方案'}, format='json').status_code, 201)
        self.assertEqual(alice.patch(detail, {'body':self.head.id}, format='json').status_code, 400)
        self.assertEqual(alice.patch(detail, {'body':'not-a-uuid'}, format='json').status_code, 400)
        self.assertEqual(alice.patch(detail, {'eye':self.face.id}, format='json').status_code, 400)
        bob = self.sign_in('bob')
        self.assertEqual(bob.get(url).json(), [])
        for response in (bob.get(detail), bob.patch(detail, {'name':'不能编辑'}, format='json'), bob.delete(detail)):
            self.assertEqual(response.status_code, 404)
        self.assertEqual(alice.post('/api/v1/logout/', {}, format='json').status_code, 200)
        self.assertIsNone(alice.get('/api/v1/me/').json()['user'])
        new_browser = self.sign_in('alice')
        self.assertEqual(len(new_browser.get(url).json()), 2)
        self.assertEqual(new_browser.get(detail).json()['name'], '搭配')
        self.assertEqual(new_browser.patch(detail, {'name':'已修改'}, format='json').json()['name'], '已修改')
        self.assertEqual(new_browser.delete(detail).status_code, 204)
        self.assertEqual(new_browser.get(detail).status_code, 404)

    def test_catalog_read_and_permissions(self):
        url = '/api/v1/catalog/'
        response = self.client.get(url + '?kind=body')
        self.assertEqual([row['id'] for row in response.json()], [str(self.body.id)])
        self.assertEqual(self.client.get(url + '?kind=oops').status_code, 400)
        self.assertEqual(self.client.get(url + str(uuid4()) + '/').status_code, 404)
        alice = self.sign_in('alice')
        self.assertEqual(alice.post(url, {'series':'禁止'}, format='json').status_code, 405)
        self.assertEqual(alice.post('/admin/catalog/part/add/', {'series':'禁止'}).status_code, 302)
        self.alice.is_staff = True
        self.alice.save()
        self.assertEqual(alice.post('/admin/catalog/part/add/', {'series':'禁止'}).status_code, 403)
        self.assertEqual(alice.post(f'/admin/catalog/part/{self.body.id}/change/', {'series':'禁止'}).status_code, 403)
        self.assertFalse(Part.objects.filter(series='禁止').exists())

    def test_admin_upload_content_and_size(self):
        with TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            admin = self.sign_in('admin')
            url = '/admin/catalog/part/add/'
            fields = {'kind':'rooted','series':'上传企划','name':'新款','details':'{"color":["蓝色"]}'}
            for contents in [b'<html>not an image</html>', b'x' * (5*1024*1024 + 1)]:
                result = admin.post(url, {**fields, 'photo':SimpleUploadedFile('fake.jpg', contents)})
                self.assertEqual(result.status_code, 200)
                self.assertFalse(Part.objects.filter(name='新款').exists())
            image = BytesIO()
            Image.new('RGBA', (48, 40)).save(image, format='PNG')
            response = admin.post(url, {**fields, 'photo':SimpleUploadedFile('untrusted.png', image.getvalue())})
            self.assertEqual(response.status_code, 302, response.content[:200])
            part = Part.objects.get(name='新款')
            self.assertRegex(part.photo.name, r'^parts/[0-9a-f]{32}.jpg$')
            with Image.open(Path(media) / part.photo.name) as output:
                self.assertEqual(output.format, 'JPEG')
                self.assertEqual(output.getpixel((0, 0)), (255, 255, 255))
            self.assertEqual(self.client.get(f'/api/v1/catalog/{part.id}/').json()['image_url'], part.photo.url)
