"""Community labels use the existing review queue for new vocabulary only."""
from hashlib import sha256

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import models as m
from .queries import visible
from .revisions import require, valid_id


def categories():
    return m.DictEntry.objects.filter(dict_type=m.DictType.TAG, is_enabled=True).order_by('sort_order', 'id')


def attach(target, tag, user):
    link, _ = m.EntityTag.objects.get_or_create(**target, tag=tag)
    m.TagVote.objects.get_or_create(entity_tag=link, user=user, defaults={'value': 1})


def approve(row):
    data = row.data
    kind = data['kind']
    require(row.author.is_active and visible(m.CATALOG[kind]).filter(pk=row.target_id).exists())
    category = get_object_or_404(categories(), pk=data['category_id'])
    tag, _ = m.Tag.objects.get_or_create(target_type=kind, category=category,
        normalized_name=data['name'].casefold(), defaults={'name': data['name']})
    attach(dict(target_type=kind, target_id=row.target_id), tag, row.author)


@api_view(['GET', 'POST'])
@transaction.atomic
def manage(request, kind, pk):
    require(kind in m.CATALOG and valid_id(pk))
    obj = get_object_or_404(visible(m.CATALOG[kind]), pk=pk)
    target = dict(target_type=kind, target_id=pk)
    links = m.EntityTag.objects.filter(**target)
    tags = m.Tag.objects.filter(target_type=kind, category__in=categories())
    if request.method == 'GET':
        votes = m.TagVote.objects.filter(user=request.user, entity_tag__in=links)
        result = {'votes': dict(votes.values_list('entity_tag_id', 'value'))}
        if 'choices' in request.GET:
            result.update(categories=list(categories().values('id', 'name')),
                options=list(tags.exclude(pk__in=links.values('tag_id')).order_by('name').values('id', 'name', 'category_id')))
        return Response(result)
    body = request.data
    require(isinstance(body, dict))
    if 'tag_id' in body:
        require(valid_id(body['tag_id']))
        tag = get_object_or_404(tags, pk=body['tag_id'])
    else:
        require(valid_id(body.get('category_id')) and isinstance(body.get('name'), str))
        category = get_object_or_404(categories(), pk=body['category_id'])
        name = ' '.join(body['name'].split())
        require(0 < len(name) <= 200, '请输入标签名称，最多 200 字')
        tag = tags.filter(category=category, normalized_name=name.casefold()).first()
        if not tag:
            data = dict(kind=kind, name=name, category_id=category.pk, category=category.name, target=obj.name)
            fingerprint = sha256(f'{kind}:{category.pk}:{name.casefold()}'.encode()).hexdigest()
            m.Revision.objects.get_or_create(kind='tag', target_id=pk, author=request.user, status='pending',
                base=fingerprint, defaults={'before': {}, 'data': data})
            return Response({'pending': True}, status=202)
    require(not links.filter(tag=tag).exists(), '这个标签已添加')
    attach(target, tag, request.user)
    return Response({'pending': False}, status=201)
