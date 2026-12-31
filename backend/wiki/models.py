from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q


USER = settings.AUTH_USER_MODEL


def text_array(value):
    if not isinstance(value, list) or any(not isinstance(x, dict) or set(x) != {'label', 'value'}
            or any(not isinstance(y, str) or not y.strip() for y in x.values()) for x in value):
        raise ValidationError('Use an array of nonempty label/value pairs.')


class Named(models.Model):
    name = models.CharField(max_length=200)

    class Meta:
        abstract = True

    def __str__(self):
        return self.name


class Published(Named):
    deleted_at = models.DateTimeField(null=True, blank=True)
    is_enabled = models.BooleanField(default=True)

    class Meta:
        abstract = True


class Image(models.Model):
    def __str__(self):
        return f'#{self.pk} · {self.content_type} · {self.sha256[:12]}'

    key = models.CharField(max_length=128, db_index=True)
    is_catalog = models.BooleanField(default=False)
    content_type = models.CharField(max_length=20)
    size = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64)


class Profile(models.Model):
    user = models.OneToOneField(USER, on_delete=models.CASCADE, related_name='wiki_profile')
    nickname = models.CharField(max_length=100, blank=True)
    avatar = models.ForeignKey(Image, null=True, blank=True, on_delete=models.PROTECT)
    signature = models.TextField(blank=True)
    is_warehouse_public = models.BooleanField(default=False)


class Illustrated(models.Model):
    image = models.ForeignKey(Image, null=True, blank=True, on_delete=models.PROTECT,
                              limit_choices_to={'is_catalog': True})

    class Meta:
        abstract = True


class Brand(Published, Illustrated):
    description = models.TextField(blank=True)
    established_at = models.DateTimeField(null=True, blank=True)


class BrandAccount(models.Model):
    brand = models.ForeignKey(Brand, on_delete=models.CASCADE, related_name='accounts')
    platform = models.CharField(max_length=60)
    url = models.URLField()


class Project(Published, Illustrated):
    brand = models.ForeignKey(Brand, null=True, blank=True, on_delete=models.PROTECT, related_name='projects')
    disclosed_at = models.DateTimeField(null=True, blank=True)
    sale_at = models.DateTimeField(null=True, blank=True)


class Doll(Published, Illustrated):
    brand = models.ForeignKey(Brand, null=True, blank=True, on_delete=models.PROTECT, related_name='dolls')
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.PROTECT, related_name='dolls')
    description = models.TextField(blank=True)
    is_extra = models.BooleanField(null=True, blank=True)
    extra_type = models.CharField(max_length=100, blank=True)
    is_secret = models.BooleanField(null=True, blank=True)
    secret_tier = models.CharField(max_length=5, blank=True, choices=[('big', '大隐藏'), ('small', '小隐藏')])
    is_carded = models.BooleanField(null=True, blank=True)
    is_blind_box = models.BooleanField(null=True, blank=True)
    probability = models.CharField(max_length=100, blank=True)


class DollImage(models.Model):
    doll = models.ForeignKey(Doll, on_delete=models.CASCADE, related_name='detail_images')
    image = models.ForeignKey(Image, on_delete=models.PROTECT, limit_choices_to={'is_catalog': True})
    sort_order = models.IntegerField(default=0)


class DictType(models.TextChoices):
    BODY = 'body_type', '体型'
    JOINT = 'joint', '关节'
    TAG = 'tag_category', '标签类别'
    COLOR = 'color', '颜色'
    PART = 'part_type', '部件类型'
    BODY_MAT = 'body_material', '主体材质'
    HAIR_MAT = 'hair_material', '头发材质'
    CLOTH_MAT = 'clothing_material', '服饰材质'
    EYE_MAT = 'eye_material', '眼珠材质'


class DictEntry(Named):
    dict_type = models.CharField(max_length=24, choices=DictType.choices)
    dict_code = models.SlugField(max_length=32)
    sort_order = models.IntegerField(default=0)
    extra = models.JSONField(default=dict, blank=True)
    is_enabled = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['dict_type', 'dict_code'], name='dict_type_code')]


def dict_kind(instance, field, kind):
    if getattr(instance, field + '_id') and getattr(instance, field).dict_type != kind:
        raise ValidationError({field: 'Invalid dictionary type.'})


class Part(Published, Illustrated):
    brand = models.ForeignKey(Brand, null=True, blank=True, on_delete=models.PROTECT, related_name='parts')
    part_type = models.ForeignKey(DictEntry, on_delete=models.PROTECT, limit_choices_to={'dict_type': DictType.PART})
    related_part_ids = models.JSONField(default=list, blank=True)

    def clean(self):
        dict_kind(self, 'part_type', DictType.PART)
        ids = self.related_part_ids
        if not isinstance(ids, list) or any(type(v) is not int or not 0 < v < 2**63 for v in ids):
            raise ValidationError({'related_part_ids': 'Expected an array of positive integer IDs.'})
        if self.pk in ids or len(set(ids)) != len(ids) or Part.objects.filter(pk__in=ids).count() != len(ids):
            raise ValidationError({'related_part_ids': 'IDs must exist, be unique and exclude this part.'})


class DollPart(models.Model):
    doll = models.ForeignKey(Doll, on_delete=models.CASCADE, related_name='part_links')
    part = models.ForeignKey(Part, on_delete=models.PROTECT, related_name='doll_links')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['doll', 'part'], name='doll_part_unique')]
        indexes = [models.Index(fields=['part', 'doll'])]


class ProjectPart(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='part_links')
    part = models.ForeignKey(Part, on_delete=models.PROTECT, related_name='project_links')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['project', 'part'], name='project_part_unique')]
        indexes = [models.Index(fields=['part', 'project'])]


class Plan(Published):
    image = models.ForeignKey(Image, null=True, blank=True, on_delete=models.PROTECT)
    owner = models.ForeignKey(USER, on_delete=models.CASCADE, related_name='wiki_plans')
    description = models.TextField(blank=True)
    is_public = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)


class PlanLike(models.Model):
    plan = models.ForeignKey(Plan, on_delete=models.CASCADE, related_name='likes')
    user = models.ForeignKey(USER, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['plan', 'user'], name='one_like_per_plan')]


class PlanPart(models.Model):
    plan = models.ForeignKey(Plan, on_delete=models.CASCADE, related_name='items')
    part = models.ForeignKey(Part, null=True, blank=True, on_delete=models.PROTECT)
    custom_name = models.CharField(max_length=200, blank=True)
    custom_image = models.ForeignKey(Image, null=True, blank=True, on_delete=models.PROTECT)
    custom_type = models.CharField(max_length=80, blank=True)
    description = models.TextField(blank=True)
    quantity = models.PositiveIntegerField(null=True, blank=True)
    sort_order = models.IntegerField(default=0)

    class Meta:
        ordering = ['sort_order', 'id']
        indexes = [models.Index(fields=['part', 'plan'])]
        constraints = [
            models.CheckConstraint(condition=(Q(part__isnull=True) & ~Q(custom_name='')) |
                                   Q(part__isnull=False, custom_name='', custom_image__isnull=True, custom_type=''),
                                   name='plan_item_kind'),
            models.CheckConstraint(condition=Q(quantity__isnull=True) | Q(quantity__gt=0), name='plan_item_quantity'),
        ]


class Status(models.TextChoices):
    WANTED = 'wanted', '想要'
    DEPOSIT = 'deposit_paid', '已下定'
    FULL = 'full_paid', '已全款'
    OWNED = 'owned', '已拥有'
    PREVIOUS = 'previously_owned', '曾拥有'


CATALOG = {'project': Project, 'doll': Doll, 'part': Part}
FAVORITABLE = {'brand': Brand, **CATALOG, 'plan': Plan}


def target_exists(instance, targets):
    model = targets.get(instance.target_type)
    if instance.target_id and (not model or not model.objects.filter(pk=instance.target_id).exists()):
        raise ValidationError({'target_id': 'Target does not exist.'})


class WarehouseItem(models.Model):
    user = models.ForeignKey(USER, on_delete=models.CASCADE, related_name='warehouse_items')
    target_type = models.CharField(max_length=12, choices=[(k, k) for k in (*CATALOG, 'custom')])
    target_id = models.PositiveBigIntegerField(null=True, blank=True)
    custom_name = models.CharField(max_length=200, blank=True)
    custom_image = models.ForeignKey(Image, null=True, blank=True, on_delete=models.PROTECT)
    custom_category = models.CharField(max_length=80, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.WANTED)
    quantity = models.PositiveIntegerField(default=1)
    note = models.TextField(blank=True)
    is_public = models.BooleanField(default=False)

    def clean(self):
        target_exists(self, CATALOG)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=(Q(target_type='custom', target_id__isnull=True) & ~Q(custom_name='')) |
                Q(target_type__in=CATALOG, target_id__isnull=False, target_id__gt=0, custom_name='',
                  custom_image__isnull=True, custom_category=''), name='warehouse_target_kind'),
            models.CheckConstraint(condition=Q(quantity__gt=0, status__in=Status.values), name='warehouse_valid_values'),
            models.UniqueConstraint(fields=['user', 'target_type', 'target_id', 'status'],
                                    condition=Q(target_id__isnull=False), name='warehouse_catalog_unique'),
        ]


class CatalogTarget(models.Model):
    target_type = models.CharField(max_length=12, choices=[(k, k) for k in CATALOG])
    target_id = models.PositiveBigIntegerField()

    def clean(self):
        target_exists(self, CATALOG)

    class Meta:
        abstract = True


class SpecStatus(models.TextChoices):
    PENDING = 'pending', '待补充'
    YES = 'yes', '是'
    NO = 'no', '否'
    NA = 'na', '不可用'
    OTHER = 'other', '其他'


class EntitySpec(CatalogTarget):
    open_eyes = models.CharField(max_length=12, choices=SpecStatus.choices, default=SpecStatus.PENDING)
    rooted_hair = models.CharField(max_length=12, choices=SpecStatus.choices, default=SpecStatus.PENDING)
    special_body = models.CharField(max_length=12, choices=SpecStatus.choices, default=SpecStatus.PENDING)
    makeup = models.CharField(max_length=12, choices=SpecStatus.choices, default=SpecStatus.PENDING)
    complex_eye_color = models.CharField(max_length=12, choices=SpecStatus.choices, default=SpecStatus.PENDING)
    complex_hair_color = models.CharField(max_length=12, choices=SpecStatus.choices, default=SpecStatus.PENDING)
    extra_params = models.JSONField(default=list, blank=True, validators=[text_array])

    class Meta:
        constraints = [models.UniqueConstraint(fields=['target_type', 'target_id'], name='spec_target_unique'),
                       models.CheckConstraint(condition=Q(target_type__in=CATALOG, target_id__gt=0), name='spec_target_valid')]


ATTR_TYPES = {'body_type': DictType.BODY, 'eye_color': DictType.COLOR, 'hair_color': DictType.COLOR,
              'joint': DictType.JOINT, 'body_material': DictType.BODY_MAT, 'hair_material': DictType.HAIR_MAT,
              'clothing_material': DictType.CLOTH_MAT, 'eye_material': DictType.EYE_MAT}


class SpecTerm(models.Model):
    spec = models.ForeignKey(EntitySpec, on_delete=models.CASCADE, related_name='terms')
    attr_type = models.CharField(max_length=24, choices=[(k, k) for k in ATTR_TYPES])
    term = models.ForeignKey(DictEntry, on_delete=models.PROTECT)

    def clean(self):
        dict_kind(self, 'term', ATTR_TYPES.get(self.attr_type))

    class Meta:
        constraints = [models.UniqueConstraint(fields=['spec', 'attr_type', 'term'], name='spec_term_unique')]


METRICS = dict(zip(
    'height_without_head height_with_head head_circumference neck_circumference neck_width shoulder_width chest waist hip wrist arm_circumference thigh_circumference calf_circumference leg_length thigh_length calf_length foot_length foot_width hand_length arm_without_hand arm_with_hand forearm_without_hand forearm_with_hand upper_arm_length'.split(),
    '身高(不含头) 含头身高 头围 脖围 颈宽 肩宽 胸围 腰围 臀围 腕围 臂围 大腿围 小腿围 腿长 大腿长 小腿长 脚长 脚宽 手长 臂长(不含手) 臂长(含手) 小臂长(不含手) 小臂长(含手) 大臂长'.split(), strict=True))


class Measurement(models.Model):
    metric_code = models.CharField(max_length=32, choices=list(METRICS.items()))
    value_tenth_mm = models.PositiveIntegerField()
    note = models.TextField(blank=True)

    def format_mm(self):
        if self.value_tenth_mm % 10 == 0:
            return str(self.value_tenth_mm // 10)
        return f'{self.value_tenth_mm / 10:.1f}'

    def api_value_mm(self):
        if self.value_tenth_mm % 10 == 0:
            return self.value_tenth_mm // 10
        return round(self.value_tenth_mm / 10, 1)

    class Meta:
        abstract = True
        indexes = [models.Index(fields=['metric_code', 'value_tenth_mm'], name='%(class)s_range')]


class PartMeasurement(Measurement):
    part = models.ForeignKey(Part, on_delete=models.CASCADE, related_name='measurements')

    class Meta(Measurement.Meta):
        constraints = [models.UniqueConstraint(fields=['part', 'metric_code'], name='part_metric_unique')]


class SpecMeasurement(Measurement):
    spec = models.ForeignKey(EntitySpec, on_delete=models.CASCADE, related_name='measurements')

    def clean(self):
        if self.spec_id and self.spec.target_type not in ('project', 'doll'):
            raise ValidationError({'spec': 'Only projects and dolls can have measurements.'})

    class Meta(Measurement.Meta):
        constraints = [models.UniqueConstraint(fields=['spec', 'metric_code'], name='spec_metric_unique')]


class Tag(Named):
    target_type = models.CharField(max_length=12, choices=[(k, k) for k in CATALOG])
    category = models.ForeignKey(DictEntry, on_delete=models.PROTECT, limit_choices_to={'dict_type': DictType.TAG})
    normalized_name = models.CharField(max_length=600, editable=False)

    def clean(self):
        dict_kind(self, 'category', DictType.TAG)
        self.normalized_name = ' '.join(self.name.split()).casefold()
        if not self.normalized_name:
            raise ValidationError({'name': 'Tag name cannot be empty.'})

    def save(self, *args, **kwargs):
        self.clean()
        return super().save(*args, **kwargs)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['target_type', 'category', 'normalized_name'], name='tag_unique')]


class EntityTag(CatalogTarget):
    tag = models.ForeignKey(Tag, on_delete=models.CASCADE)
    is_recommended = models.BooleanField(default=False)

    def clean(self):
        super().clean()
        if self.tag_id and self.tag.target_type != self.target_type:
            raise ValidationError({'tag': 'Tag is not for this target type.'})

    class Meta:
        constraints = [models.UniqueConstraint(fields=['target_type', 'target_id', 'tag'], name='entity_tag_unique'),
                       models.CheckConstraint(condition=Q(target_type__in=CATALOG, target_id__gt=0), name='entity_tag_target_valid')]


class TagVote(models.Model):
    user = models.ForeignKey(USER, on_delete=models.CASCADE)
    entity_tag = models.ForeignKey(EntityTag, on_delete=models.CASCADE, related_name='votes')
    value = models.SmallIntegerField()
    weight = models.PositiveSmallIntegerField(default=1)

    class Meta:
        permissions = [('weighted_tag_vote', 'Can cast weighted tag votes')]
        constraints = [models.UniqueConstraint(fields=['user', 'entity_tag'], name='one_vote_per_user'),
                       models.CheckConstraint(condition=Q(value__in=[-1, 1], weight__gt=0), name='vote_valid')]


class Favorite(models.Model):
    user = models.ForeignKey(USER, on_delete=models.CASCADE, related_name='wiki_favorites')
    target_type = models.CharField(max_length=12, choices=[(k, k) for k in FAVORITABLE])
    target_id = models.PositiveBigIntegerField()

    def clean(self):
        target_exists(self, FAVORITABLE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'target_type', 'target_id'], name='favorite_unique'),
                       models.CheckConstraint(condition=Q(target_type__in=FAVORITABLE, target_id__gt=0), name='favorite_target_valid')]
        indexes = [models.Index(fields=['target_type', 'target_id'])]


class LoginTicket(models.Model):
    digest = models.CharField(max_length=64, primary_key=True)
    user = models.ForeignKey(USER, on_delete=models.CASCADE)
    password_stamp = models.CharField(max_length=128)
    expires_at = models.DateTimeField(db_index=True)


class EditUpload(models.Model):
    owner = models.ForeignKey(USER, on_delete=models.CASCADE)
    image = models.ForeignKey(Image, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)


class Revision(models.Model):
    client_id = models.UUIDField(null=True, blank=True)
    kind = models.CharField(max_length=12)
    target_id = models.PositiveBigIntegerField(default=0)
    base = models.CharField(max_length=64)
    before = models.JSONField()
    data = models.JSONField()
    summary = models.CharField(max_length=500, blank=True)
    author = models.ForeignKey(USER, on_delete=models.PROTECT, related_name='submissions')
    created_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=12, default='pending', db_index=True)
    reviewer = models.ForeignKey(USER, null=True, on_delete=models.PROTECT, related_name='reviews')
    reviewed_at = models.DateTimeField(null=True)
    comment = models.CharField(max_length=500, blank=True)

    class Meta:
        indexes = [models.Index(fields=['kind', 'target_id', 'status'])]
        constraints = [models.UniqueConstraint(fields=['author', 'client_id'], name='revision_author_client_unique')]


class LegacyIdentifier(models.Model):
    resource = models.CharField(max_length=24)
    source = models.CharField(max_length=24)
    key = models.CharField(max_length=250)
    target_id = models.PositiveBigIntegerField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=['resource', 'source', 'key'], name='legacy_identifier_unique')]
