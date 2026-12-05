from io import BytesIO, StringIO
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import IntegrityError, transaction
from django.test import TestCase
from PIL import Image
from rest_framework.test import APIClient

from .models import Doll, DollPart, LegacyMapping, Part, PartImage, Plan, PlanItem, Project, Review


class CatalogImportTests(TestCase):
    def test_repeat_and_conflict(self):
        output = StringIO()
        call_command('import_catalog', stdout=output)
        call_command('import_catalog', stdout=output)
        self.assertIn('218 created, 0 unchanged', output.getvalue())
        self.assertIn('0 created, 218 unchanged', output.getvalue())
        self.assertEqual(Part.objects.count(), 218)
        self.assertEqual(PartImage.objects.count(), 12)
        self.assertEqual(Project.objects.count(), 4)
        self.assertEqual(Part.objects.filter(review=Review.LINKED).count(), 6)
        image = PartImage.objects.get(part__legacy_mappings__key='rooted-2')
        response = self.client.get(f'/api/v2/catalog/{image.part_id}/image/')
        self.assertEqual(response.content, bytes(image.data))
        self.assertEqual(response['Content-Type'], 'image/png')
        self.assertEqual(self.client.get(f'/api/v2/catalog/{uuid4()}/image/').status_code, 404)
        alias = LegacyMapping.objects.get(source='old_site', key='series-body')
        self.assertEqual(alias.part_id, LegacyMapping.objects.get(source='old_site', key='body-2').part_id)
        Part.objects.filter(pk=alias.part_id).update(name='管理员编辑')
        Project.objects.filter(bootstrap_key='uf-band').update(name='管理员改企划')
        PartImage.objects.filter(pk=image.pk).update(data=b'replacement')
        call_command('import_catalog', stdout=output)
        self.assertEqual(Part.objects.get(pk=alias.part_id).name, '管理员编辑')
        self.assertEqual(Project.objects.get(bootstrap_key='uf-band').name, '管理员改企划')
        self.assertEqual(bytes(PartImage.objects.get(pk=image.pk).data), b'replacement')
        LegacyMapping.objects.filter(pk=alias.pk).delete()
        with self.assertRaises(CommandError):
            call_command('import_catalog', stderr=StringIO())
        self.assertFalse(LegacyMapping.objects.filter(key='series-body').exists())


class WebTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        user = get_user_model()
        cls.alice = user.objects.create_user('alice', password='a password for alice')
        cls.bob = user.objects.create_user('bob', password='a password for bob')
        cls.admin = user.objects.create_superuser('admin', password='a password for admin')
        cls.body = Part.objects.create(kind='body', series='企划', details={'metrics': {'height': 15}})
        cls.head = Part.objects.create(kind='rooted', series='企划', name='植发头')
        cls.face = Part.objects.create(kind='face', series='企划', name='面妆', details={'type':'印妆','eye':'蓝色'})

    def sign_in(self, username):
        client = APIClient(enforce_csrf_checks=True)
        token = client.get('/api/v2/me/').json()['csrf_token']
        login = '/api/v2/login/'
        credentials = {'username':username, 'password':f'a password for {username}'}
        self.assertEqual(client.post(login, credentials, format='json').status_code, 403)
        response = client.post(login, credentials, format='json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertNotEqual(token, response.json()['csrf_token'])
        client.credentials(HTTP_X_CSRFTOKEN=response.json()['csrf_token'])
        return client

    def test_plans_isolated_and_persist_across_sessions(self):
        url = '/api/v2/plans/'
        self.assertEqual(APIClient().get(url).status_code, 403)
        alice = self.sign_in('alice')
        alice.credentials()
        self.assertEqual(alice.post(url, {'name':'无令牌'}, format='json').status_code, 403)
        alice.credentials(HTTP_X_CSRFTOKEN=alice.get('/api/v2/me/').json()['csrf_token'])
        items = [{'slot':slot, 'part':part.pk, 'position':0} for slot, part in
                 [('body',self.body), ('face',self.face), ('head',self.head)]]
        response = alice.post(url, {'name':'搭配', 'items':items, 'owner':self.bob.id}, format='json')
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['items'], items)
        detail = f"{url}{response.json()['id']}/"
        self.assertEqual(alice.post(url, {'name':'另一方案'}, format='json').status_code, 201)
        self.assertEqual(alice.patch(detail, {'body':self.head.id}, format='json').status_code, 400)
        for slot, part, position in [('body',self.head.id,0), ('body',str(self.body.id),0),
                                     ('body',self.body.id,1), ('eye',self.face.id,0),
                                     ('accessory',self.body.id,0)]:
            self.assertEqual(alice.patch(detail, {'items':[{'slot':slot,'part':part,'position':position}]},
                                        format='json').status_code, 400)
        self.assertEqual(alice.patch(detail, {'items':[{'slot':'body'}]}, format='json').status_code, 400)
        self.assertEqual(alice.patch(detail, {'items':[items[0],items[0]]}, format='json').status_code, 400)
        bob = self.sign_in('bob')
        self.assertEqual(bob.get(url).json(), [])
        for response in (bob.get(detail), bob.patch(detail, {'name':'不能编辑'}, format='json'), bob.delete(detail)):
            self.assertEqual(response.status_code, 404)
        self.assertEqual(alice.post('/api/v2/logout/', {}, format='json').status_code, 200)
        self.assertIsNone(alice.get('/api/v2/me/').json()['user'])
        reader = self.sign_in('alice')
        self.assertEqual(len(reader.get(url).json()), 2)
        updated = reader.patch(detail, {'name':'已修改'}, format='json').json()
        self.assertEqual(updated['name'], '已修改')
        self.assertEqual(updated['items'], items)
        self.assertEqual(reader.patch(detail, {'items':items[:1]}, format='json').json()['items'], items[:1])
        self.assertEqual(reader.get(detail).json()['items'], items[:1])
        self.assertEqual(reader.delete(detail).status_code, 204)
        self.assertEqual(reader.get(detail).status_code, 404)

    def test_catalog_read_and_permissions(self):
        url = '/api/v2/catalog/'
        response = self.client.get(url + '?kind=body')
        self.assertEqual([row['id'] for row in response.json()], [self.body.id])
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
        admin = self.sign_in('admin')
        url = '/admin/catalog/part/add/'
        fields = {'kind':'rooted','series':'上传企划','name':'新款','review':'independent','details':'{"color":["蓝色"]}'}
        for contents in [b'<html>not an image</html>', b'x' * (5*1024*1024 + 1)]:
            result = admin.post(url, {**fields, 'photo':SimpleUploadedFile('fake.jpg', contents)})
            self.assertEqual(result.status_code, 200)
            self.assertFalse(Part.objects.filter(name='新款').exists())
        image = BytesIO()
        Image.new('RGBA', (48, 40)).save(image, format='PNG')
        response = admin.post(url, {**fields, 'photo':SimpleUploadedFile('untrusted.png', image.getvalue())})
        self.assertEqual(response.status_code, 302, response.content[:200])
        part = Part.objects.get(name='新款')
        stored = PartImage.objects.get(part=part)
        with Image.open(BytesIO(stored.data)) as output:
            self.assertEqual(output.format, 'JPEG')
            self.assertEqual(output.getpixel((0, 0)), (255, 255, 255))
        detail = f'/api/v2/catalog/{part.id}/'
        image_url = self.client.get(detail).json()['image_url']
        response = self.client.get(image_url)
        self.assertEqual(response.content, bytes(stored.data))
        self.assertEqual(response['Content-Type'], 'image/jpeg')
        self.assertEqual(admin.post(f'/admin/catalog/part/{part.id}/change/', {**fields, 'clear_photo':'on'}).status_code, 302)
        self.assertIsNone(self.client.get(detail).json()['image_url'])
        self.assertEqual(self.client.get(image_url).status_code, 404)

    def test_shared_stock_and_database_slot_constraints(self):
        project = Project.objects.create(name='企划无品牌')
        a = Doll.objects.create(name='甲')
        b = Doll.objects.create(name='乙', project=project)
        for doll in (a,b):
            DollPart.objects.create(doll=doll, part=self.body, slot='body')
        self.assertEqual(self.body.dolls.count(), 2)
        self.assertEqual(self.client.get(f'/api/v2/dolls/{b.pk}/').json()['stock_items'][0]['part'], self.body.pk)
        self.assertIsNone(self.body.source_project_id)
        plan = Plan.objects.create(owner=self.alice, name='测试')
        PlanItem.objects.create(plan=plan, part=self.body, slot='body')
        # Cardinality reserved for the future; new accessory submissions are blocked in the API.
        for position in (0,1):
            PlanItem.objects.create(plan=plan, part=self.head, slot='accessory', position=position)
        for slot, position in [('body',0), ('body',1), ('accessory',1), ('unknown',0)]:
            with self.assertRaises(IntegrityError), transaction.atomic():
                PlanItem.objects.create(plan=plan, part=self.body, slot=slot, position=position)
        with self.assertRaises(IntegrityError), transaction.atomic():
            DollPart.objects.create(doll=a, part=self.body, slot='body', position=1)
