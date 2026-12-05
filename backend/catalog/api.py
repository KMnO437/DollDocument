from django.contrib.auth import authenticate, login, logout
from django.core.exceptions import ValidationError as ModelValidationError
from django.db import transaction
from django.db.models import Exists, OuterRef
from django.http import HttpResponse
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.urls import reverse
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import Brand, Doll, Kind, Part, PartImage, Plan, PlanItem, Project, Slot, validate_slot_part


ID_PATH = r'[1-9][0-9]{0,18}'


class BrandSerializer(serializers.ModelSerializer):
    class Meta:
        model = Brand
        fields = ('id', 'name')


class ProjectSerializer(serializers.ModelSerializer):
    brand = BrandSerializer(read_only=True)

    class Meta:
        model = Project
        fields = ('id', 'name', 'brand')


class PartSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()
    legacy_identifiers = serializers.SerializerMethodField()
    source_project = ProjectSerializer(read_only=True)

    class Meta:
        model = Part
        fields = ('id', 'kind', 'series', 'name', 'details', 'image_url', 'legacy_identifiers', 'source_project')

    def get_image_url(self, part):
        return reverse('catalog-image', args=[part.pk]) if part.has_image else None

    def get_legacy_identifiers(self, part):
        return [{'source': source, 'key': key} for source, key in sorted(
            (mapping.source, mapping.key) for mapping in part.legacy_mappings.all())]


class DollSerializer(serializers.ModelSerializer):
    stock_items = serializers.SerializerMethodField()
    project = ProjectSerializer(read_only=True)

    class Meta:
        model = Doll
        fields = ('id', 'name', 'project', 'stock_items')

    def get_stock_items(self, doll):
        return [{'slot': item.slot, 'position': item.position, 'part': item.part_id}
                for item in doll.stock_items.all()]


class PublicCatalogViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [AllowAny]
    authentication_classes = []
    lookup_value_regex = ID_PATH


class BrandViewSet(PublicCatalogViewSet):
    serializer_class = BrandSerializer
    queryset = Brand.objects.order_by('name', 'id')


class ProjectViewSet(PublicCatalogViewSet):
    serializer_class = ProjectSerializer
    queryset = Project.objects.select_related('brand').order_by('name', 'id')


class DollViewSet(PublicCatalogViewSet):
    serializer_class = DollSerializer
    queryset = Doll.objects.select_related('project__brand').prefetch_related('stock_items').order_by('name', 'id')


class CatalogViewSet(PublicCatalogViewSet):
    serializer_class = PartSerializer
    queryset = Part.objects.select_related('source_project__brand').prefetch_related('legacy_mappings').annotate(
        has_image=Exists(PartImage.objects.filter(part_id=OuterRef('pk')))
    )

    @action(detail=True, methods=['get'])
    def image(self, request, pk=None):
        image = get_object_or_404(PartImage, part_id=pk)
        return HttpResponse(bytes(image.data), content_type=image.content_type,
                            headers={'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff'})

    def get_queryset(self):
        queryset = super().get_queryset()
        kind = self.request.query_params.get('kind')
        if kind is not None and self.action == 'list':
            if kind not in Kind.values:
                raise serializers.ValidationError({'kind': '未知分类。'})
            return queryset.filter(kind=kind)
        return queryset


class IntegerPartReference(serializers.PrimaryKeyRelatedField):
    def to_internal_value(self, data):
        if type(data) is not int or not 0 < data <= 2**53 - 1:
            raise serializers.ValidationError('部件 ID 须为正整数。')
        return super().to_internal_value(data)


class PlanItemSerializer(serializers.Serializer):
    slot = serializers.ChoiceField(choices=Slot.values)
    position = serializers.IntegerField(min_value=0, max_value=2**31 - 1)
    part = IntegerPartReference(queryset=Part.objects.all())


def compatible_eye(face, eye):
    if not face or face.kind != Kind.FACE or eye.kind != Kind.FACE:
        return False
    if face.source_project_id or eye.source_project_id:
        same_group = bool(face.source_project_id and face.source_project_id == eye.source_project_id)
    else:
        # Only for legacy open-face interoperability, not a claim of shared provenance.
        same_group = face.series == eye.series
    return (same_group and isinstance(face.details, dict) and isinstance(eye.details, dict)
            and face.details.get('type') == eye.details.get('type') == '开眼'
            and eye.details.get('eye') not in (None, '', '未记录'))


class PlanSerializer(serializers.ModelSerializer):
    items = PlanItemSerializer(many=True, required=False, max_length=100)

    class Meta:
        model = Plan
        fields = ('id', 'name', 'items', 'updated_at')
        read_only_fields = ('id', 'updated_at')

    def validate(self, attrs):
        if any(slot in self.initial_data for slot in Slot.values):
            raise serializers.ValidationError({'items': 'v2 请通过 items 提交槽位。'})
        if 'items' not in attrs:
            return attrs
        old = {(item.slot, item.position): item.part_id for item in self.instance.items.all()} if self.instance else {}
        picks = {}
        for item in attrs['items']:
            # DRF treats nested fields of PATCH as partial as well; each submitted item is complete.
            if set(item) != {'slot', 'position', 'part'}:
                raise serializers.ValidationError({'items': '每个部件项必须含 slot、position 和 part。'})
            slot, position, part = item['slot'], item['position'], item['part']
            key = (slot, position)
            if key in picks or (slot != Slot.ACCESSORY and position != 0):
                raise serializers.ValidationError({'items': '槽位位置重复或单选槽位位置非 0。'})
            picks[key] = part
            if old.get(key) != part.pk:
                try:
                    validate_slot_part(slot, part)
                except ModelValidationError as exc:
                    raise serializers.ValidationError({'items': exc.messages}) from exc
        face, eye = picks.get((Slot.FACE, 0)), picks.get((Slot.EYE, 0))
        if eye and (old.get((Slot.EYE, 0)), old.get((Slot.FACE, 0))) != (eye.pk, face.pk if face else None):
            if not compatible_eye(face, eye):
                raise serializers.ValidationError({'items': '眼部仅兼容同组开眼面妆的历史眼片引用。'})
        return attrs

    def create(self, validated_data):
        items = validated_data.pop('items', [])
        plan = super().create(validated_data)
        PlanItem.objects.bulk_create(PlanItem(plan=plan, **item) for item in items)
        return plan

    def update(self, instance, validated_data):
        items = validated_data.pop('items', None)
        if items is not None:
            old = {(item.slot, item.position): item for item in instance.items.all()}
            changed = []
            for item in items:
                existing = old.pop((item['slot'], item['position']), None)
                if existing is None or existing.part_id != item['part'].pk:
                    if existing is not None:
                        old[(existing.slot, existing.position)] = existing
                    changed.append(PlanItem(plan=instance, **item))
            PlanItem.objects.filter(pk__in=[item.pk for item in old.values()]).delete()
            PlanItem.objects.bulk_create(changed)
        return super().update(instance, validated_data)


@method_decorator(never_cache, name='dispatch')
class PlanViewSet(viewsets.ModelViewSet):
    serializer_class = PlanSerializer
    lookup_value_regex = ID_PATH
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return Plan.objects.filter(owner=self.request.user).prefetch_related('items')

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


def session_data(request):
    user = request.user
    return {'user': {'username': user.get_username(), 'is_staff': user.is_staff} if user.is_authenticated else None,
            'csrf_token': get_token(request)}


@never_cache
@api_view(['GET'])
@permission_classes([AllowAny])
def me(request):
    return Response(session_data(request))


class Credentials(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(max_length=4096, trim_whitespace=False, write_only=True)


@never_cache
@api_view(['POST'])
@permission_classes([AllowAny])
@csrf_protect
def sign_in(request):
    credentials = Credentials(data=request.data)
    credentials.is_valid(raise_exception=True)
    user = authenticate(request, **credentials.validated_data)
    if user is None:
        return Response({'detail': '用户名或密码有误。'}, status=status.HTTP_400_BAD_REQUEST)
    login(request, user)
    return Response(session_data(request))


@never_cache
@api_view(['POST'])
def sign_out(request):
    logout(request)
    return Response(session_data(request))
