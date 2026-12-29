"""Public read model for local search. Never include account-specific fields here."""
from collections import defaultdict
from django.urls import reverse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import models as m, queries as q

FLAGS = ('open_eyes', 'rooted_hair', 'special_body', 'makeup', 'complex_eye_color', 'complex_hair_color')
STATES = {'yes': '是', 'no': '否', 'na': '不可用', 'other': '其他'}


def attributes():
    fields = defaultdict(dict)
    for spec in m.EntitySpec.objects.prefetch_related('terms__term', 'measurements'):
        row = fields[f'{spec.target_type}/{spec.target_id}']
        for key in FLAGS:
            value = getattr(spec, key)
            if value in STATES:
                row[key] = STATES[value]
        for term in sorted(spec.terms.all(), key=lambda x: (x.term.sort_order, x.term_id)):
            if term.term.dict_code != 'pending':
                row.setdefault(term.attr_type, []).append(term.term.name)
        for pair in spec.extra_params:
            row['extra:' + pair['label']] = pair['value']
        for measure in spec.measurements.all():
            row[measure.metric_code] = measure.api_value_mm()
    for measure in m.PartMeasurement.objects.all():
        fields[f'part/{measure.part_id}'][measure.metric_code] = measure.api_value_mm()
    return fields


def inherit(row, parents):
    # A conflicting parent set is shown side by side, never silently combined.
    candidates = [p for p in parents if p['fields'] or p.get('variants')]
    if not candidates:
        return
    first = candidates[0]
    if any(p.get('variants') or p['fields'] != first['fields'] for p in candidates):
        row['variants'] = list(dict.fromkeys(key for p in candidates for key in p.get('variants', [p['key']])))
        return
    for key, value in first['fields'].items():
        if key not in row['fields']:
            row['fields'][key] = value
            row['sources'][key] = first['sources'].get(key, first['key'])


@api_view(['GET'])
@permission_classes([AllowAny])
def catalog(request):
    fields = attributes()
    rows = {}
    for model in (m.Brand, m.Project, m.Doll, m.Part):
        kind = model._meta.model_name
        qs = q.visible(model).order_by('id')
        if model == m.Part:
            qs = qs.select_related('part_type')
        for obj in qs:
            key = f'{kind}/{obj.pk}'
            row = rows[key] = dict(key=key, kind=kind, name=obj.name, parents=[], fields=fields[key], sources={})
            if obj.image_id:
                row['image'] = reverse('reference-image', args=[kind, obj.pk])
            if model in (m.Project, m.Doll, m.Part) and obj.brand_id:
                row['parents'].append(f'brand/{obj.brand_id}')
            if model == m.Doll:
                row['extra'] = obj.is_extra
                if obj.project_id:
                    row['parents'].append(f'project/{obj.project_id}')
            if model == m.Part:
                row['type'] = obj.part_type.name
    for model, kind in ((m.DollPart, 'doll'), (m.ProjectPart, 'project')):
        for part, owner in model.objects.order_by('id').values_list('part_id', f'{kind}_id'):
            child, parent = f'part/{part}', f'{kind}/{owner}'
            if child in rows and parent in rows:
                rows[child]['parents'].append(parent)
    # In insertion order every parent is already resolved. Only public nodes participate.
    for row in rows.values():
        row['parents'] = [key for key in row['parents'] if key in rows]
        if row['kind'] in ('doll', 'part'):
            inherit(row, [rows[key] for key in row['parents']])
    return Response({'metrics': m.METRICS, 'items': list(rows.values())})
