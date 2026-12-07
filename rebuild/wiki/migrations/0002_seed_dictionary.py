from django.db import migrations


DICTIONARY = {
    'body_type': ('small6:小六分 std6:标准六分 fat6:胖六分 std8:八分 std12:十二分 alt6:其他六分 other:其他'),
    'joint': 'bjd:BJD mjd:MJD fixed:固定 other:其他',
    'tag_category': 'size:尺寸 hair:头发 eyes:眼睛 other:其他',
    'color': 'red:红 gold:金 green:绿 blue:蓝 purple:紫 pink:粉 black:黑 white:白 brown:棕 other:其他',
    'part_type': 'eyes:眼珠 hair:头发 hands:手型 body:素体 head:头部 clothing:服饰 equipment:装备 props:道具 other:其他',
    'body_material': 'pvc:PVC abs:ABS resin:树脂 silicone:硅胶 soft_plastic:软胶 other:其他',
    'hair_material': 'heat_resistant:高温丝 milk_silk:牛奶丝 protein:蛋白丝 other:其他',
    'clothing_material': 'fabric:布料 plush:毛绒 leather:皮革 metal:金属 wood:木材 pvc:PVC abs:ABS resin:树脂 other:其他',
    'eye_material': 'glass:玻璃 resin:树脂 acrylic:亚克力 other:其他',
}


def seed(apps, editor):
    table = apps.get_model('wiki', 'DictEntry').objects.using(editor.connection.alias)
    for kind, terms in DICTIONARY.items():
        for order, value in enumerate(terms.split()):
            code, name = value.split(':', 1)
            table.get_or_create(dict_type=kind, dict_code=code, defaults={'name': name, 'sort_order': order})


class Migration(migrations.Migration):
    dependencies = [('wiki', '0001_initial')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
