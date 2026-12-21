from decimal import Decimal

from django import forms
from django.contrib import admin
from django.utils import timezone
from django.urls import path, reverse
from django.utils.html import format_html
from django.http import Http404
from django.shortcuts import get_object_or_404
from .api import serve_image

from . import models as m


@admin.action(description='软删除选中记录')
def soft_delete(modeladmin, request, queryset):
    queryset.update(deleted_at=timezone.now())


class CatalogAdmin(admin.ModelAdmin):
    list_display = ('id', 'name', 'is_enabled', 'deleted_at')
    list_filter = ('is_enabled',)
    search_fields = ('name',)
    actions = (soft_delete,)

    def has_delete_permission(self, request, obj=None):
        return False


class BrandAccountInline(admin.TabularInline):
    model = m.BrandAccount
    extra = 0


class DollImageInline(admin.TabularInline):
    model = m.DollImage
    extra = 0


class DollPartInline(admin.TabularInline):
    model = m.DollPart
    extra = 0
    autocomplete_fields = ('part',)


class ProjectPartInline(admin.TabularInline):
    model = m.ProjectPart
    extra = 0
    autocomplete_fields = ('part',)


@admin.register(m.Brand)
class BrandAdmin(CatalogAdmin):
    inlines = (BrandAccountInline,)


@admin.register(m.Project)
class ProjectAdmin(CatalogAdmin):
    autocomplete_fields = ('brand',)
    inlines = (ProjectPartInline,)


@admin.register(m.Doll)
class DollAdmin(CatalogAdmin):
    autocomplete_fields = ('project',)
    inlines = (DollImageInline, DollPartInline)


@admin.register(m.Part)
class PartAdmin(CatalogAdmin):
    list_filter = ('is_enabled', 'part_type')


@admin.register(m.DictEntry)
class DictAdmin(admin.ModelAdmin):
    list_display = ('dict_type', 'dict_code', 'name', 'is_enabled')
    list_filter = ('dict_type', 'is_enabled')
    search_fields = ('name', 'dict_code')
    readonly_fields = ()

    def get_readonly_fields(self, request, obj=None):
        return ('dict_type', 'dict_code') if obj else ()

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(m.Image)
class ImageAdmin(admin.ModelAdmin):
    list_display = ('id', 'content_type', 'size', 'sha256', 'references')
    readonly_fields = ('key', 'content_type', 'size', 'sha256', 'references', 'preview')

    def get_urls(self):
        return [path('<int:pk>/preview/', self.admin_site.admin_view(self.download),
                     name='wiki_image_preview')] + super().get_urls()

    def download(self, request, pk):
        image = get_object_or_404(self.get_queryset(request), pk=pk)
        if not self.has_view_permission(request, image):
            raise Http404
        return serve_image(request, image)

    @admin.display(description='预览')
    def preview(self, image):
        return format_html('<img src="{}" width="320" alt="">',
                           reverse('admin:wiki_image_preview', args=[image.pk]))

    @admin.display(description='目录引用')
    def references(self, image):
        return ', '.join(f'{model.__name__} #{pk}'
                         for model in (m.Brand, m.Project, m.Doll, m.Part, m.DollImage)
                         for pk in model.objects.filter(image=image).values_list('pk', flat=True)) or '未引用'

    def get_queryset(self, request):
        return super().get_queryset(request).filter(is_catalog=True)

    def has_add_permission(self, request):
        return False  # Use the staff upload endpoint; object-store failure is handled there.

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class ReadOnlyAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(m.LegacyIdentifier)
class LegacyIdentifierAdmin(ReadOnlyAdmin):
    list_display = ('resource', 'source', 'key', 'target_id')
    list_filter = ('resource', 'source')
    search_fields = ('key', '=target_id')


class MeasurementForm(forms.ModelForm):
    value_mm = forms.DecimalField(label='尺寸（mm）', decimal_places=1, max_digits=10,
                                  min_value=Decimal('0'), max_value=Decimal('214748364.7'),
                                  help_text='以毫米录入，最多一位小数；未知尺寸无需添加记录。')

    class Meta:
        exclude = ('value_tenth_mm',)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if self.instance.value_tenth_mm is not None:
            self.initial['value_mm'] = self.instance.format_mm()

    def clean_value_mm(self):
        value = self.cleaned_data['value_mm']
        self.instance.value_tenth_mm = int(value * 10)
        return value


class MeasurementAdmin(admin.ModelAdmin):
    form = MeasurementForm
    list_filter = ('metric_code',)

    @admin.display(description='尺寸（mm）', ordering='value_tenth_mm')
    def millimeters(self, obj):
        return obj.format_mm()


@admin.register(m.PartMeasurement)
class PartMeasurementAdmin(MeasurementAdmin):
    list_display = ('part', 'metric_code', 'millimeters', 'note')
    autocomplete_fields = ('part',)


@admin.register(m.SpecMeasurement)
class SpecMeasurementAdmin(MeasurementAdmin):
    list_display = ('spec', 'metric_code', 'millimeters', 'note')


admin.site.register([m.EntitySpec, m.SpecTerm, m.Tag, m.EntityTag])
