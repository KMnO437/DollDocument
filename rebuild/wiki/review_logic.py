import re
import unicodedata
from collections import defaultdict

from django.core.exceptions import ValidationError

from . import models as m


MISSING = {'', '标签未定义', '未知', '未记录'}
CURATED_HINTS = {
    'name:雪见': '植发头 #4、面妆 #123 同名。核对是否同款；主图和头围不应从部件自动升格为人偶数据。',
    'name:幸子': '植发头 #122、面妆 #79、特殊肤色素体 #192 同名。先确认素体是否该款标配，可能只关联头和妆。',
    'name:layla': '面妆 #12 和特殊肤色素体 #49 提供同名线索；请核实是否同款、不同版本或不同企划。',
    'series:邦倪1-街头出游': '旧标签可能是企划，#6「小小兔兽体」看起来是部件；不建议直接以部件名创建人偶。',
}
KIND_HINTS = {
    'body': '含素体线索；确认是独立素体，还是随整娃记录下来的部件。',
    'special': '特体资料不等于人偶规格；先核对部件归属。',
    'skin': '旧肤色款可能是独立版本，也可能只说明人偶所用的素体。',
    'rooted': '植发头记录优先核对对应的人偶，但头围或原图可能只描述头部。',
    'sculpted': '建模头记录不是整娃；旧款名可用于寻找候选人偶。',
    'face': '面妆来源可能以整娃为标题；判断是否应保留单独头部部件。',
}
KIND_LABELS = {
    'body': '素体',
    'special': '特体',
    'skin': '特殊肤色',
    'rooted': '植发头',
    'sculpted': '建模头',
    'face': '面妆',
}
DETAIL_LABELS = [
    ('size', '尺寸分类'),
    ('gender', '性别'),
    ('mechanism', '关节/结构'),
    ('special', '特体说明'),
    ('parts', '附带部件'),
    ('skin', '肤色'),
    ('type', '妆面类型'),
    ('eye', '眼珠'),
    ('hair', '头发'),
    ('color', '发色'),
    ('front', '前发'),
    ('back', '后发'),
    ('colorDetail', '发色补充'),
    ('material', '材质'),
    ('head', '头围(cm)'),
    ('note', '旧备注'),
]
OLD_METRIC_LABELS = {
    'height': '旧身高(不含头/cm)',
    'heightWithHead': '旧含头身高(cm)',
    'arm': '旧臂长(不含手/cm)',
    'armWithHand': '旧臂长(含手/cm)',
    'head': '旧头围(cm)',
    'chest': '旧胸围(cm)',
    'armCircumference': '旧臂围(cm)',
}
ATTR_LABELS = [
    ('body_type', '体型'),
    ('joint', '关节类型'),
    ('body_material', '主体材质'),
    ('hair_material', '头发材质'),
    ('clothing_material', '服饰/配饰材质'),
    ('eye_material', '眼珠材质'),
    ('eye_color', '瞳色'),
    ('hair_color', '发色'),
]
BOOL_FIELDS = [
    ('open_eyes', '开眼'),
    ('rooted_hair', '植发'),
    ('special_body', '特体'),
    ('makeup', '有妆'),
    ('complex_eye_color', '复杂瞳色'),
    ('complex_hair_color', '复杂发色'),
]
AUTO_NA_RULES = {
    'as_project': {
        'bools': ['open_eyes', 'rooted_hair', 'makeup', 'complex_eye_color', 'complex_hair_color'],
        'attrs': ['hair_material', 'clothing_material', 'eye_material', 'eye_color', 'hair_color'],
    },
    'as_doll': {
        'bools': [],
        'attrs': [],
    },
    'part_by_type': {
        'body': {
            'bools': ['open_eyes', 'rooted_hair', 'makeup', 'complex_eye_color', 'complex_hair_color'],
            'attrs': ['hair_material', 'clothing_material', 'eye_material', 'eye_color', 'hair_color'],
        },
        'head': {
            'bools': ['special_body'],
            'attrs': ['joint', 'clothing_material'],
        },
        'hair': {
            'bools': ['open_eyes', 'special_body', 'makeup', 'complex_eye_color'],
            'attrs': ['joint', 'body_material', 'clothing_material', 'eye_material', 'eye_color'],
        },
        'eyes': {
            'bools': ['open_eyes', 'rooted_hair', 'special_body', 'makeup', 'complex_hair_color'],
            'attrs': ['joint', 'body_material', 'hair_material', 'clothing_material', 'hair_color'],
        },
        'hands': {
            'bools': ['open_eyes', 'rooted_hair', 'makeup', 'complex_eye_color', 'complex_hair_color'],
            'attrs': ['hair_material', 'clothing_material', 'eye_material', 'eye_color', 'hair_color'],
        },
        'clothing': {
            'bools': ['open_eyes', 'rooted_hair', 'special_body', 'makeup', 'complex_eye_color', 'complex_hair_color'],
            'attrs': ['joint', 'body_material', 'hair_material', 'eye_material', 'eye_color', 'hair_color'],
        },
        'equipment': {
            'bools': ['open_eyes', 'rooted_hair', 'special_body', 'makeup', 'complex_eye_color', 'complex_hair_color'],
            'attrs': ['joint', 'hair_material', 'eye_material', 'eye_color', 'hair_color'],
        },
        'props': {
            'bools': ['open_eyes', 'rooted_hair', 'special_body', 'makeup', 'complex_eye_color', 'complex_hair_color'],
            'attrs': ['joint', 'hair_material', 'eye_material', 'eye_color', 'hair_color'],
        },
        'other': {
            'bools': [],
            'attrs': [],
        },
    },
}


def normalized(value):
    return ' '.join(unicodedata.normalize('NFKC', value or '').split()).casefold()


def drafts(records):
    """Generate review queues, not asserted identities. Each legacy row enters exactly one group."""
    groups = defaultdict(list)
    for record in records:
        row = record.payload
        name, series = (row.get(k, '').strip() for k in ('name', 'series'))
        kind = row.get('kind')
        if kind in {'rooted', 'sculpted', 'face', 'skin'} and name not in MISSING:
            key, title, hint = 'name:' + normalized(name), name, '旧款名可作为人偶候选；同名不是同款证明。'
        elif series not in MISSING:
            key, title, hint = 'series:' + normalized(series), series, '旧标签可能是企划、款名或商品名；带素体尺寸不能证明是整娃。'
        else:
            key, title, hint = f'row:{record.old_id}', name or f'旧记录 #{record.old_id}', '缺乏可安全分组的旧标签。'
        flags = [KIND_HINTS[kind]] if kind in KIND_HINTS else []
        note = row.get('details', {}).get('note')
        if isinstance(note, str) and re.search('吊卡', note):
            flags.append('旧备注提到吊卡；待核实其对象。')
        if row.get('source_project_id'):
            flags.append(f"迁移曾建议关联企划 #{row['source_project_id']}，需重新确认。")
        hint = CURATED_HINTS.get(key, hint)
        groups[key].append((record, title, hint, flags))
    return groups


def prepare_review():
    if m.ReviewCase.objects.exists():
        raise ValueError('校对草稿已存在，不覆盖已有审核记录。')
    records = list(m.LegacyRecord.objects.filter(table='catalog_v2_part').order_by('old_id'))
    if not records:
        raise ValueError('先恢复包含旧部件证据的 v2 备份。')
    old_ids = {r.old_id for r in records}
    parts = m.Part.objects.in_bulk(old_ids)
    if parts.keys() != old_ids:
        raise ValueError('旧证据与已导入部件 ID 不匹配。')
    if m.Doll.objects.exists() or m.WarehouseItem.objects.exists() or m.Favorite.objects.filter(target_type__in=['brand','project','doll','part']).exists():
        raise ValueError('仅在独立、尚无人工录入人偶或目录收藏/仓库的迁移副本上初始化。')
    m.Part.objects.filter(pk__in=old_ids).update(is_enabled=False)
    m.Project.objects.all().update(is_enabled=False)
    m.Brand.objects.all().update(is_enabled=False)
    m.ProjectPart.objects.filter(part_id__in=old_ids).delete()
    groups = drafts(records)
    for key, items in groups.items():
        row, title, hint, _ = items[0]
        case = m.ReviewCase.objects.create(title=title, source_key=key, rationale=hint,
                                           suggested_doll=title if key.startswith('name:') else '')
        m.ReviewRow.objects.bulk_create([m.ReviewRow(case=case, source=source, part=parts[source.old_id], hints=flags)
                                         for source, _, _, flags in items])
    return len(groups), len(records)


def readable_source(row):
    payload = row.source.payload or {}
    details = payload.get('details') if isinstance(payload.get('details'), dict) else {}
    items = []
    for key, label in DETAIL_LABELS:
        val = details.get(key)
        if val in (None, '', [], '未记录'):
            continue
        if isinstance(val, list):
            val = '、'.join(str(x) for x in val)
        if key == 'head' and details.get('headReference'):
            val = f'{val}（仅系列参考，非实测）'
        items.append((label, str(val)))
    unmapped = []
    metrics = details.get('metrics') if isinstance(details.get('metrics'), dict) else {}
    for old_key, raw_val in metrics.items():
        if isinstance(raw_val, str) and '/' in raw_val:
            unmapped.append((old_key, OLD_METRIC_LABELS.get(old_key, old_key), str(raw_val)))
    if details.get('head') is not None and details.get('headReference'):
        unmapped.append(('head_ref', '旧参考头围(cm)', str(details.get('head'))))
    return {
        'kind_label': KIND_LABELS.get(payload.get('kind', ''), payload.get('kind', '')),
        'detail_items': items,
        'unmapped': unmapped,
        'raw_note': details.get('note', '') if isinstance(details.get('note'), str) else '',
    }


SIZE_TO_BODY_CODE = {
    '小六分': 'small6',
    '标准六分': 'std6',
    '胖六分': 'fat6',
    '八分': 'std8',
    '十二分': 'std12',
    '特六': 'spe6',
}


def suggested_body_type_codes(row):
    payload = row.source.payload or {}
    details = payload.get('details') if isinstance(payload.get('details'), dict) else {}
    raw = details.get('size')
    if not isinstance(raw, str) or not raw.strip():
        return []
    codes = []
    for part in re.split(r'[/、,，\s]+', raw.strip()):
        code = SIZE_TO_BODY_CODE.get(part.strip())
        if code and code not in codes:
            codes.append(code)
    return codes


def suggested_extra_params(row):
    payload = row.source.payload or {}
    details = payload.get('details') if isinstance(payload.get('details'), dict) else {}
    out = []
    matched_size = bool(suggested_body_type_codes(row))
    for key in ('size', 'gender', 'mechanism', 'special', 'parts', 'skin', 'note'):
        if key == 'size' and matched_size:
            continue
        val = details.get(key)
        if isinstance(val, str) and val.strip():
            label = dict(DETAIL_LABELS).get(key, key)
            out.append({'label': label, 'value': val.strip()})
    return out


def parse_bool_choice(raw):
    if raw == 'true':
        return True
    if raw == 'false':
        return False
    return None


def save_spec_and_measurements(target_type, target_id, *, spec_flags, term_ids_by_attr, extra_params,
                                 measurements):
    spec, _ = m.EntitySpec.objects.get_or_create(target_type=target_type, target_id=target_id)
    changed = False
    for field, _ in BOOL_FIELDS:
        val = spec_flags.get(field)
        if val in m.SpecStatus.values and getattr(spec, field) != val:
            setattr(spec, field, val)
            changed = True
    if extra_params:
        existing = {(x['label'], x['value']) for x in spec.extra_params if isinstance(x, dict) and 'label' in x and 'value' in x}
        merged = list(spec.extra_params)
        for item in extra_params:
            pair = (item['label'], item['value'])
            if pair not in existing:
                merged.append(item)
                existing.add(pair)
        spec.extra_params = merged
        changed = True
    if changed:
        spec.full_clean()
        spec.save()

    for attr_type, term_ids in term_ids_by_attr.items():
        if not term_ids:
            continue
        for tid in term_ids:
            term = m.DictEntry.objects.filter(pk=tid, dict_type=m.ATTR_TYPES[attr_type]).first()
            if not term:
                raise ValidationError(f'无效的字典选项 #{tid}')
            m.SpecTerm.objects.get_or_create(spec=spec, attr_type=attr_type, term=term)

    if measurements:
        if target_type == 'part':
            for code, (val_tenth_mm, note) in measurements.items():
                m.PartMeasurement.objects.update_or_create(
                    part_id=target_id, metric_code=code,
                    defaults={'value_tenth_mm': val_tenth_mm, 'note': note},
                )
        else:
            for code, (val_tenth_mm, note) in measurements.items():
                m.SpecMeasurement.objects.update_or_create(
                    spec=spec, metric_code=code,
                    defaults={'value_tenth_mm': val_tenth_mm, 'note': note},
                )


def save_entity_tags(target_type, target_id, *, tag_ids, recommended_tag_ids):
    rec_set = set(recommended_tag_ids)
    selected = set(tag_ids) | rec_set
    for tid in selected:
        tag = m.Tag.objects.filter(pk=tid, target_type=target_type).first()
        if not tag:
            raise ValidationError(f'无效的标签 #{tid}（不适用于 {target_type}）')
        link, created = m.EntityTag.objects.get_or_create(
            target_type=target_type, target_id=target_id, tag=tag,
            defaults={'is_recommended': tid in rec_set},
        )
        if not created and link.is_recommended != (tid in rec_set):
            link.is_recommended = (tid in rec_set)
            link.save(update_fields=['is_recommended'])
