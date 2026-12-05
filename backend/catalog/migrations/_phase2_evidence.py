"""Frozen phase-2 catalog decisions; used by migration 0003 and seed bootstrap.

Do not edit retroactively: use a new migration or Admin for later evidence.
IDs below identify exact old rows, never a title-based DB lookup.
"""
import re


PROJECTS = {
    'uf-fruit': ('UFdoll', '水果系列'),
    'uf-band': ('UFdoll', '乐队'),
    'uf-tea': ('UFdoll', 'mini茶饮'),
    'antu-deer': (None, '桉涂-呦呦鹿鸣'),
}

# Explicit maker + product line in the source labels; paired variants also have
# explicit size markers. A project association is not a claim of a gift or of
# any particular doll's original configuration. 桉涂's role is not established.
ROWS = {
    '75f9345f-541e-4af0-b76f-c048e709aafb': ('body', 'UFdoll  水果系列', '', 'uf-fruit'),
    '1ffa1c1a-789b-4e3a-bfa8-696b55abb615': ('body', 'UFdoll 乐队 平胸', '', 'uf-band'),
    'ef42e2fd-18f5-4c7c-b585-5ce8d4135e09': ('body', 'UFdoll 乐队 大胸', '', 'uf-band'),
    '51545ace-385c-4664-b6a7-1103dbc09cac': ('body', 'Ufdoll mini茶饮 S胸', '', 'uf-tea'),
    'a37e6e27-82e5-48f2-894f-28fa642866ee': ('body', 'Ufdoll mini茶饮 M胸', '', 'uf-tea'),
    'bede0006-3f69-4f8b-9329-dcf2d3ccefbe': ('special', '桉涂-呦呦鹿鸣', '小鹿体', 'antu-deer'),
}

VARIANT = re.compile(r'[\s-](?:[SLM]胸|平胸|大胸|小胸|细小腿|粗小腿)$')


def classify(old_uuid, fields, seed_ids):
    row = ROWS.get(old_uuid)
    label = fields['series']
    if row:
        if (fields['kind'], label, fields['name']) == row[:3]:
            return 'linked', '已核对仓库原表：明确的来源系列标记；不推断赠品或整娃原配。', row[3]
        return 'review', '与已审核原表标识对应的分类、标签或款名不一致。', None
    if old_uuid not in seed_ids:
        return 'review', '非冻结种子条目；原标签保留但不推断归属。', None
    if isinstance(fields['details'], dict) and fields['details'].get('headReference') is True:
        return 'review', '旧表头围为系列参考，不证明单款归属。', None
    if not label.strip() or label in {'未记录', '标签未定义'} or '未命名' in label:
        return 'review', '原标签为空、占位或未命名；同名部件不证明同一整娃。', None
    if VARIANT.search(label):
        return 'review', '标签混合企划与规格，待核验后归组。', None
    if label in {'献给露娜', '桉涂-萌兽魔法'}:
        return 'review', '素体表和特体表同标签；身份与原装配置待核验。', None
    return 'independent', '保留原表和尺寸等资料；不从显示标签推断原装配置。', None


def project_for(apps, db, key, cache):
    if key and key not in cache:
        brand, name = PROJECTS[key]
        projects = apps.get_model('catalog', 'Project').objects.using(db)
        existing = projects.filter(bootstrap_key=key).first()
        if existing:
            cache[key] = existing.pk
        else:
            if brand and ('brand', brand) not in cache:
                obj, _ = apps.get_model('catalog', 'Brand').objects.using(db).get_or_create(
                    bootstrap_key='ufdoll', defaults={'name': brand},
                )
                cache['brand', brand] = obj.pk
            cache[key] = projects.create(bootstrap_key=key, name=name, brand_id=cache.get(('brand', brand))).pk
    return cache.get(key)
