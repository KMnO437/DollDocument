from django.db import migrations

SPEC_DICT_TYPES = (
    'body_type', 'joint', 'color',
    'body_material', 'hair_material', 'clothing_material', 'eye_material',
)


def forwards(apps, schema_editor):
    DictEntry = apps.get_model('wiki', 'DictEntry').objects.using(schema_editor.connection.alias)
    for dtype in SPEC_DICT_TYPES:
        DictEntry.get_or_create(dict_type=dtype, dict_code='pending', defaults={'name': '待补充', 'sort_order': -1})
        DictEntry.get_or_create(dict_type=dtype, dict_code='na', defaults={'name': '不可用', 'sort_order': 90})


class Migration(migrations.Migration):
    dependencies = [('wiki', '0008_remove_attr_states')]
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
