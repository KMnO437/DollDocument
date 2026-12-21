from django.db import migrations


ENTRIES = [
    (1, "body_type", "pending", "待补充", 0, 1),
    (2, "body_type", "small6", "小六分", 1, 1),
    (3, "body_type", "std6", "标准六分", 2, 1),
    (4, "body_type", "fat6", "胖六分", 3, 1),
    (5, "body_type", "std8", "八分", 4, 1),
    (6, "body_type", "std12", "十二分", 5, 1),
    (7, "body_type", "spe6", "特六", 6, 1),
    (8, "body_type", "na", "不可用", 7, 1),
    (9, "body_type", "other", "其他", 8, 1),
    (10, "joint", "pending", "待补充", 0, 1),
    (11, "joint", "bjd", "BJD", 1, 1),
    (12, "joint", "mjd", "MJD", 2, 1),
    (13, "joint", "fixed", "固定", 3, 1),
    (14, "joint", "na", "不可用", 4, 1),
    (15, "joint", "other", "其他", 5, 1),
    (16, "tag_category", "size", "尺寸", 0, 1),
    (17, "tag_category", "hair", "发型", 1, 1),
    (18, "tag_category", "eyes", "眼睛", 2, 1),
    (19, "tag_category", "other", "其他", 3, 1),
    (20, "color", "pending", "待补充", 0, 1),
    (21, "color", "red", "红", 1, 1),
    (22, "color", "gold", "金", 2, 1),
    (23, "color", "green", "绿", 3, 1),
    (24, "color", "blue", "蓝", 4, 1),
    (25, "color", "purple", "紫", 5, 1),
    (26, "color", "pink", "粉", 6, 1),
    (27, "color", "black", "黑", 7, 1),
    (28, "color", "white", "白", 8, 1),
    (29, "color", "brown", "棕", 9, 1),
    (30, "color", "na", "不可用", 10, 1),
    (31, "color", "other", "其他", 11, 1),
    (32, "part_type", "eyes", "眼珠", 0, 1),
    (33, "part_type", "hair", "头发", 1, 1),
    (34, "part_type", "hands", "手型", 2, 1),
    (35, "part_type", "body", "素体", 3, 1),
    (36, "part_type", "head", "头部", 4, 1),
    (37, "part_type", "clothing", "服饰", 5, 1),
    (38, "part_type", "equipment", "装备", 6, 1),
    (39, "part_type", "props", "道具", 7, 1),
    (40, "part_type", "other", "其他", 8, 1),
    (41, "body_material", "pending", "待补充", 0, 1),
    (42, "body_material", "pvc", "PVC", 1, 1),
    (43, "body_material", "abs", "ABS", 2, 1),
    (44, "body_material", "resin", "树脂", 3, 1),
    (45, "body_material", "silicone", "硅胶", 4, 1),
    (46, "body_material", "soft_plastic", "软胶", 5, 1),
    (47, "body_material", "na", "不可用", 6, 1),
    (48, "body_material", "other", "其他", 7, 1),
    (49, "hair_material", "pending", "待补充", 0, 1),
    (50, "hair_material", "heat_resistant", "高温丝", 1, 1),
    (51, "hair_material", "milk_silk", "牛奶丝", 2, 1),
    (52, "hair_material", "protein", "蛋白丝", 3, 1),
    (53, "hair_material", "na", "不可用", 90, 1),
    (54, "hair_material", "other", "其他", 99, 1),
    (55, "clothing_material", "pending", "待补充", 0, 1),
    (56, "clothing_material", "fabric", "布料", 1, 1),
    (57, "clothing_material", "plush", "毛绒", 2, 1),
    (58, "clothing_material", "leather", "皮革", 3, 1),
    (59, "clothing_material", "metal", "金属", 4, 1),
    (60, "clothing_material", "wood", "木材", 5, 1),
    (61, "clothing_material", "pvc", "PVC", 6, 1),
    (62, "clothing_material", "abs", "ABS", 7, 1),
    (63, "clothing_material", "resin", "树脂", 8, 1),
    (64, "clothing_material", "na", "不可用", 9, 1),
    (65, "clothing_material", "other", "其他", 10, 1),
    (66, "eye_material", "pending", "待补充", 0, 1),
    (67, "eye_material", "glass", "玻璃", 1, 1),
    (68, "eye_material", "resin", "树脂", 2, 1),
    (69, "eye_material", "acrylic", "亚克力", 3, 1),
    (70, "eye_material", "na", "不可用", 4, 1),
    (71, "eye_material", "other", "其他", 5, 1),
    (72, "hair_material", "sculpted", "建模头", 4, 1),
]


def seed(apps, schema_editor):
    Entry = apps.get_model('wiki', 'DictEntry')
    Entry.objects.bulk_create([
        Entry(id=pk, dict_type=kind, dict_code=code, name=name, sort_order=order, is_enabled=bool(enabled))
        for pk, kind, code, name, order, enabled in ENTRIES
    ])


class Migration(migrations.Migration):
    dependencies = [('wiki', '0001_initial')]
    operations = [migrations.RunPython(seed)]
