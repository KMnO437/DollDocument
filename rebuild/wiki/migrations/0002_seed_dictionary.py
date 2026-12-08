from django.db import migrations


DICTIONARY = {
    'body_type': ('pending:待补充 small6:小六分 std6:标准六分 fat6:胖六分 std8:八分 std12:十二分 spe6:特六 na:不可用 other:其他'),
    'joint': 'pending:待补充 bjd:BJD mjd:MJD fixed:固定 na:不可用 other:其他',
    'tag_category': 'size:尺寸 hair:发型 eyes:眼睛 other:其他',
    'color': 'pending:待补充 red:红 gold:金 green:绿 blue:蓝 purple:紫 pink:粉 black:黑 white:白 brown:棕 na:不可用 other:其他',
    'part_type': 'eyes:眼珠 hair:头发 hands:手型 body:素体 head:头部 clothing:服饰 equipment:装备 props:道具 other:其他',
    'body_material': 'pending:待补充 pvc:PVC abs:ABS resin:树脂 silicone:硅胶 soft_plastic:软胶 na:不可用 other:其他',
    'hair_material': 'pending:待补充 heat_resistant:高温丝 milk_silk:牛奶丝 protein:蛋白丝 na:不可用 other:其他',
    'clothing_material': 'pending:待补充 fabric:布料 plush:毛绒 leather:皮革 metal:金属 wood:木材 pvc:PVC abs:ABS resin:树脂 na:不可用 other:其他',
    'eye_material': 'pending:待补充 glass:玻璃 resin:树脂 acrylic:亚克力 na:不可用 other:其他',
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
