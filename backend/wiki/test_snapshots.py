from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.core.management.base import CommandError
from django.test import TestCase
from django.urls import reverse

from . import models as m, snapshots
from .storage import save_image
from .tests import png


class SnapshotTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root / 'snapshot'
        override = self.settings(STATE_DIR=self.root, USE_X_ACCEL=False)
        override.enable()
        self.addCleanup(override.disable)

    def test_private_rows_excluded_and_unlinked_preview_restricted(self):
        user = get_user_model().objects.create_superuser(username='private-account')
        private = save_image(png())
        m.Plan.objects.create(owner=user, image=private, name='private-plan')
        image = save_image(png(), is_catalog=True)
        snapshots.export_catalog(self.folder)
        data = (self.folder / 'catalog.json').read_text(encoding='utf8')
        self.assertNotIn('private-account', data)
        self.assertNotIn('private-plan', data)
        self.assertEqual(data.count(image.sha256), 2)  # object key and digest
        url = reverse('admin:wiki_image_preview', args=[image.pk])
        self.assertEqual(self.client.get(url).status_code, 302)
        self.client.force_login(user)
        self.assertEqual(self.client.get(url).content, png())
        self.assertEqual(self.client.get(reverse('admin:wiki_image_preview', args=[private.pk])).status_code, 404)

    def test_roundtrip_and_refuse_overwrite(self):
        brand = m.Brand.objects.create(name='Example')
        snapshots.export_catalog(self.folder)
        with self.assertRaises(CommandError):
            snapshots.import_catalog(self.folder)
        m.Brand.objects.all().delete()
        snapshots.import_catalog(self.folder)
        self.assertEqual(m.Brand.objects.get(pk=brand.pk).name, brand.name)

    def test_tag_presets_do_not_override_newer_snapshots(self):
        tags = m.Tag.objects.filter(category__dict_code='hair')
        for kind in ['part', 'doll']:
            self.assertEqual(tags.filter(target_type=kind).count(), 17)
        snapshots.export_catalog(self.folder)
        tag = tags.first()
        tag.name = '自定义发型'
        tag.save()
        with self.assertRaises(CommandError):
            snapshots.import_catalog(self.folder)
        self.assertTrue(tags.filter(name=tag.name).exists())

    def test_tamper_fails_before_import(self):
        snapshots.export_catalog(self.folder)
        (self.folder / 'catalog.json').write_bytes(b'{}')
        with self.assertRaises(CommandError):
            snapshots.import_catalog(self.folder)
        self.assertEqual(m.DictEntry.objects.count(), 72)
