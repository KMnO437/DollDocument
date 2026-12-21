from django.test import TestCase
from . import models as m


class PublicIndex(TestCase):
    def setUp(self):
        self.project = m.Project.objects.create(name='一期')
        self.doll = m.Doll.objects.create(name='人偶', project=self.project)
        self.part = m.Part.objects.create(name='部件', part_type=m.DictEntry.objects.filter(dict_type=m.DictType.PART).first())
        m.DollPart.objects.create(doll=self.doll, part=self.part)
        spec = m.EntitySpec.objects.create(target_type='project', target_id=self.project.pk, makeup='yes')
        m.SpecMeasurement.objects.create(spec=spec, metric_code='waist', value_tenth_mm=211)

    def index(self):
        response = self.client.get('/api/v1/catalog/')
        self.assertEqual(response.status_code, 200)
        return {x['key']: x for x in response.json()['items']}

    def test_sources_zero_and_explicit_no(self):
        m.EntitySpec.objects.create(target_type='doll', target_id=self.doll.pk, makeup='no')
        row = self.index()[f'part/{self.part.pk}']
        self.assertEqual(row['fields'], {'waist': 21.1, 'makeup': '否'})
        self.assertEqual(row['sources']['waist'], f'project/{self.project.pk}')
        self.assertEqual(row['sources']['makeup'], f'doll/{self.doll.pk}')
        m.PartMeasurement.objects.create(part=self.part, metric_code='waist', value_tenth_mm=0)
        row = self.index()[f'part/{self.part.pk}']
        self.assertEqual(row['fields']['waist'], 0)
        self.assertNotIn('waist', row['sources'])

    def test_distinct_specs_and_unlisted_parent(self):
        other = m.Doll.objects.create(name='二号', project=self.project)
        m.DollPart.objects.create(doll=other, part=self.part)
        key = f'part/{self.part.pk}'
        self.assertEqual(self.index()[key]['fields']['waist'], 21.1)
        m.EntitySpec.objects.create(target_type='doll', target_id=other.pk, makeup='no')
        row = self.index()[key]
        self.assertEqual(len(row['variants']), 2)
        self.assertFalse(row['fields'])
        other.is_enabled = False
        other.save()
        row = self.index()[key]
        self.assertEqual(row['parents'], [f'doll/{self.doll.pk}'])
        self.assertEqual(row['fields']['makeup'], '是')
