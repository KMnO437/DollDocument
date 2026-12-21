from django.db import migrations


HAIRSTYLES = (
    '长直发', '中长发', '短发', '波波头', '狼尾', '罗马卷', '大波浪', '羊毛卷',
    '高马尾', '低马尾', '双马尾', '丸子头', '双丸子头', '半扎发', '麻花辫',
    '双麻花辫', '公主切（姬发式）',
)


def seed(apps, schema_editor):
    add_presets(apps, schema_editor.connection.alias)


def add_presets(apps, alias):
    category = apps.get_model('wiki', 'DictEntry').objects.using(alias).get(
        dict_type='tag_category', dict_code='hair')
    tags = apps.get_model('wiki', 'Tag').objects.using(alias)
    for kind in ('part', 'doll'):
        for name in HAIRSTYLES:
            tags.get_or_create(target_type=kind, category_id=category.pk, normalized_name=name.casefold(),
                               defaults={'name': name})


class Migration(migrations.Migration):
    dependencies = [('wiki', '0002_dictionary')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
