from io import BytesIO

from django import forms
from django.contrib import admin
from django.contrib.auth.admin import GroupAdmin as DjangoGroupAdmin, UserAdmin as DjangoUserAdmin
from django.contrib.auth.models import Group, User
from django.db.models import Exists, OuterRef
from django.utils.html import format_html
from PIL import Image, ImageOps, UnidentifiedImageError
from unfold.admin import ModelAdmin, TabularInline
from unfold.forms import AdminPasswordChangeForm, UserChangeForm, UserCreationForm
from unfold.widgets import UnfoldAdminFileFieldWidget, UnfoldBooleanWidget

from .admin_tables import (BOOLEAN, DETAIL_COLUMNS, DETAIL_LABELS, METRIC_COLUMNS, METRIC_LABELS, YES_NO,
                           TableTools, display_value, image_preview)
from .models import Brand, Doll, DollPart, Kind, Part, PartImage, Plan, PlanItem, Project, Review

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 12_000_000


class PartForm(forms.ModelForm):
    # Validate dimensions/format before Pillow decodes the raster.
    photo = forms.FileField(label='上传或替换图片', required=False, widget=UnfoldAdminFileFieldWidget,
                            help_text='JPEG、PNG、WebP，最多 5 MiB / 1200 万像素；统一转为 JPEG 后写入 SQLite。')
    clear_photo = forms.BooleanField(label='删除当前图片', required=False, widget=UnfoldBooleanWidget)

    class Meta:
        model = Part
        fields = ('kind', 'series', 'name', 'source_project', 'review', 'review_note', 'details', 'photo', 'clear_photo')

    def clean(self):
        data = super().clean()
        if data.get('photo') and data.get('clear_photo'):
            raise forms.ValidationError('不能同时上传和删除图片。')
        return data

    def clean_kind(self):
        value = self.cleaned_data['kind']
        if not self.instance._state.adding and value != self.instance.kind:
            raise forms.ValidationError('已有部件不能变更分类。')
        return value

    def clean_photo(self):
        upload = self.cleaned_data['photo']
        if upload is None:
            return None
        if upload.size > MAX_BYTES:
            raise forms.ValidationError('图片不得超过 5 MiB。')
        try:
            with Image.open(upload, formats=('JPEG', 'PNG', 'WEBP')) as original:
                if original.width * original.height > MAX_PIXELS or getattr(original, 'is_animated', False):
                    raise forms.ValidationError('仅接受 1200 万像素以内的静态图片。')
                original.load()
                image = ImageOps.exif_transpose(original)
                image.thumbnail((2048, 2048))
                # Flatten transparency; write a new image without user metadata.
                rgba = image.convert('RGBA')
                rgb = Image.new('RGB', image.size, 'white')
                rgb.paste(rgba, mask=rgba.getchannel('A'))
                output = BytesIO()
                rgb.save(output, format='JPEG', quality=88)
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as exc:
            raise forms.ValidationError('无法读取图片；仅接受有效的 JPEG、PNG 或 WebP。') from exc
        return output.getvalue()


@admin.register(Part)
class PartAdmin(TableTools, ModelAdmin):
    form = PartForm
    list_display = ('id', 'name', 'table_photo', 'kind', 'series', 'source_project',
                    *DETAIL_COLUMNS, *METRIC_COLUMNS, 'other_details', 'review', 'review_note', 'legacy_keys')
    list_display_links = ('id', 'name')
    table_filters = (
        ('分类', 'kind__exact', Kind.choices),
        ('归属判定', 'review__exact', Review.choices),
        ('来源企划', 'source_project__isnull', YES_NO),
        ('图片', 'partimage__isnull', YES_NO),
    )
    list_select_related = ('source_project__brand',)
    autocomplete_fields = ('source_project',)
    search_fields = ('name', 'series', '=id', 'details', 'source_project__name', 'source_project__brand__name',
                     'review_note', 'legacy_mappings__key')
    search_help_text = 'ID、款名、企划、字段内容、历史标识'
    readonly_fields = ('id', 'current_photo', 'legacy_keys')
    list_per_page = 30
    table_media_included = True

    class Media:
        css = {'all': ('catalog/admin-table.css',)}
        js = ('catalog/part-preview.js',)

    def get_queryset(self, request):
        return (super().get_queryset(request).prefetch_related('legacy_mappings')
                .annotate(has_part_image=Exists(PartImage.objects.filter(part_id=OuterRef('pk')))))

    @admin.display(description='其他详情', empty_value='—')
    def other_details(self, part):
        if not isinstance(part.details, dict):
            return display_value(part.details)
        extra = {k: v for k, v in part.details.items() if k not in DETAIL_LABELS and k != 'metrics'}
        metrics = part.details.get('metrics')
        if isinstance(metrics, dict):
            rest = {k: v for k, v in metrics.items() if k not in METRIC_LABELS}
            if rest:
                extra['metrics'] = rest
        elif 'metrics' in part.details:
            extra['metrics'] = metrics
        value = display_value(extra) if extra else None
        return format_html('<span class="part-cell-value">{}</span>', value) if value else None
    fieldsets = (
        ('基本资料', {'fields': ('kind', 'name', 'series', 'source_project', 'details')}),
        ('实物图片', {'fields': ('current_photo', 'photo', 'clear_photo')}),
        ('归属复核与历史标识', {'fields': ('review', 'review_note', 'id', 'legacy_keys')}),
    )

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if data := form.cleaned_data.get('photo'):
            PartImage.objects.update_or_create(part=obj, defaults={'data': data, 'content_type': 'image/jpeg'})
        elif form.cleaned_data.get('clear_photo'):
            PartImage.objects.filter(part=obj).delete()

    @admin.display(description='当前图片')
    def current_photo(self, part):
        if part and not part._state.adding and part.has_part_image:
            return image_preview(part, large=True)
        return '—'

    @admin.display(description='图片')
    def table_photo(self, part):
        return image_preview(part) if part.has_part_image else '—'

    @admin.display(description='历史标识（只读）')
    def legacy_keys(self, part):
        if not part or part._state.adding:
            return '—'
        mappings = sorted(part.legacy_mappings.all(), key=lambda m: (m.source, m.key))
        value = '、'.join(f'{m.get_source_display()}：{m.key}' for m in mappings)
        return format_html('<span class="part-cell-value">{}</span>', value) if value else '—'


@admin.register(Brand)
class BrandAdmin(TableTools, ModelAdmin):
    table_filters = (('关联企划', 'projects__isnull', YES_NO),)
    search_fields = ('name',)
    list_display = ('name', 'id')


@admin.register(Project)
class ProjectAdmin(TableTools, ModelAdmin):
    table_filters = (('品牌归属', 'brand__isnull', YES_NO), ('关联人偶', 'dolls__isnull', YES_NO))
    search_fields = ('name', 'brand__name')
    list_display = ('name', 'brand', 'id')
    autocomplete_fields = ('brand',)


class StockInline(TabularInline):
    model = DollPart
    autocomplete_fields = ('part',)
    extra = 0


@admin.register(Doll)
class DollAdmin(TableTools, ModelAdmin):
    table_filters = (('企划归属', 'project__isnull', YES_NO), ('原装部件', 'stock_items__isnull', YES_NO))
    search_fields = ('name', 'project__name')
    list_display = ('name', 'project', 'id')
    list_select_related = ('project__brand',)
    autocomplete_fields = ('project',)
    inlines = (StockInline,)


class PlanItemsInline(TabularInline):
    model = PlanItem
    readonly_fields = ('slot', 'part', 'position')
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Plan)
class PlanAdmin(TableTools, ModelAdmin):
    table_filters = (('包含部件', 'items__isnull', YES_NO),)
    list_display = ('name', 'owner', 'updated_at', 'id')
    search_fields = ('name', 'owner__username')
    readonly_fields = ('id', 'owner', 'name', 'updated_at', 'phase1_uuid')
    inlines = (PlanItemsInline,)

    @admin.display(description='第一阶段方案 UUID')
    def phase1_uuid(self, plan):
        mapping = getattr(plan, 'legacy_mapping', None)
        return mapping.old_uuid if mapping else '—'

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.unregister(User)
admin.site.unregister(Group)


@admin.register(User)
class UserAdmin(TableTools, DjangoUserAdmin, ModelAdmin):
    list_filter = ()
    table_filters = (('启用', 'is_active__exact', BOOLEAN), ('后台人员', 'is_staff__exact', BOOLEAN),
                     ('超级用户', 'is_superuser__exact', BOOLEAN))
    form = UserChangeForm
    add_form = UserCreationForm
    change_password_form = AdminPasswordChangeForm


@admin.register(Group)
class GroupAdmin(TableTools, DjangoGroupAdmin, ModelAdmin):
    table_filters = (('已分配权限', 'permissions__isnull', YES_NO),)
