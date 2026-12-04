import uuid
from pathlib import PurePosixPath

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
    return f'parts/{uuid.uuid4().hex}.jpg'


class Part(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField('分类', max_length=12, choices=Kind.choices, db_index=True)
    series = models.CharField('企划', max_length=200)
    name = models.CharField('款名', max_length=200, blank=True)
    details = models.JSONField('详情', default=dict, blank=True, help_text=(
        'JSON 对象。素体：metrics（cm）、size、note 等；头部：color/front/back 数组、head（cm）、'
        'size、blankHead 等；面妆：type（印妆/开眼）、eye、note 等。字段见 docs/api.md。'))
    asset = models.CharField('仓库图片', max_length=250, blank=True, editable=False)
    photo = models.ImageField('上传图片', upload_to=image_path, blank=True,
                              help_text='JPEG、PNG、WebP，最多 5 MiB / 1200 万像素；统一转为 JPEG。')

    class Meta:
        ordering = ('kind', 'series', 'name', 'id')
        verbose_name = '图鉴部件'
        verbose_name_plural = '图鉴部件'

    def __str__(self):
        return f'{self.get_kind_display()} · {self.series}' + (f' · {self.name}' if self.name else '')

    def clean(self):
        if self.asset:
            path = PurePosixPath(self.asset)
            if path.is_absolute() or '..' in path.parts or not all(
                c.isascii() and (c.isalnum() or c in '/-_.') for c in self.asset
            ):
                raise ValidationError('仓库图片路径无效。')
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


class LegacyMapping(models.Model):
    key = models.CharField(max_length=250, primary_key=True)
    part = models.ForeignKey(Part, on_delete=models.PROTECT, related_name='legacy_mappings')


class Plan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='doll_plans')
    name = models.CharField(max_length=100)
    body = models.ForeignKey(Part, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    head = models.ForeignKey(Part, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    face = models.ForeignKey(Part, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    eye = models.ForeignKey(Part, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ('-updated_at', 'id')
