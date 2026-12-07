from django.contrib import admin
from django.utils import timezone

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
    list_display = ('id', 'content_type', 'size', 'sha256')
    readonly_fields = ('key', 'content_type', 'size', 'sha256')

    def get_queryset(self, request):
        return super().get_queryset(request).filter(is_catalog=True)

    def has_add_permission(self, request):
        return False  # Use the staff upload endpoint; object-store failure is handled there.

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


class EvidenceAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(m.LegacyRecord)
class LegacyRecordAdmin(EvidenceAdmin):
    list_display = ('table', 'old_id', 'issues')
    list_filter = ('table',)
    search_fields = ('=old_id', 'issues')


@admin.register(m.LegacyIdentifier)
class LegacyIdentifierAdmin(EvidenceAdmin):
    list_display = ('resource', 'source', 'key', 'target_id')
    list_filter = ('resource', 'source')
    search_fields = ('key', '=target_id')
admin.site.register([m.EntitySpec, m.SpecTerm, m.SpecVariant, m.SpecMeasurement, m.PartMeasurement, m.Tag, m.EntityTag])
