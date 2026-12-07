import re
import unicodedata
from collections import defaultdict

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
    # The original suggestion remains in LegacyRecord.payload.source_project_id.
    m.ProjectPart.objects.filter(part_id__in=old_ids).delete()
    groups = drafts(records)
    for key, items in groups.items():
        row, title, hint, _ = items[0]
        case = m.ReviewCase.objects.create(title=title, source_key=key, rationale=hint,
                                           suggested_doll=title if key.startswith('name:') else '')
        m.ReviewRow.objects.bulk_create([m.ReviewRow(case=case, source=source, part=parts[source.old_id], hints=flags)
                                         for source, _, _, flags in items])
    return len(groups), len(records)
