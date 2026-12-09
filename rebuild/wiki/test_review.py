from io import BytesIO

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from PIL import Image as PilImage

from . import models as m
from .review_logic import prepare_review


class ReviewTests(TestCase):
    def setUp(self):
        users = get_user_model()
        self.admin = users.objects.create_superuser('admin', password='test-password')
        self.part_type = m.DictEntry.objects.get(dict_type=m.DictType.PART, dict_code='head')
        self.body_type = m.DictEntry.objects.get(dict_type=m.DictType.PART, dict_code='body')
        for pk, kind in [(4, 'rooted'), (123, 'face')]:
            m.Part.objects.create(pk=pk, name='雪见', part_type=self.part_type)
            m.LegacyRecord.objects.create(old_id=pk, table='catalog_v2_part',
                payload={'name': '雪见', 'kind': kind, 'series': '标签未定义', 'details': {}})
        m.Part.objects.create(pk=5, name='妮崽1.5-甜蜜幻想', part_type=self.body_type)
        m.LegacyRecord.objects.create(
            old_id=5, table='catalog_v2_part',
            payload={'name': '', 'kind': 'body', 'series': '妮崽1.5-甜蜜幻想', 'details': {'size': '十二分', 'metrics': {'chest': 7.1}}},
        )
        m.PartMeasurement.objects.create(part_id=5, metric_code='chest', value_tenth_mm=715)
        self.assertEqual(prepare_review(), (2, 3))
        self.case = m.ReviewCase.objects.get(source_key='name:雪见')
        self.proj_case = m.ReviewCase.objects.get(source_key='series:妮崽1.5-甜蜜幻想')
        self.url = reverse('review-detail', args=[self.case.pk])
        self.proj_url = reverse('review-detail', args=[self.proj_case.pk])
        self.rows = list(self.case.rows.order_by('part_id'))

    def test_queue_is_private_and_review_only_publishes_selected_rows(self):
        self.assertEqual(self.client.get(self.url).status_code, 302)
        self.assertEqual(self.client.get('/api/v1/parts/').json()['count'], 0)
        self.client.force_login(self.admin)
        self.assertContains(self.client.get('/review/?q=123'), '雪见')
        first, second = self.rows
        form = {'new_project': '系列S', 'new_doll': '雪见', f'r{first.pk}-decision': 'part', f'r{first.pk}-name': '雪见植发头',
                f'r{first.pk}-part_type': str(self.part_type.pk), f'r{second.pk}-decision': 'pending'}
        self.assertContains(self.client.post(self.url, {**form, 'stage': 'commit'}), '重新预览')
        result = self.client.post(self.url, {**form, 'stage': 'preview'})
        self.assertContains(result, '确认即将入库的改动')
        self.assertFalse(m.Doll.objects.exists())
        confirmation = {**form, 'stage': 'commit', 'preview_token': result.context['preview_token']}
        self.assertContains(self.client.post(self.url, {**confirmation, 'new_doll': '其他'}), '重新预览')
        self.assertRedirects(self.client.post(self.url, confirmation), self.url)
        self.assertEqual(m.Doll.objects.get().name, '雪见')
        self.assertEqual(m.DollPart.objects.get().part_id, first.part_id)
        self.assertEqual(m.ProjectPart.objects.get().part_id, first.part_id)
        self.assertEqual(m.ReviewCommit.objects.count(), 1)
        self.assertEqual(self.client.get('/api/v1/parts/').json()['count'], 1)
        self.assertEqual(m.ReviewRow.objects.get(pk=second.pk).decision, 'pending')
        self.assertContains(self.client.post(self.url, confirmation), '已由其他操作确认')
        self.assertEqual(m.Doll.objects.count(), 1)

    def test_convert_legacy_row_to_brand_and_project_with_specs_and_measurements(self):
        self.client.force_login(self.admin)
        row = self.proj_case.rows.get()
        # 1. 验证旧数据里的“十二分”自动映射到体型字典，不再放入额外参数
        page = self.client.get(self.proj_url)
        ctx_row = page.context['entries'][0][2]
        body_group = next(g for g in ctx_row['dict_groups'] if g['attr_type'] == 'body_type')
        self.assertTrue(any(t['code'] == 'std12' and t['checked'] for t in body_group['terms']))
        self.assertFalse(any(t['code'] == 'pending' and t['checked'] for t in body_group['terms']))
        joint_group = next(g for g in ctx_row['dict_groups'] if g['attr_type'] == 'joint')
        self.assertTrue(any(t['code'] == 'pending' and t['checked'] for t in joint_group['terms']))
        self.assertFalse(any(ep['label'] == '尺寸分类' for ep in ctx_row['extra_params']))

        # 校验小数与整数尺寸回显格式（715 -> 71.5）
        self.assertEqual(next(r['value_mm'] for r in ctx_row['metric_rows'] if r['code'] == 'chest'), '71.5')
        # 校验头发材质包含「建模头」
        hair_mat_group = next(g for g in ctx_row['dict_groups'] if g['attr_type'] == 'hair_material')
        self.assertTrue(any(t['code'] == 'sculpted' and t['name'] == '建模头' for t in hair_mat_group['terms']))

        joint_bjd = m.DictEntry.objects.get(dict_type=m.DictType.JOINT, dict_code='bjd')
        form = {
            'new_brand': 'SIMONTOYS',
            'new_project': '甜蜜幻想',
            'rationale': '品牌SIMONTOYS旗下企划',
            f'r{row.pk}-decision': 'as_project',
            f'r{row.pk}-open_eyes': 'no',
            f'r{row.pk}-term_joint': [str(joint_bjd.pk)],
            f'r{row.pk}-m_chest': '71.5',
            f'r{row.pk}-mn_chest': '旧数据：7.15 cm',
            f'r{row.pk}-m_height_without_head': '100',
        }
        preview = self.client.post(self.proj_url, {**form, 'stage': 'preview'})
        self.assertContains(preview, '新建品牌')
        self.assertContains(preview, '甜蜜幻想')
        commit = self.client.post(self.proj_url, {**form, 'stage': 'commit', 'preview_token': preview.context['preview_token']})
        self.assertRedirects(commit, self.proj_url)

        brand = m.Brand.objects.get(name='SIMONTOYS')
        project = m.Project.objects.get(name='甜蜜幻想', brand=brand)
        self.assertTrue(brand.is_enabled and project.is_enabled)
        self.assertFalse(m.Part.objects.get(pk=5).is_enabled)
        spec = m.EntitySpec.objects.get(target_type='project', target_id=project.pk)
        self.assertEqual(spec.open_eyes, m.SpecStatus.NO)
        self.assertTrue(m.SpecTerm.objects.filter(spec=spec, attr_type='joint', term=joint_bjd).exists())
        self.assertEqual(m.SpecMeasurement.objects.get(spec=spec, metric_code='chest').value_tenth_mm, 715)
        self.assertEqual(m.SpecMeasurement.objects.get(spec=spec, metric_code='height_without_head').value_tenth_mm, 1000)
        self.assertEqual(self.client.get('/api/v1/projects/').json()['count'], 1)
        self.assertEqual(self.client.get('/api/v1/parts/').json()['count'], 0)

    def test_convert_legacy_row_to_doll_with_extra_flags_and_measurements(self):
        self.client.force_login(self.admin)
        # 先通过独立标签库新增分类与标签，再在录入页为人偶选用并设为推荐
        tags_url = reverse('review-tags')
        self.assertEqual(self.client.post(tags_url, {'action': 'add_category', 'cat_name': '测试分类', 'cat_code': 'test_cat'}).status_code, 200)
        test_cat = m.DictEntry.objects.get(dict_type=m.DictType.TAG, dict_code='test_cat')
        self.assertEqual(self.client.post(tags_url, {'action': 'add_tag', 'tag_name': '双马尾测试', 'tag_category': str(test_cat.pk), 'target_type': 'doll'}).status_code, 200)
        doll_tag = m.Tag.objects.get(target_type='doll', category=test_cat, name='双马尾测试')
        roma_tag = m.Tag.objects.get(target_type='doll', name='罗马卷')

        first, second = self.rows
        form = {
            'new_project': '系列A',
            'new_doll': '雪见限定款',
            'doll_description': '限定配色版',
            'doll_is_extra': 'on',
            'doll_extra_type': '隐藏款',
            'doll_is_secret': 'true',
            'doll_is_carded': 'false',
            'doll_tags': [str(roma_tag.pk)],
            'doll_rec_tags': [str(roma_tag.pk), str(doll_tag.pk)],
            f'r{first.pk}-decision': 'as_doll',
            f'r{first.pk}-rooted_hair': 'yes',
            f'r{first.pk}-m_head_circumference': '115',
            f'r{first.pk}-mn_head_circumference': '11.5cm',
            f'r{second.pk}-decision': 'pending',
        }
        preview = self.client.post(self.url, {**form, 'stage': 'preview'})
        self.assertContains(preview, '确认即将入库的改动')
        self.assertContains(preview, '雪见限定款')
        commit = self.client.post(self.url, {**form, 'stage': 'commit', 'preview_token': preview.context['preview_token']})
        self.assertRedirects(commit, self.url)

        doll = m.Doll.objects.get(name='雪见限定款')
        self.assertTrue(doll.is_enabled)
        self.assertTrue(doll.is_extra)
        self.assertEqual(doll.extra_type, '隐藏款')
        self.assertTrue(doll.is_secret)
        self.assertFalse(doll.is_carded)
        self.assertFalse(m.Part.objects.get(pk=first.part_id).is_enabled)
        spec = m.EntitySpec.objects.get(target_type='doll', target_id=doll.pk)
        self.assertEqual(spec.rooted_hair, m.SpecStatus.YES)
        self.assertEqual(m.SpecMeasurement.objects.get(spec=spec, metric_code='head_circumference').value_tenth_mm, 1150)
        self.assertTrue(m.EntityTag.objects.get(target_type='doll', target_id=doll.pk, tag=roma_tag).is_recommended)
        self.assertTrue(m.EntityTag.objects.get(target_type='doll', target_id=doll.pk, tag=doll_tag).is_recommended)

    def test_auto_na_rules_context_exposed_on_detail_page(self):
        import json
        self.client.force_login(self.admin)
        page = self.client.get(self.url)
        rules = json.loads(page.context['auto_na_rules_json'])
        pt_codes = json.loads(page.context['part_type_codes_json'])
        self.assertIn('hair_color', rules['as_project']['attrs'])
        self.assertEqual(rules['as_doll'], {'bools': [], 'attrs': []})
        self.assertIn('open_eyes', rules['part_by_type']['body']['bools'])
        self.assertEqual(pt_codes[str(self.part_type.pk)], 'head')
