from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from . import models as m
from .review_logic import prepare_review


class ReviewTests(TestCase):
    def setUp(self):
        users = get_user_model()
        self.admin = users.objects.create_superuser('admin', password='test-password')
        self.part_type = m.DictEntry.objects.get(dict_type=m.DictType.PART, dict_code='head')
        for pk, kind in [(4, 'rooted'), (123, 'face')]:
            m.Part.objects.create(pk=pk, name='雪见', part_type=self.part_type)
            m.LegacyRecord.objects.create(old_id=pk, table='catalog_v2_part',
                payload={'name': '雪见', 'kind': kind, 'series': '标签未定义', 'details': {}})
        self.assertEqual(prepare_review(), (1, 2))
        self.case = m.ReviewCase.objects.get()
        self.url = reverse('review-detail', args=[self.case.pk])
        self.rows = list(self.case.rows.order_by('part_id'))

    def test_queue_is_private_and_review_only_publishes_selected_rows(self):
        self.assertEqual(self.client.get(self.url).status_code, 302)
        self.assertEqual(self.client.get('/api/v1/parts/').json()['count'], 0)
        self.client.force_login(self.admin)
        self.assertContains(self.client.get('/review/?q=123'), '雪见')
        first, second = self.rows
        form = {'new_doll': '雪见', f'r{first.pk}-decision': 'doll', f'r{first.pk}-name': '雪见植发头',
                f'r{first.pk}-part_type': str(self.part_type.pk), f'r{second.pk}-decision': 'pending'}
        self.assertContains(self.client.post(self.url, {**form, 'stage': 'commit'}), '重新预览')
        result = self.client.post(self.url, {**form, 'stage': 'preview'})
        self.assertContains(result, '入库预览')
        self.assertFalse(m.Doll.objects.exists())
        confirmation = {**form, 'stage': 'commit', 'preview_token': result.context['preview_token']}
        self.assertContains(self.client.post(self.url, {**confirmation, 'new_doll': '其他'}), '重新预览')
        self.assertRedirects(self.client.post(self.url, confirmation), self.url)
        self.assertEqual(m.Doll.objects.get().name, '雪见')
        self.assertEqual(m.DollPart.objects.get().part_id, first.part_id)
        self.assertEqual(m.ReviewCommit.objects.count(), 1)
        self.assertEqual(self.client.get('/api/v1/parts/').json()['count'], 1)
        self.assertEqual(m.ReviewRow.objects.get(pk=second.pk).decision, 'pending')
        self.assertContains(self.client.post(self.url, confirmation), '已由其他操作确认')
        self.assertEqual(m.Doll.objects.count(), 1)
