import base64
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command, CommandError
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from PIL import Image
from rest_framework.test import APIClient

from . import models as m, storage

PUBLIC = 'public, max-age=604800, immutable'
PRIVATE = 'private, no-store'


def sample(size=(256, 128)):
    stream = BytesIO()
    exif = Image.Exif()
    exif[274] = 6
    exif[315] = 'private author'
    Image.new('RGBA', size, (255, 0, 0, 99)).save(stream, 'PNG', exif=exif, icc_profile=b'profile')
    return stream.getvalue()


class ImageTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'objects'
        self.enterContext(self.settings(STATE_DIR=self.root.parent, USE_X_ACCEL=False))
        self.data = sample()
        self.image = storage.save_image(self.data, is_catalog=True)
        self.brand = m.Brand.objects.create(name='Brand', image=self.image)
        self.url = self.client.get(f'/api/v1/brands/{self.brand.pk}/').json()['image_url']
        self.original = self.root / self.image.key

    def variant(self, size):
        return self.root / storage.variant_key(self.image.sha256, size)

    def test_originals_versions_and_variants(self):
        self.assertEqual(self.url, f'/api/v1/images/brand/{self.brand.pk}/?v={storage.VARIANT_VERSION}-{self.image.sha256}')
        old = self.url.split('?')[0]
        for url in (self.url, old):
            response = self.client.get(url)
            self.assertEqual(response.content, self.data)
            self.assertEqual(response['Content-Type'], 'image/png')
            self.assertEqual(response['Cache-Control'], PRIVATE)
        self.assertEqual(self.client.get(old + '?size=128')['Cache-Control'], PRIVATE)
        self.assertFalse(self.variant(1920).exists())
        for size in (128, 384, 960, 1920):
            url = self.url + f'&size={size}'
            response = self.client.get(url)
            self.assertEqual(response['Cache-Control'], PUBLIC)
            self.assertEqual(response['Content-Type'], 'image/webp')
            self.assertEqual(response['X-Content-Type-Options'], 'nosniff')
            self.assertEqual(response.content, self.variant(size).read_bytes())
            with Image.open(BytesIO(response.content)) as photo:
                self.assertEqual(photo.format, 'WEBP')
                self.assertEqual(photo.size, (64, 128) if size == 128 else (128, 256))
                self.assertEqual(photo.getpixel((0, 0))[3], 99)
                self.assertFalse(photo.getexif())
                self.assertFalse(photo.info.keys() & {'icc_profile', 'xmp', 'exif'})
            head = self.client.head(url)
            self.assertEqual(head.content, b'')
            self.assertEqual(head['Content-Length'], str(len(response.content)))
            self.assertEqual(head['Cache-Control'], PUBLIC)
        self.assertEqual(self.original.read_bytes(), self.data)

    def test_versions_follow_content_and_algorithm_not_other_edits(self):
        def current():
            return self.client.get('/api/v1/brands/').json()['results'][0]['image_url']

        self.brand.name = 'Renamed'
        self.brand.save()
        self.assertEqual(current(), self.url)
        with patch.object(storage, 'VARIANT_VERSION', 'webp2'):
            self.assertNotEqual(current(), self.url)
            self.assertEqual(self.client.get(self.url + '&size=128').status_code, 404)
            self.assertEqual(self.client.get(current() + '&size=128').status_code, 200)
            self.assertTrue(self.variant(128).exists())
        self.brand.image = storage.save_image(sample((100, 50)), is_catalog=True)
        self.brand.save()
        self.assertNotEqual(current(), self.url)
        for suffix in ('', '&size=128'):
            self.assertEqual(self.client.get(self.url + suffix).status_code, 404)

    def test_invalid_requests_and_missing_files_never_cache(self):
        for query, status in [('size=', 400), ('size=127', 400), ('size=0128', 400), ('size=128&size=384', 400),
                              ('v=wrong&size=128', 404), ('v=', 404), ('v=wrong', 404)]:
            response = self.client.get(self.url + '&' + query)
            self.assertEqual(response.status_code, status)
            self.assertEqual(response['Cache-Control'], PRIVATE)
        self.original.unlink()
        for accel in (True, False):
            with self.settings(USE_X_ACCEL=accel):
                for suffix in ('', '&size=1920'):
                    response = self.client.get(self.url + suffix)
                    self.assertEqual(response.status_code, 404)
                    self.assertEqual(response['Cache-Control'], PRIVATE)
                    self.assertNotIn('X-Accel-Redirect', response)

    def test_catalog_list_detail_and_parent_visibility(self):
        project = m.Project.objects.create(name='Project', brand=self.brand, image=self.image)
        doll = m.Doll.objects.create(name='Doll', project=project, image=self.image)
        doll.detail_images.create(image=self.image)
        m.Part.objects.create(name='Part', image=self.image, brand=self.brand,
                              part_type=m.DictEntry.objects.filter(dict_type=m.DictType.PART).first())
        catalog = self.client.get('/api/v1/catalog/')
        self.assertEqual(catalog['Cache-Control'], PRIVATE)
        urls = []
        for row in catalog.json()['items']:
            kind = row['kind']
            result = self.client.get(f'/api/v1/{kind}s/').json()['results'][0]
            self.assertEqual(result['image_url'], row['image'])
            urls.append(row['image'])
        detail = self.client.get(f'/api/v1/dolls/{doll.pk}/').json()
        urls.append(detail['detail_images'][0]['image_url'])
        self.assertEqual(len(urls), 5)
        for url in urls:
            self.assertEqual(self.client.get(url + '&size=384')['Cache-Control'], PUBLIC)
        self.brand.is_enabled = False
        self.brand.save()
        for url in urls:
            response = self.client.get(url + '&size=384')
            self.assertEqual(response.status_code, 404)
            self.assertEqual(response['Cache-Control'], PRIVATE)

    def test_personal_images_and_authenticated_data_previews(self):
        user = get_user_model().objects.create_user('owner')
        owner = APIClient()
        owner.force_authenticate(user)
        image = storage.save_image(self.data)
        self.assertNotEqual(image, self.image)
        m.EditUpload.objects.create(owner=user, image=image)
        m.Profile.objects.create(user=user, avatar=image, is_warehouse_public=True)
        item = m.WarehouseItem.objects.create(user=user, target_type='custom', custom_name='Item',
                                              custom_image=image, is_public=True)
        plan = m.Plan.objects.create(owner=user, name='Plan', image=image, is_public=True)
        part = plan.items.create(custom_name='Custom', custom_image=image)
        outfit = f'/api/v1/outfits/{plan.pk}/'
        summary = self.client.get(outfit).json()
        urls = [summary['image_url'], summary['items'][0]['image_url'],
                self.client.get(f'/api/v1/users/{user.pk}/').json()['image_url'],
                self.client.get(f'/api/v1/users/{user.pk}/warehouse/').json()['results'][0]['image_url']]
        for url in urls:
            self.assertIn('?v=', url)
            response = self.client.get(url + '&size=128')
            self.assertEqual(response.content, self.variant(128).read_bytes())
            self.assertEqual(response['Cache-Control'], PRIVATE)
        plan.is_public = False
        plan.save()
        for url in urls[:2]:
            self.assertEqual(self.client.get(url + '&size=128').status_code, 404)
            self.assertEqual(owner.get(url + '&size=128')['Cache-Control'], PRIVATE)
        for url in (outfit + 'photo/?size=128', outfit + f'photo/?item={part.pk}&size=128',
                    f'/api/v1/warehouse/{item.pk}/preview/?size=128', f'/api/v1/edits/images/{image.pk}/?size=128'):
            response = owner.get(url)
            self.assertEqual(response['Cache-Control'], PRIVATE)
            self.assertEqual(response.json()['src'], 'data:image/webp;base64,' +
                             base64.b64encode(self.variant(128).read_bytes()).decode())
            self.assertEqual(owner.get(url + '&size=0').status_code, 400)
            denied = self.client.get(url)
            self.assertEqual(denied.status_code, 401)
            self.assertEqual(denied['Cache-Control'], PRIVATE)

    def test_accel_handoff_separates_cache_policy_even_for_identical_bytes(self):
        staff = get_user_model().objects.create_superuser('admin')
        self.client.force_login(staff)
        admin = reverse('admin:wiki_image_preview', args=[self.image.pk])
        key = storage.variant_key(self.image.sha256, 128)
        for suffix, status in (('?size=128', 200), ('?size=0', 400), ('?v=wrong', 404)):
            response = self.client.get(admin + suffix)
            self.assertEqual(response.status_code, status)
            self.assertEqual(response['Cache-Control'], PRIVATE)
        with self.settings(USE_X_ACCEL=True):
            for url, redirect, mime, file in (
                (self.url, '/_objects/' + self.image.key, 'image/png', self.original),
                (self.url + '&size=128', '/_public_variants/' + key.removeprefix('variants/'), 'image/webp', self.variant(128)),
                (self.url.split('?')[0] + '?size=128', '/_objects/' + key, 'image/webp', self.variant(128)),
                (admin + '?size=128', '/_objects/' + key, 'image/webp', self.variant(128)),
            ):
                response = self.client.get(url)
                self.assertEqual(response['X-Accel-Redirect'], redirect)
                self.assertEqual(response['Content-Type'], mime)
                self.assertEqual(response['Content-Length'], str(file.stat().st_size))
                self.assertEqual(response.content, b'')
                self.assertNotIn('Cache-Control', response)

    def test_webp_quality_tiers_and_resizing(self):
        photo = Image.new('RGB', (2000, 1000))
        with patch.object(Image.Image, 'save', autospec=True) as save:
            for size, quality in ((128, 80), (384, 82), (960, 85), (1920, 88)):
                storage.render_webp(photo, size)
                self.assertEqual(save.call_args.args[0].size, (size, size // 2))
                self.assertEqual(save.call_args.kwargs['quality'], quality)

    def test_prewarm_deferred_generation_and_backfill(self):
        self.assertTrue(all(self.variant(size).exists() for size in (128, 384, 960)))
        self.assertFalse(self.variant(1920).exists())
        storage.save_image(self.data)
        self.variant(128).unlink()
        with patch.object(storage, 'render_webp', wraps=storage.render_webp) as render:
            out = StringIO()
            call_command('generate_image_variants', '--sizes', '128', stdout=out)
            self.assertFalse(self.variant(1920).exists())
            call_command('generate_image_variants', stdout=out)
            call_command('generate_image_variants', stdout=out)
            self.assertEqual(render.call_count, 2)
        self.assertEqual(len(list(self.root.rglob('*.webp'))), 4)
        self.assertEqual(self.original.read_bytes(), self.data)
        self.assertEqual(m.Image.objects.count(), 2)
        self.variant(384).unlink()
        self.original.unlink()
        with self.assertRaises(CommandError):
            call_command('generate_image_variants', stdout=StringIO(), stderr=StringIO())

    def test_concurrent_generation_and_failed_publish(self):
        def generate(_):
            return storage.generate_variants(self.image.sha256, [1920])

        folder = self.variant(1920).parent
        files = set(folder.iterdir())
        with patch.object(storage.os, 'replace', side_effect=OSError), self.assertRaises(OSError):
            generate(None)
        self.assertEqual(set(folder.iterdir()), files)
        with ThreadPoolExecutor(max_workers=6) as pool:
            self.assertEqual(sum(pool.map(generate, range(12))), 1)
        with Image.open(self.variant(1920)) as photo:
            photo.load()
            self.assertEqual(photo.format, 'WEBP')

    def test_image_versions_do_not_add_per_row_queries(self):
        owner = get_user_model().objects.create_user('owner')
        plan = m.Plan.objects.create(owner=owner, name='Plan', image=self.image, is_public=True)
        doll = m.Doll.objects.create(name='Doll', image=self.image)

        def counts():
            result = []
            for url in ('catalog/', 'dolls/', f'dolls/{doll.pk}/', 'plans/', 'outfits/',
                        f'outfits/{plan.pk}/', f'plans/{plan.pk}/items/'):
                with CaptureQueriesContext(connection) as queries:
                    self.assertEqual(self.client.get('/api/v1/' + url).status_code, 200)
                result.append(len(queries))
            return result

        def add_rows():
            m.Doll.objects.create(name='Another', image=self.image)
            doll.detail_images.create(image=self.image)
            m.Plan.objects.create(owner=owner, name='Another', image=self.image, is_public=True)
            plan.items.create(custom_name='Another', custom_image=self.image)

        add_rows()
        before = counts()
        add_rows()
        self.assertEqual(counts(), before)
