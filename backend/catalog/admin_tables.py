import json

from django.contrib import admin
from unfold.views import ChangeList
from django.urls import reverse
from django.utils.html import format_html


class TableChangeList(ChangeList):
    def get_filters_params(self, params=None):
        values = super().get_filters_params(params)
        for _, key, _ in self.model_admin.table_filters:
            if values.get(key) == ['']:
                values.pop(key)
        return values


class TableTools:
    """Use normal Django changelist queries with a single inline search/filter form."""
    change_list_template = 'catalog/admin/table.html'
    table_filters = ()

    def get_changelist(self, request, **kwargs):
        return TableChangeList

    def lookup_allowed(self, lookup, value, request=None):
        return any(key == lookup for _, key, _ in self.table_filters) or super().lookup_allowed(lookup, value, request)

    def changelist_view(self, request, extra_context=None):
        filters = [
            {'label': label, 'key': key, 'options': options,
             'selected': request.GET.get(key, '')}
            for label, key, options in self.table_filters
        ]
        return super().changelist_view(request, {
            **(extra_context or {}), 'table_filters': filters,
            'table_order': request.GET.get('o', ''),
        })


YES_NO = (('False', '有'), ('True', '无'))
BOOLEAN = (('1', '是'), ('0', '否'))

METRIC_LABELS = {
    'height': '不含头身高', 'heightWithHead': '含头身高', 'neck': '脖围', 'neckWidth': '脖宽',
    'shoulder': '肩宽', 'arm': '不含手臂长', 'armWithHand': '含手臂长', 'hand': '手长',
    'wrist': '腕围', 'armCircumference': '臂围', 'chest': '胸围', 'waist': '腰围', 'hip': '臀围',
    'thighCircumference': '大腿围', 'calfCircumference': '小腿围', 'leg': '腿长',
    'thighLength': '大腿长', 'calfLength': '小腿长', 'foot': '脚长', 'footWidth': '脚宽',
}
DETAIL_LABELS = {
    'size': '规格', 'skin': '肤色', 'gender': '性别', 'mechanism': '结构', 'material': '材质',
    'special': '特体类型', 'parts': '配件备注', 'head': '头围 / 头部', 'headReference': '系列头围参考',
    'blankHead': '空白植发头', 'color': '发色', 'colorDetail': '发色备注', 'front': '前发', 'back': '后发',
    'type': '面妆类型', 'eye': '眼色', 'hair': '发型', 'note': '备注', 'source': '资料来源', 'sourceRow': '原表行号',
}


def display_value(value):
    if value is None or value == '':
        return None
    if isinstance(value, (dict, list, bool)):
        if isinstance(value, list) and value and all(isinstance(item, str) for item in value):
            return '、'.join(value)
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def detail_column(key, label, *, metric=False):
    @admin.display(description=label)
    def column(part):
        data = part.details if isinstance(part.details, dict) else {}
        if metric:
            data = data.get('metrics')
        value = display_value(data.get(key)) if isinstance(data, dict) else None
        return format_html('<span class="part-cell-value">{}</span>', value) if value is not None else None
    column.__name__ = f'{"metric" if metric else "detail"}_{key}'
    return column


DETAIL_COLUMNS = tuple(detail_column(k, label) for k, label in DETAIL_LABELS.items())
METRIC_COLUMNS = tuple(detail_column(k, f'{label} (cm)', metric=True) for k, label in METRIC_LABELS.items())


def image_preview(part, *, large=False):
    url = reverse('catalog-image', args=[part.pk])
    caption = part.name or part.series or f'Part {part.pk}'
    return format_html(
        '<button type="button" class="part-preview {}" data-part-preview="{}" '
        'aria-label="放大图片：{}"><img src="{}" alt="{}" loading="lazy" decoding="async"></button>',
        'part-preview-large' if large else '', url, caption, url, caption,
    )
