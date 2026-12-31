"""Direct (never inherited) catalog values and transactional publication."""
import hashlib
import json

from django.core.validators import URLValidator
from django.shortcuts import get_object_or_404
from rest_framework import serializers as s

from . import models as m
from .queries import visible

MODELS = {'brand': m.Brand, **m.CATALOG}
SCALARS = {'brand': ['established_at', 'description'], 'project': ['brand_id', 'disclosed_at', 'sale_at'],
           'doll': ['brand_id', 'project_id', 'description', 'is_extra', 'extra_type', 'is_secret', 'secret_tier',
                    'is_carded', 'is_blind_box', 'probability'],
           'part': ['brand_id', 'part_type_id', 'related_part_ids']}
STATES = 'open_eyes rooted_hair special_body makeup complex_eye_color complex_hair_color'.split()
DATES = ('established_at', 'disclosed_at', 'sale_at')


def choices(kind, pk=0):
    result = {'tags': list(m.Tag.objects.filter(target_type=kind, entitytag__target_id=pk, entitytag__target_type=kind).values('id', 'name'))}
    if kind != 'brand':
        for key, category in {**m.ATTR_TYPES, 'part_type': m.DictType.PART}.items():
            result[key] = list(m.DictEntry.objects.filter(dict_type=category, is_enabled=True)
                               .order_by('sort_order', 'id').values('id', 'name'))
    return result


PART_OWNERS = [('projects', 'project', m.Project), ('dolls', 'doll', m.Doll)]


def snapshot(kind, pk, *, legacy_owners=False):
    model = MODELS[kind]
    obj = get_object_or_404(visible(model), pk=pk) if pk else model()
    target = dict(target_type=kind, target_id=pk)
    data = {'name': obj.name, 'image': obj.image_id, 'tags': list(m.EntityTag.objects.filter(
        **target, is_recommended=True).order_by('tag_id').values_list('tag_id', flat=True))}
    for field in SCALARS[kind]:
        value = getattr(obj, field)
        data[field.removesuffix('_id')] = value.isoformat() if field in DATES and value else value
    if kind == 'brand':
        data['accounts'] = list(obj.accounts.order_by('id').values('platform', 'url')) if pk else []
    else:
        if kind in ('project', 'doll'):
            data['parts'] = list(obj.part_links.filter(part__in=visible(m.Part)).order_by('part_id')
                                 .values_list('part_id', flat=True)) if pk else []
        if kind == 'part':
            for field, owner, model in PART_OWNERS:
                links = getattr(obj, owner + '_links') if pk else None
                data[field] = list(links.filter(**{owner + '_id__in': visible(model)}).order_by(
                    owner + '_id').values_list(owner + '_id', flat=True)) if pk else []
        if kind == 'doll':
            data['detail_images'] = list(obj.detail_images.order_by('sort_order', 'id').values_list(
                'image_id', flat=True)) if pk else []
        spec = m.EntitySpec.objects.filter(**target).first() or m.EntitySpec()
        data.update({field: getattr(spec, field) for field in [*STATES, 'extra_params']})
        data.update({key: [] for key in m.ATTR_TYPES})
        if spec.pk:
            for attr, term in spec.terms.order_by('id').values_list('attr_type', 'term_id'):
                data[attr].append(term)
        parent = obj if kind == 'part' else spec
        data['measurements'] = list(parent.measurements.order_by('metric_code').values(
            'metric_code', 'value_tenth_mm', 'note')) if parent.pk else []
    last = m.Revision.objects.filter(kind=kind, target_id=pk, status='approved').order_by(
        '-reviewed_at', '-pk').values_list('pk', flat=True).first()
    # Keep pending pre-0005 revisions valid only while the new field is empty.
    version = data.copy()
    if kind == 'brand' and not version['description']:
        del version['description']
    # Old revisions did not edit these relationships. Preserve their base digest.
    if kind in ('doll', 'part') and version['brand'] is None:
        del version['brand']
    # New-doll drafts made before the tri-state field used False as the blank default.
    if kind == 'doll' and not pk and version['is_extra'] is None:
        version['is_extra'] = False
    if kind == 'doll' and not version['secret_tier'] and version['is_blind_box'] is None and not version['probability']:
        del version['secret_tier'], version['is_blind_box'], version['probability']
    if kind == 'part' and (legacy_owners or not pk):
        del version['projects'], version['dolls']
    raw = json.dumps([kind, pk, last, version], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest(), data


def require(ok, message='资料格式不正确'):
    if not ok:
        raise s.ValidationError({'detail': message})


def valid_id(value):
    return type(value) is int and 0 < value < 2**63


def ids(values, allowed=None):
    require(isinstance(values, list) and all(map(valid_id, values)) and len(set(values)) == len(values))
    if allowed is not None:
        require(set(values) <= set(allowed), '关联资料已不可用，请重新选择')


def rows(values, fields):
    require(isinstance(values, list) and all(isinstance(v, dict) and set(v) == set(fields) for v in values))
    return values


def string(value, limit, blank=False):
    require(isinstance(value, str) and '\x00' not in value and len(value) <= limit and (blank or value.strip()),
            f'请检查文字内容，最多 {limit} 字')


def available_image(user, pk):
    image = m.Image.objects.filter(pk=pk).first()
    if not image:
        return None
    if not image.is_catalog:
        uploads = m.EditUpload.objects.filter(image=image)
        return image if (uploads if user.is_staff else uploads.filter(owner=user)).exists() else None
    if user.is_staff:
        return image
    if any(visible(model).filter(image=image).exists() for model in MODELS.values()) or m.DollImage.objects.filter(
            image=image, doll__in=visible(m.Doll)).exists():
        return image
    return None


def validate(kind, pk, data, before, user):
    require(isinstance(data, dict) and data.keys() == before.keys(), '字段有变化，请重新打开词条')
    string(data['name'], 200)
    options = choices(kind, pk)
    for key in ['tags', *(m.ATTR_TYPES if kind != 'brand' else [])]:
        ids(data[key], [opt['id'] for opt in options[key]] + before[key])
    for key in DATES:
        if data.get(key) is not None:
            require(isinstance(data[key], str))
            data[key] = s.DateTimeField().run_validation(data[key]).isoformat()
    for key, model in [('brand', m.Brand), ('project', m.Project)]:
        if data.get(key) is not None:
            require(valid_id(data[key]) and visible(model).filter(pk=data[key]).exists(), '父级资料不可用')
    for key in ('parts', 'related_part_ids'):
        if key in data:
            ids(data[key], visible(m.Part).values_list('pk', flat=True))
    if kind == 'part':
        for field, _, model in PART_OWNERS:
            ids(data[field], visible(model).values_list('pk', flat=True))
        require(pk not in data['related_part_ids'], '不能关联自身')
        require(valid_id(data['part_type']) and data['part_type'] in [before['part_type'], *[
            x['id'] for x in options['part_type']]], '请选择部件类型')
    if kind == 'brand':
        for item in rows(data['accounts'], ['platform', 'url']):
            string(item['platform'], 60)
            string(item['url'], 200)
            s.CharField(validators=[URLValidator(schemes=['http', 'https'])]).run_validation(item['url'])
    else:
        for key in STATES:
            require(data[key] in m.SpecStatus.values)
        for item in rows(data['extra_params'], ['label', 'value']):
            string(item['label'], 200)
            string(item['value'], 2000)
        seen = set()
        for item in rows(data['measurements'], ['metric_code', 'value_tenth_mm', 'note']):
            code, value = item['metric_code'], item['value_tenth_mm']
            require(isinstance(code, str) and code in m.METRICS and code not in seen, '请检查尺寸项目是否重复')
            seen.add(code)
            require(type(value) is int and 0 <= value <= 2147483647, '尺寸需非负，精确到 0.1 mm')
            string(item['note'], 2000, True)
    if kind in ('brand', 'doll'):
        string(data['description'], 50000, True)
    if kind == 'doll':
        string(data['extra_type'], 100, True)
        require(all(data[k] is None or type(data[k]) is bool
                    for k in ('is_extra', 'is_secret', 'is_carded', 'is_blind_box')))
        require(data['secret_tier'] == '' or (data['is_secret'] and data['secret_tier'] in ('big', 'small')),
                '请检查隐藏款类型')
        string(data['probability'], 100, True)
        require(data['is_blind_box'] or not data['probability'], '只有盲盒款可以填写概率')
        ids(data['detail_images'])
    images = data.get('detail_images', []) + ([] if data['image'] is None else [data['image']])
    for image_id in images:
        require(valid_id(image_id) and available_image(user, image_id), '图片不可用')
    require(data != before, '没有修改内容')


def publish(kind, pk, data, before):
    def promote(image_id):
        if image_id is None:
            return None
        image = m.Image.objects.get(pk=image_id)
        return m.Image.objects.get_or_create(key=image.key, is_catalog=True, defaults={
            'content_type': image.content_type, 'size': image.size, 'sha256': image.sha256})[0].pk

    obj = MODELS[kind].objects.get(pk=pk) if pk else MODELS[kind]()
    obj.name, obj.image_id = data['name'], promote(data['image'])
    for field in SCALARS[kind]:
        setattr(obj, field, data[field.removesuffix('_id')])
    obj.save()
    target = dict(target_type=kind, target_id=obj.pk)
    links = m.EntityTag.objects.filter(**target)
    links.filter(tag_id__in=set(before['tags']) - set(data['tags'])).update(is_recommended=False)
    links.filter(tag_id__in=data['tags']).update(is_recommended=True)
    if kind == 'brand':
        if data['accounts'] != before['accounts']:
            obj.accounts.all().delete()
            for item in data['accounts']:
                obj.accounts.create(**item)
        return obj.pk
    if kind in ('project', 'doll'):
        obj.part_links.filter(part_id__in=set(before['parts']) - set(data['parts'])).delete()
        for part in set(data['parts']) - set(before['parts']):
            obj.part_links.create(part_id=part)
    if kind == 'part':
        for field, owner, _ in PART_OWNERS:
            links = getattr(obj, owner + '_links')
            removed = set(before[field]) - set(data[field])
            if removed:
                links.filter(**{owner + '_id__in': removed}).delete()
            for parent_id in set(data[field]) - set(before[field]):
                links.create(**{owner + '_id': parent_id})
    if kind == 'doll' and data['detail_images'] != before['detail_images']:
        obj.detail_images.all().delete()
        for order, image_id in enumerate(data['detail_images']):
            obj.detail_images.create(image_id=promote(image_id), sort_order=order)
    spec_fields = [*STATES, 'extra_params']
    sizes_changed = data['measurements'] != before['measurements']
    if any(data[k] != before[k] for k in [*spec_fields, *m.ATTR_TYPES]) or (kind != 'part' and sizes_changed):
        spec, _ = m.EntitySpec.objects.update_or_create(**target, defaults={k: data[k] for k in spec_fields})
        for key in m.ATTR_TYPES:
            if data[key] != before[key]:
                spec.terms.filter(attr_type=key).delete()
                for term in data[key]:
                    spec.terms.create(attr_type=key, term_id=term)
    if sizes_changed:
        parent = obj if kind == 'part' else spec
        parent.measurements.all().delete()
        for item in data['measurements']:
            parent.measurements.create(**item)
    return obj.pk
