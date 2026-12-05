import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db import models


class Kind(models.TextChoices):
    BODY = 'body', '素体'
    SPECIAL = 'special', '特体'
    SKIN = 'skin', '特殊肤色'
    ROOTED = 'rooted', '植发头'
    SCULPTED = 'sculpted', '建模头'
    FACE = 'face', '面妆'


BODY_KINDS = (Kind.BODY, Kind.SPECIAL, Kind.SKIN)
HEAD_KINDS = (Kind.ROOTED, Kind.SCULPTED)
METRICS = frozenset('height heightWithHead neck neckWidth shoulder arm armWithHand hand wrist armCircumference chest waist hip thighCircumference calfCircumference leg thighLength calfLength foot footWidth'.split())


def image_path(instance, filename):
    # Referenced by historical migration 0001 only.
    return f'parts/{uuid.uuid4().hex}.jpg'


class Brand(models.Model):
    name = models.CharField('品牌名', max_length=200)
    bootstrap_key = models.CharField(max_length=40, null=True, unique=True, editable=False)

    def __str__(self):
        return self.name


class Project(models.Model):
    name = models.CharField('企划名', max_length=200)
    bootstrap_key = models.CharField(max_length=40, null=True, unique=True, editable=False)
    brand = models.ForeignKey(Brand, null=True, blank=True, on_delete=models.PROTECT, related_name='projects')

    def __str__(self):
        return f'{self.brand} · {self.name}' if self.brand_id else self.name


class Doll(models.Model):
    name = models.CharField('人偶名', max_length=200)
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.PROTECT, related_name='dolls')
    parts = models.ManyToManyField('Part', through='DollPart', related_name='dolls')

    def __str__(self):
        return f'{self.project} · {self.name}' if self.project_id else self.name


class Review(models.TextChoices):
    LINKED = 'linked', '有依据的关联'
    INDEPENDENT = 'independent', '独立部件'
    REVIEW = 'review', '归属待复核'


class Part(models.Model):
    kind = models.CharField('分类', max_length=12, choices=Kind.choices, db_index=True)
    series = models.CharField('原表标签 / 展示名', max_length=200, blank=True)
    source_project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.PROTECT,
                                       related_name='sourced_parts', verbose_name='来源企划')
    review = models.CharField('迁入归属判定', max_length=12, choices=Review.choices, default=Review.INDEPENDENT)
    review_note = models.TextField('判定依据或复核原因', blank=True)
    name = models.CharField('款名', max_length=200, blank=True)
    details = models.JSONField('详情', default=dict, blank=True, help_text=(
        'JSON 对象。素体：metrics（cm）、size、note 等；头部：color/front/back 数组、head（cm）、'
        'size、blankHead 等；面妆：type（印妆/开眼）、eye、note 等。字段见 docs/api.md。'))

    class Meta:
        db_table = 'catalog_v2_part'
        ordering = ('kind', 'series', 'name', 'id')
        verbose_name = 'Part'
        verbose_name_plural = 'Parts'

    def __str__(self):
        return f'{self.get_kind_display()} · {self.series}' + (f' · {self.name}' if self.name else '')

    def clean(self):
        try:
            self.validate_details()
        except ValidationError as exc:
            raise ValidationError({'details': exc.messages}) from exc

    def validate_details(self):
        data = self.details
        if not isinstance(data, dict):
            raise ValidationError('详情须为 JSON 对象。')
        if self.kind in BODY_KINDS:
            allowed = set('metrics size note gender mechanism parts special skin material head'.split())
        elif self.kind in HEAD_KINDS:
            allowed = set('size head headReference color front back colorDetail blankHead sourceRow source'.split())
        else:
            allowed = {'type', 'eye', 'note', 'hair'}
        unknown = data.keys() - allowed
        if unknown:
            raise ValidationError('未知字段：' + '、'.join(sorted(unknown)))

        def number(value):
            return type(value) in (int, float) and 0 <= value <= 1000

        for key, value in data.items():
            if key == 'metrics':
                if not isinstance(value, dict) or value.keys() - METRICS:
                    raise ValidationError('metrics 的尺寸项无效。')
                for metric, amount in value.items():
                    if not (number(amount) or (isinstance(amount, str) and '/' in amount and
                                               len(amount) <= 50 and self.alternate_measure(amount, number))):
                        raise ValidationError(f'{metric} 须为有效非负尺寸或以 / 分隔的尺寸。')
            elif key in {'color', 'front', 'back'}:
                if not isinstance(value, list) or len(value) > 30 or any(not isinstance(x, str) or len(x) > 200 for x in value):
                    raise ValidationError(f'{key} 须为文本数组。')
            elif key in {'headReference', 'blankHead'}:
                if value is not None and type(value) is not bool:
                    raise ValidationError(f'{key} 须为布尔值。')
            elif key == 'head' and self.kind in HEAD_KINDS:
                if value is not None and not number(value):
                    raise ValidationError('头围须为非负数字。')
            elif key == 'sourceRow':
                if type(value) is not int or value < 1:
                    raise ValidationError('sourceRow 须为正整数。')
            elif value is not None and (not isinstance(value, str) or len(value) > 2048):
                raise ValidationError(f'{key} 须为文本。')
        if self.kind == Kind.FACE and (not self.name or data.get('type') not in {'印妆', '开眼'}):
            raise ValidationError('面妆须填写款名和 type（印妆或开眼）。')
        if self.kind in HEAD_KINDS and data.get('source'):
            URLValidator(schemes=['http', 'https'])(data['source'])

    @staticmethod
    def alternate_measure(value, number):
        try:
            return all(number(float(piece)) for piece in value.split('/'))
        except ValueError:
            return False


class PartImage(models.Model):
    part = models.OneToOneField(Part, on_delete=models.CASCADE)
    data = models.BinaryField()
    content_type = models.CharField(max_length=20, choices=[
        ('image/jpeg', 'JPEG'), ('image/png', 'PNG'), ('image/webp', 'WebP'),
    ])

    class Meta:
        db_table = 'catalog_v2_partimage'


class PartIdentifierSource(models.TextChoices):
    UUID = 'phase1_uuid', '第一阶段部件 UUID'
    OLD_SITE = 'old_site', '旧站部件标识'


class LegacyMapping(models.Model):
    source = models.CharField(max_length=16, choices=PartIdentifierSource.choices)
    key = models.CharField(max_length=250)
    part = models.ForeignKey(Part, on_delete=models.PROTECT, related_name='legacy_mappings')

    class Meta:
        db_table = 'catalog_v2_legacymapping'
        constraints = [
            models.UniqueConstraint(fields=('source', 'key'), name='part_legacy_source_key'),
            models.UniqueConstraint(fields=('part',), condition=models.Q(source='phase1_uuid'),
                                    name='one_phase1_uuid_per_part'),
        ]


class Slot(models.TextChoices):
    BODY = 'body', '素体'
    HEAD = 'head', '头部'
    FACE = 'face', '脸壳'
    EYE = 'eye', '眼部（历史开眼面妆引用）'
    ACCESSORY = 'accessory', '配件（预留）'


STOCK_SLOTS = (Slot.BODY, Slot.HEAD, Slot.FACE, Slot.ACCESSORY)
SLOT_KINDS = {Slot.BODY: BODY_KINDS, Slot.HEAD: HEAD_KINDS, Slot.FACE: (Kind.FACE,), Slot.EYE: (Kind.FACE,)}


def validate_slot_part(slot, part):
    if slot == Slot.ACCESSORY:
        raise ValidationError('配件目录尚未开放。')
    if part.kind not in SLOT_KINDS.get(slot, ()):
        raise ValidationError('部件分类不适用于此槽位。')


class DollPart(models.Model):
    doll = models.ForeignKey(Doll, on_delete=models.CASCADE, related_name='stock_items')
    part = models.ForeignKey(Part, on_delete=models.PROTECT, related_name='stock_items')
    slot = models.CharField(max_length=12, choices=[(s.value, s.label) for s in STOCK_SLOTS])
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ('slot', 'position')
        constraints = [
            models.CheckConstraint(condition=models.Q(slot__in=STOCK_SLOTS), name='valid_stock_slot'),
            models.CheckConstraint(condition=models.Q(slot=Slot.ACCESSORY) | models.Q(position=0),
                                   name='stock_single_position_zero'),
            models.UniqueConstraint(fields=('doll', 'slot', 'position'), name='unique_stock_position'),
        ]

    def clean(self):
        if self.part_id:
            validate_slot_part(self.slot, self.part)


class Plan(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='doll_plans')
    name = models.CharField(max_length=100)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'catalog_v2_plan'
        ordering = ('-updated_at', 'id')

    def __str__(self):
        return self.name


class PlanItem(models.Model):
    plan = models.ForeignKey(Plan, on_delete=models.CASCADE, related_name='items')
    part = models.ForeignKey(Part, on_delete=models.PROTECT, related_name='plan_items')
    slot = models.CharField(max_length=12, choices=Slot.choices)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ('slot', 'position')
        constraints = [
            models.CheckConstraint(condition=models.Q(slot__in=Slot.values), name='valid_plan_slot'),
            models.CheckConstraint(condition=models.Q(slot=Slot.ACCESSORY) | models.Q(position=0),
                                   name='plan_single_position_zero'),
            models.UniqueConstraint(fields=('plan', 'slot', 'position'), name='unique_plan_position'),
        ]

    def clean(self):
        if self.part_id:
            validate_slot_part(self.slot, self.part)


class PlanLegacyMapping(models.Model):
    # Keep the assigned ID for auditing even after an owner deletes their plan.
    old_uuid = models.UUIDField(unique=True)
    target_id = models.PositiveBigIntegerField(unique=True)
    plan = models.OneToOneField(Plan, null=True, on_delete=models.SET_NULL, related_name='legacy_mapping')

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(plan__isnull=True) | models.Q(plan=models.F('target_id')),
                                              name='legacy_plan_matches_target')]
