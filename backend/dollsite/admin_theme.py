from django.urls import reverse_lazy


def link(title, icon, app, model):
    return {
        'title': title,
        'icon': icon,
        'link': reverse_lazy(f'admin:{app}_{model}_changelist'),
        'permission': lambda request: any(request.user.has_perm(f'{app}.{action}_{model}')
                                          for action in ('view', 'change')),
    }


UNFOLD = {
    'SITE_TITLE': 'DollDocument',
    'SITE_HEADER': '人偶档案',
    'SITE_SUBHEADER': '管理后台',
    'SITE_SYMBOL': 'inventory_2',
    'SIDEBAR': {
        'show_search': False,
        'navigation': [
            {'items': [{'title': '概览', 'icon': 'dashboard', 'link': reverse_lazy('admin:index')}]},
            {'title': 'Catalog · 图鉴', 'separator': True, 'items': [
                link('Parts', 'category', 'catalog', 'part'),
                link('人偶', 'face', 'catalog', 'doll'),
                link('企划', 'folder', 'catalog', 'project'),
                link('品牌', 'sell', 'catalog', 'brand'),
            ]},
            {'title': '搭配', 'separator': True, 'items': [link('方案', 'checklist', 'catalog', 'plan')]},
            {'title': '系统', 'separator': True, 'items': [
                link('用户', 'person', 'auth', 'user'),
                link('权限组', 'groups', 'auth', 'group'),
            ]},
        ],
    },
}
