import base64
from contextlib import contextmanager

from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, MultiPartParser

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as ModelError
from django.db import transaction
from django.db.models import F, Q
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action, api_view, parser_classes, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response

from . import models as m, queries as q
from .revisions import valid_id
from .storage import MAX_BYTES, save_image
from .maintenance import ImageJSON, image_preview


def image_url(kind, obj, field='image_id'):
    return reverse('reference-image', args=[kind, obj.pk]) if getattr(obj, field) else None


@contextmanager
def image_transaction(upload=None, *, is_catalog=False):
    try:
        with transaction.atomic():
            if upload and upload.size > MAX_BYTES:
                raise ValidationError({'upload': 'Image exceeds 10 MiB.'})
            yield save_image(upload.read(), is_catalog=is_catalog) if upload else None
    except Exception as exc:
        if isinstance(exc, ModelError):
            raise ValidationError(exc.message_dict if hasattr(exc, 'message_dict') else exc.messages) from exc
        raise


def validate_save(obj):
    obj.full_clean()
    obj.save()
    return obj


class ImageWriteSerializer(serializers.ModelSerializer):
    upload = serializers.FileField(write_only=True, required=False)
    remove_image = serializers.BooleanField(write_only=True, required=False)
    image_field = 'image'

    def persist(self, obj, values):
        upload = values.pop('upload', None)
        remove = values.pop('remove_image', False)
        if upload and remove:
            raise ValidationError({'upload': 'Cannot upload and remove an image in the same request.'})
        with image_transaction(upload) as image:
            if image or remove:
                setattr(obj, self.image_field, image)
            for field, value in values.items():
                setattr(obj, field, value)
            return validate_save(obj)

    def create(self, values):
        return self.persist(self.Meta.model(), values)

    def update(self, obj, values):
        return self.persist(obj, values)


class CatalogView(viewsets.ReadOnlyModelViewSet):
    permission_classes = [AllowAny]

    def get_queryset(self):
        qs = q.with_favorite_count(q.visible(self.model)).order_by('id')
        if self.action == 'list':
            if name := self.request.query_params.get('q'):
                qs = qs.filter(name__icontains=name)
            if self.model in m.CATALOG.values():
                qs = q.matches_metrics(qs, self.model, self.request.query_params.getlist('size'))
        return qs

    def get_serializer_class(self):
        return CatalogSerializer

    def get_serializer(self, *args, **kwargs):
        kwargs.setdefault('detail', self.action == 'retrieve')
        return super().get_serializer(*args, **kwargs)


class CatalogSerializer(serializers.BaseSerializer):
    def __init__(self, *args, detail=False, **kwargs):
        self.detail = detail
        super().__init__(*args, **kwargs)

    def to_representation(self, obj):
        kind = obj._meta.model_name
        data = {'id': obj.pk, 'name': obj.name, 'image_url': image_url(kind, obj)}
        data['favorite_count'] = obj.favorite_count
        if kind == 'brand':
            projects = q.visible(m.Project).filter(brand_id=obj.pk)
            data.update(established_at=obj.established_at, project_count=projects.count(),
                        doll_count=q.visible(m.Doll).filter(Q(brand_id=obj.pk) | Q(project_id__in=projects)).count())
            if self.detail:
                data['description'] = obj.description
                data['accounts'] = list(obj.accounts.order_by('id').values('platform', 'url'))
        elif kind == 'project':
            dolls = q.visible(m.Doll).filter(project_id=obj.pk)
            parts = q.parts_of(kind, obj.pk)
            data.update(brand_id=obj.brand_id, disclosed_at=obj.disclosed_at, sale_at=obj.sale_at,
                        doll_count=dolls.exclude(is_extra=True).count(), extra_doll_count=dolls.filter(is_extra=True).count(),
                        part_count=parts.count())
            if self.detail:
                data.update(doll_ids=list(dolls.order_by('id').values_list('id', flat=True)),
                            part_ids=list(parts.order_by('id').values_list('id', flat=True)))
        elif kind == 'doll':
            data.update(project_id=obj.project_id, brand_id=obj.brand_id or (obj.project.brand_id if obj.project_id else None),
                        is_extra=obj.is_extra, extra_type=obj.extra_type, is_secret=obj.is_secret,
                        secret_tier=obj.secret_tier, is_carded=obj.is_carded,
                        is_blind_box=obj.is_blind_box, probability=obj.probability)
            if self.detail:
                data.update(description=obj.description,
                            part_ids=list(q.parts_of(kind, obj.pk).order_by('id').values_list('id', flat=True)),
                            detail_images=[{'id': x.pk, 'image_url': image_url('doll-detail', x), 'sort_order': x.sort_order}
                                           for x in obj.detail_images.order_by('sort_order', 'id')])
        elif kind == 'part':
            data['brand_id'] = obj.brand_id
            data['part_type'] = q.term_data(obj.part_type)
            if self.detail:
                ids = set(q.visible(m.Part).filter(id__in=obj.related_part_ids).values_list('id', flat=True))
                data.update(related_part_ids=[x for x in obj.related_part_ids if x in ids], measurements=q.measurements(obj))
        if kind in m.CATALOG and self.detail:
            data.update(spec=q.specification(kind, obj.pk), tags=q.tags(kind, obj.pk))
        return data


class BrandView(CatalogView):
    model = m.Brand


class ProjectView(CatalogView):
    model = m.Project


class DollView(CatalogView):
    model = m.Doll

    def get_queryset(self):
        return super().get_queryset().select_related('project')


class PartView(CatalogView):
    model = m.Part

    def get_queryset(self):
        return super().get_queryset().select_related('part_type')

    @action(detail=True)
    def plans(self, request, pk=None):
        part = self.get_object()
        plans = q.with_favorite_count(q.visible(m.Plan, request.user).filter(items__part=part)).distinct().order_by('id')
        return self.get_paginated_response(PlanSerializer(self.paginate_queryset(plans), many=True).data)


class PlanSerializer(ImageWriteSerializer):
    image_url = serializers.SerializerMethodField()
    favorite_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = m.Plan
        fields = ['id', 'owner_id', 'name', 'description', 'is_public', 'updated_at', 'image_url', 'upload',
                  'remove_image', 'favorite_count']
        read_only_fields = ['owner_id', 'updated_at']

    def create(self, values):
        # Only new submissions default to public. Never change visibility during editing.
        values.setdefault('is_public', True)
        return super().create(values)

    def get_image_url(self, obj):
        return image_url('plan', obj)


class PlanView(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticatedOrReadOnly]
    serializer_class = PlanSerializer

    def get_queryset(self):
        user = self.request.user
        qs = q.with_favorite_count(q.visible(m.Plan, user)).order_by('-updated_at', 'id')
        if self.request.method not in ('GET', 'HEAD', 'OPTIONS'):
            qs = qs.filter(owner=user)
        if self.action == 'list' and self.request.query_params.get('mine') == '1':
            qs = qs.filter(owner=user) if user.is_authenticated else qs.none()
        return qs

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    def perform_destroy(self, obj):
        m.Plan.objects.filter(pk=obj.pk).update(deleted_at=timezone.now())


class PlanPartSerializer(ImageWriteSerializer):
    image_field = 'custom_image'
    image_url = serializers.SerializerMethodField()
    part = serializers.PrimaryKeyRelatedField(queryset=m.Part.objects.none(), required=False, allow_null=True)

    def get_fields(self):
        fields = super().get_fields()
        fields['part'].queryset = q.visible(m.Part)
        return fields

    class Meta:
        model = m.PlanPart
        fields = ['id', 'part', 'custom_name', 'custom_type', 'description', 'quantity', 'sort_order',
                  'image_url', 'upload', 'remove_image']
        extra_kwargs = {'quantity': {'min_value': 1}}

    def get_image_url(self, obj):
        return image_url('plan-item', obj, 'custom_image_id')


class PlanPartView(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticatedOrReadOnly]
    serializer_class = PlanPartSerializer

    def plan(self):
        if not hasattr(self, '_plan'):
            plans = q.visible(m.Plan, self.request.user)
            if self.request.method not in ('GET', 'HEAD', 'OPTIONS'):
                plans = plans.filter(owner=self.request.user)
            self._plan = get_object_or_404(plans, pk=self.kwargs['plan_id'])
        return self._plan

    def get_queryset(self):
        plan = self.plan()
        qs = plan.items.all()
        if self.request.user.pk != plan.owner_id:
            from django.db.models import Q
            qs = qs.filter(Q(part__isnull=True) | Q(part_id__in=q.visible(m.Part)))
        return qs

    def perform_create(self, serializer):
        serializer.save(plan=self.plan())
        self.touch()

    def perform_update(self, serializer):
        serializer.save()
        self.touch()

    def perform_destroy(self, instance):
        instance.delete()
        self.touch()

    def touch(self):
        m.Plan.objects.filter(pk=self.plan().pk).update(updated_at=timezone.now())


class WarehouseSerializer(ImageWriteSerializer):
    image_field = 'custom_image'
    image_url = serializers.SerializerMethodField()
    target_available = serializers.SerializerMethodField()

    class Meta:
        model = m.WarehouseItem
        fields = ['id', 'target_type', 'target_id', 'custom_name', 'custom_category', 'status', 'quantity',
                  'note', 'is_public', 'target_available', 'image_url', 'upload', 'remove_image']
        validators = []
        extra_kwargs = {'quantity': {'min_value': 0}}

    def get_image_url(self, obj):
        return image_url('warehouse-item', obj, 'custom_image_id')

    def get_target_available(self, obj):
        return obj.target_type == 'custom' or q.visible(m.CATALOG[obj.target_type]).filter(pk=obj.target_id).exists()

    def validate(self, data):
        obj = self.instance
        if not obj and data.get('quantity') == 0:
            raise ValidationError({'quantity': 'Initial quantity must be positive.'})
        kind = data.get('target_type', obj.target_type if obj else None)
        pk = data.get('target_id', obj.target_id if obj else None)
        if kind != 'custom' and (not obj or (kind, pk) != (obj.target_type, obj.target_id)):
            q.resolve_target(kind, pk, m.CATALOG)
        return data

    def create(self, values):
        if values['target_type'] != 'custom':
            with transaction.atomic():
                if values.get('upload') or any(values.get(field) for field in ('custom_name', 'custom_category')):
                    raise ValidationError('Catalog items cannot have custom fields.')
                item = merge_warehouse(values['user'], values['target_type'], values['target_id'],
                                       values.get('status', m.Status.WANTED), values.get('quantity', 1),
                                       note=values.get('note', ''), is_public=values.get('is_public', False))
                return item
        return super().create(values)


def merge_warehouse(user, kind, pk, state, quantity, **defaults):
    item, created = m.WarehouseItem.objects.get_or_create(user=user, target_type=kind, target_id=pk, status=state,
                                                        defaults={'quantity': quantity, **defaults})
    if not created:
        if item.quantity + quantity > 2147483647:
            raise ValidationError({'quantity': 'Total quantity is too large.'})
        m.WarehouseItem.objects.filter(pk=item.pk).update(quantity=F('quantity') + quantity)
        item.refresh_from_db()
    return item


class ExpandSerializer(serializers.Serializer):
    target_type = serializers.ChoiceField(choices=['project', 'doll'])
    target_id = serializers.IntegerField(min_value=1, max_value=2**63-1)
    expand = serializers.BooleanField(default=False)
    status = serializers.ChoiceField(choices=m.Status.choices, default=m.Status.WANTED)
    quantity = serializers.IntegerField(min_value=1, max_value=2147483647, default=1)


class PhotoJSON(ImageJSON):
    def parse(self, stream, media_type=None, parser_context=None):
        data = super().parse(stream, media_type, parser_context)
        if 'image_content' in data:
            try:
                raw = base64.b64decode(data.pop('image_content'), validate=True)
            except (ValueError, TypeError):
                raise ValidationError('图片格式无效')
            data['upload'] = SimpleUploadedFile('photo', raw)
        return data


class WarehouseView(viewsets.ModelViewSet):
    parser_classes = [PhotoJSON, MultiPartParser, FormParser]

    @action(detail=True, methods=['get'])
    def preview(self, request, pk=None):
        return image_preview(self.get_object().custom_image)

    serializer_class = WarehouseSerializer

    def get_queryset(self):
        return self.request.user.warehouse_items.order_by('id')

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def update(self, request, *args, **kwargs):
        with transaction.atomic():
            obj = self.get_object()
            serializer = self.get_serializer(obj, data=request.data, partial=kwargs.get('partial', False))
            serializer.is_valid(raise_exception=True)
            data = serializer.validated_data
            if data.get('quantity') == 0:
                obj.delete()
                return Response(status=204)
            state = data.get('status', obj.status)
            if (obj.target_type != 'custom' and state != obj.status
                    and data.get('target_type', obj.target_type) == obj.target_type
                    and data.get('target_id', obj.target_id) == obj.target_id):
                existing = self.get_queryset().filter(target_type=obj.target_type, target_id=obj.target_id,
                                                      status=state).first()
                if existing:
                    if data.get('upload') or any(data.get(k) for k in ('custom_name', 'custom_category')):
                        raise ValidationError('Catalog items cannot have custom fields.')
                    existing = merge_warehouse(obj.user, obj.target_type, obj.target_id, state,
                                               data.get('quantity', obj.quantity))
                    obj.delete()
                    return Response(self.get_serializer(existing).data)
            serializer.save()
            return Response(serializer.data)

    @action(detail=False, methods=['post'])
    def add(self, request):
        s = ExpandSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        kind, pk, state, quantity, expand = [s.validated_data[k] for k in ('target_type', 'target_id', 'status', 'quantity', 'expand')]
        with transaction.atomic():
            q.resolve_target(kind, pk, m.CATALOG)
            if expand:
                targets = [('part', x) for x in q.parts_of(kind, pk).values_list('pk', flat=True)]
                if kind == 'project':
                    targets += [('doll', x) for x in q.visible(m.Doll).filter(project_id=pk).values_list('pk', flat=True)]
            else:
                targets = [(kind, pk)]
            rows = [merge_warehouse(request.user, target, key, state, quantity) for target, key in targets]
        return Response(self.get_serializer(rows, many=True).data, status=201)


class PublicWarehouseView(viewsets.ReadOnlyModelViewSet):
    permission_classes = [AllowAny]
    serializer_class = WarehouseSerializer

    def get_queryset(self):
        if not valid_id(self.kwargs['user_id']):
            raise NotFound()
        return q.visible_warehouse().filter(user_id=self.kwargs['user_id']).order_by('id')


class ProfileSerializer(ImageWriteSerializer):
    signature = serializers.CharField(max_length=300, allow_blank=True, required=False)
    image_field = 'avatar'
    image_url = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)
    date_joined = serializers.DateTimeField(source='user.date_joined', read_only=True)

    class Meta:
        model = m.Profile
        fields = ['user_id', 'nickname', 'signature', 'email', 'date_joined', 'is_warehouse_public',
                  'image_url', 'upload', 'remove_image']

    def get_image_url(self, obj):
        return image_url('avatar', obj, 'avatar_id')


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
@parser_classes([PhotoJSON, MultiPartParser, FormParser])
def my_profile(request):
    profile, _ = m.Profile.objects.get_or_create(user=request.user)
    if request.method == 'PATCH':
        serializer = ProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
    return Response(ProfileSerializer(profile).data)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_profile(request, user_id):
    if not valid_id(user_id):
        raise NotFound()
    user = get_object_or_404(get_user_model().objects.filter(is_active=True), pk=user_id)
    profile = getattr(user, 'wiki_profile', None)
    return Response({'user_id': user.pk, 'nickname': profile.nickname if profile else '',
                     'signature': profile.signature if profile else '',
                     'is_warehouse_public': bool(profile and profile.is_warehouse_public),
                     'image_url': image_url('avatar', profile, 'avatar_id') if profile else None})


@api_view(['GET'])
@permission_classes([AllowAny])
def public_edits(request, user_id):
    if not valid_id(user_id):
        raise NotFound()
    user = get_object_or_404(get_user_model(), pk=user_id, is_active=True)
    rows = user.submissions.filter(status='approved').order_by('-reviewed_at', '-id').values(
        'id', 'kind', 'target_id', 'reviewed_at', old_name=F('before__name'), tag_kind=F('data__kind'))
    pager = PageNumberPagination()
    page = pager.paginate_queryset(rows, request)
    # Link only to currently published entries; never return revision snapshots or review text.
    visible = {}
    for kind, model in {'brand': m.Brand, **m.CATALOG}.items():
        ids = [r['target_id'] for r in page if (r['tag_kind'] if r['kind'] == 'tag' else r['kind']) == kind]
        visible[kind] = set(q.visible(model).filter(pk__in=ids).values_list('pk', flat=True))
    results = []
    for row in page:
        tag = row['kind'] == 'tag'
        kind = row['tag_kind'] if tag else row['kind']
        results.append({'id': row['id'], 'kind': kind, 'reviewed_at': row['reviewed_at'],
                        'action': 'tag' if tag else 'edit' if row['old_name'] else 'create',
                        'target_id': row['target_id'] if row['target_id'] in visible.get(kind, ()) else None})
    return pager.get_paginated_response(results)


class FavoriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = m.Favorite
        fields = ['id', 'target_type', 'target_id']
        validators = []


class FavoriteView(mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = FavoriteSerializer

    def get_queryset(self):
        return self.request.user.wiki_favorites.order_by('id')

    def create(self, request):
        s = self.get_serializer(data=request.data)
        s.is_valid(raise_exception=True)
        with transaction.atomic():
            q.resolve_target(s.validated_data['target_type'], s.validated_data['target_id'], m.FAVORITABLE, request.user)
            item, created = m.Favorite.objects.get_or_create(user=request.user, **s.validated_data)
        return Response(self.get_serializer(item).data, status=201 if created else 200)


class VoteSerializer(serializers.Serializer):
    value = serializers.IntegerField()

    def validate_value(self, value):
        if value not in (-1, 1):
            raise ValidationError('Vote must be 1 or -1.')
        return value


@api_view(['PUT', 'DELETE'])
def vote(request, tag_id):
    with transaction.atomic():
        tag = get_object_or_404(m.EntityTag, pk=tag_id)
        if request.method == 'DELETE':
            m.TagVote.objects.filter(user=request.user, entity_tag=tag).delete()
            return Response(status=204)
        if not q.visible(m.CATALOG[tag.target_type]).filter(pk=tag.target_id).exists():
            raise NotFound()
        s = VoteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        weight = 1
        obj, _ = m.TagVote.objects.update_or_create(user=request.user, entity_tag=tag,
                                                   defaults={**s.validated_data, 'weight': weight})
    return Response({'value': obj.value, 'weight': obj.weight})


@api_view(['GET'])
@permission_classes([AllowAny])
def dictionaries(request):
    rows = m.DictEntry.objects.filter(is_enabled=True).order_by('dict_type', 'sort_order', 'id')
    if kind := request.query_params.get('type'):
        rows = rows.filter(dict_type=kind)
    response = {}
    for row in rows:
        response.setdefault(row.dict_type, []).append({**q.term_data(row), 'extra': row.extra})
    return Response(response)


@api_view(['POST'])
def catalog_image_upload(request):
    if not (request.user.is_staff and request.user.has_perm('wiki.add_image')):
        raise PermissionDenied()
    upload = request.FILES.get('upload')
    if not upload:
        raise ValidationError({'upload': 'An image file is required.'})
    with image_transaction(upload, is_catalog=True) as image:
        return Response({'id': image.pk, 'size': image.size, 'sha256': image.sha256}, status=201)


@api_view(['GET', 'HEAD'])
@permission_classes([AllowAny])
def reference_image(request, kind, pk):
    field = 'image'
    user = request.user
    if kind in m.CATALOG or kind == 'brand':
        qs = q.visible(m.FAVORITABLE[kind])
    elif kind == 'doll-detail':
        qs = m.DollImage.objects.filter(doll_id__in=q.visible(m.Doll))
    elif kind == 'plan':
        qs = q.visible(m.Plan, user)
    elif kind == 'plan-item':
        qs = m.PlanPart.objects.filter(plan_id__in=q.visible(m.Plan, user))
        field = 'custom_image'
    elif kind == 'warehouse-item':
        from django.db.models import Q
        public_ids = q.visible_warehouse()
        own = Q(user=user) if user.is_authenticated else Q(pk__in=[])
        qs = m.WarehouseItem.objects.filter(Q(pk__in=public_ids) | own)
        field = 'custom_image'
    elif kind == 'avatar':
        qs = m.Profile.objects.filter(user__is_active=True)
        field = 'avatar'
    else:
        raise Http404
    obj = get_object_or_404(qs.select_related(field), pk=pk, **{field + '__isnull': False})
    return serve_image(request, getattr(obj, field))


def serve_image(request, image):
    response = HttpResponse(content_type=image.content_type)
    if settings.USE_X_ACCEL:
        response['X-Accel-Redirect'] = '/_objects/' + image.key
    elif request.method != 'HEAD':
        response.content = (settings.STATE_DIR / 'objects' / image.key).read_bytes()
    response['Content-Length'] = str(image.size)
    response['Cache-Control'] = 'private, no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    return response
