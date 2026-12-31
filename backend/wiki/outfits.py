"""Community read model and atomic whole-plan edits. No catalog or warehouse writes."""
import base64

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection, transaction
from django.db.models import Count, Exists, IntegerField, OuterRef, Q, Value
from django.shortcuts import get_object_or_404
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response

from . import models as m, queries as q
from .api import PlanPartSerializer, PlanSerializer
from .images import image_preview
from .maintenance import ImageJSON
from .revisions import require, valid_id


def likes_ready():
    # A pre-0006 installation can still browse and edit without pretending likes were saved.
    return m.PlanLike._meta.db_table in connection.introspection.table_names()


def with_photo(fields):
    data = dict(fields)
    if 'image_content' in data:
        try:
            raw = base64.b64decode(data.pop('image_content'), validate=True)
        except (ValueError, TypeError):
            raise ValidationError('图片格式无效')
        data['upload'] = SimpleUploadedFile('photo', raw)
    return data


def save_bundle(user, data, plan=None):
    items = data.get('items')
    require(isinstance(items, list), '请检查部件清单')
    if plan:
        require(data.get('updated_at') == PlanSerializer(plan).data['updated_at'], '方案已经变化，请重新打开')
    serializer = PlanSerializer(plan, data=with_photo(data))
    serializer.is_valid(raise_exception=True)
    plan = serializer.save(owner=user)
    existing = {item.pk: item for item in plan.items.all()}
    for order, fields in enumerate(items):
        require(isinstance(fields, dict))
        item = None
        if fields.get('id') is not None:
            require(valid_id(fields['id']) and fields['id'] in existing, '条目已变化，请重新打开')
            item = existing.pop(fields['id'])
        line = PlanPartSerializer(item, data=with_photo(fields))
        line.is_valid(raise_exception=True)
        line.save(plan=plan, sort_order=order)
    if existing:
        plan.items.filter(pk__in=existing).delete()
    return plan


class OutfitView(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticatedOrReadOnly]
    parser_classes = [ImageJSON]
    serializer_class = PlanSerializer

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if 'pk' in kwargs and not valid_id(int(kwargs['pk'])):
            raise NotFound()

    def get_queryset(self):
        user = self.request.user
        plans = q.visible(m.Plan, user).select_related('owner__wiki_profile', 'image')
        favorites = m.Favorite.objects.filter(user_id=user.pk, target_type='plan', target_id=OuterRef('pk'))
        plans = q.with_favorite_count(plans).annotate(saved=Exists(favorites))
        if likes_ready():
            plans = plans.annotate(like_count=Count('likes'), liked=Exists(
                m.PlanLike.objects.filter(plan_id=OuterRef('pk'), user_id=user.pk)))
        else:
            plans = plans.annotate(like_count=Value(None, output_field=IntegerField()), liked=Value(False))
        return plans.order_by('-updated_at', '-id')

    def summary(self, plan):
        profile = getattr(plan.owner, 'wiki_profile', None)
        author = (profile and profile.nickname) or f'玩家 {plan.owner_id}'
        return {**PlanSerializer(plan).data, 'author': author, 'mine': plan.owner_id == self.request.user.pk,
                'saved': plan.saved, 'liked': plan.liked, 'like_count': plan.like_count}

    def list(self, request):
        params = request.query_params
        plans = self.get_queryset()
        scope = params.get('scope')
        if 'author' in params:
            author = params['author']
            require(not scope and author.isascii() and author.isdigit() and len(author) <= 19 and valid_id(int(author)))
            plans = plans.filter(owner_id=author, is_public=True, is_enabled=True, owner__is_active=True)
        elif scope == 'mine':
            plans = plans.filter(owner_id=request.user.pk)
        elif scope == 'saved':
            plans = plans.filter(saved=True)
        else:
            plans = plans.filter(is_public=True, is_enabled=True, owner__is_active=True)
        if part := params.get('part'):
            require(part.isascii() and part.isdigit() and len(part) <= 19 and valid_id(int(part)))
            plans = plans.filter(Exists(m.PlanPart.objects.filter(plan_id=OuterRef('pk'),
                                   part_id__in=q.visible(m.Part).filter(pk=part))))
        if term := params.get('q', '').strip():
            plans = plans.filter(Q(name__icontains=term) | Q(description__icontains=term))
        if params.get('sort') == 'popular':
            plans = plans.order_by('-like_count', '-updated_at', '-id')
        page = self.paginate_queryset(plans)
        if scope == 'mine':
            from django.db.models import prefetch_related_objects
            prefetch_related_objects(page, 'items')
        return self.get_paginated_response([
            {**self.summary(plan), **({'parts': [x.part_id for x in plan.items.all() if x.part_id]}
                                     if scope == 'mine' else {})} for plan in page
        ])

    @action(detail=False, methods=['post'])
    @transaction.atomic
    def append(self, request):
        """Append to every selected plan or none; never rewrite existing items."""
        plan_ids, part_ids = request.data.get('plans'), request.data.get('parts')
        for ids in (plan_ids, part_ids):
            require(isinstance(ids, list) and ids and all(map(valid_id, ids)) and len(set(ids)) == len(ids))
        plans = list(q.visible(m.Plan, request.user).select_for_update().filter(
            owner=request.user, pk__in=plan_ids).order_by('pk'))
        require(len(plans) == len(plan_ids), '方案不可用')
        require(q.visible(m.Part).filter(pk__in=part_ids).count() == len(part_ids), '部件不可用')
        for plan in plans:
            last = plan.items.order_by('-sort_order').first()
            start = last.sort_order + 1 if last else 0
            m.PlanPart.objects.bulk_create([
                m.PlanPart(plan=plan, part_id=part, sort_order=start + i) for i, part in enumerate(part_ids)
            ])
            plan.save(update_fields=['updated_at'])
        return Response(status=204)

    def retrieve(self, request, pk=None):
        plan = self.get_object()
        items = plan.items.select_related('custom_image')
        if plan.owner_id != request.user.pk:
            items = items.filter(Q(part=None) | Q(part_id__in=q.visible(m.Part)))
        return Response({**self.summary(plan), 'items': PlanPartSerializer(items, many=True).data})

    @transaction.atomic
    def create(self, request):
        plan = save_bundle(request.user, request.data)
        return Response({'id': plan.pk}, status=201)

    @transaction.atomic
    def update(self, request, pk=None):
        plan = get_object_or_404(q.visible(m.Plan, request.user), owner=request.user, pk=pk)
        save_bundle(request.user, request.data, plan)
        return Response({'id': plan.pk})

    @action(detail=True, permission_classes=[IsAuthenticated])
    def photo(self, request, pk=None):
        plan = get_object_or_404(q.visible(m.Plan, request.user), owner=request.user, pk=pk)
        if item := request.query_params.get('item'):
            if not item.isascii() or not item.isdigit() or len(item) > 19 or not valid_id(int(item)):
                raise NotFound()
            return image_preview(request, get_object_or_404(plan.items, pk=item).custom_image)
        return image_preview(request, plan.image)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def react(self, request, pk=None):
        plan = get_object_or_404(q.visible(m.Plan, request.user), pk=pk)
        kind, active = request.data.get('kind'), request.data.get('active')
        require(kind in ('like', 'save') and isinstance(active, bool))
        if kind == 'like':
            require(likes_ready(), '点赞暂未开放')
            model, target = m.PlanLike, {'plan': plan}
        else:
            model, target = m.Favorite, {'target_type': 'plan', 'target_id': plan.pk}
        if active:
            model.objects.get_or_create(user=request.user, **target)
        else:
            model.objects.filter(user=request.user, **target).delete()
        return Response(self.summary(self.get_queryset().get(pk=plan.pk)))
