from django.db import migrations

HAIRSTYLES = [
    '长直发', '中长发', '短发', '波波头', '狼尾',
    '罗马卷', '大波浪', '羊毛卷',
    '高马尾', '低马尾', '双马尾', '丸子头', '双丸子头',
    '半扎发', '麻花辫', '双麻花辫', '公主切（姬发式）',
]


def forwards(apps, schema_editor):
    alias = schema_editor.connection.alias
    DictEntry = apps.get_model('wiki', 'DictEntry').objects.using(alias)
    Tag = apps.get_model('wiki', 'Tag').objects.using(alias)

    DictEntry.filter(dict_type='body_type', dict_code='alt6').update(dict_code='spe6', name='特六')
    hair_cat, _ = DictEntry.get_or_create(
        dict_type='tag_category', dict_code='hair',
        defaults={'name': '发型', 'sort_order': 1},
    )
    if hair_cat.name != '发型':
        hair_cat.name = '发型'
        hair_cat.save(update_fields=['name'])

    for target_type in ('part', 'doll'):
        for name in HAIRSTYLES:
            norm = ' '.join(name.split()).casefold()
            Tag.get_or_create(
                target_type=target_type,
                category=hair_cat,
                normalized_name=norm,
                defaults={'name': name},
            )


class Migration(migrations.Migration):
    dependencies = [('wiki', '0006_spec_refactor_and_metrics')]
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
