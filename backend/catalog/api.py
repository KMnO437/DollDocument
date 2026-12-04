from django.contrib.auth import authenticate, login, logout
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

from .models import BODY_KINDS, HEAD_KINDS, Kind, Part, PartImage, Plan


UUID_PATH = r'[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}'


class PartSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()
    legacy_keys = serializers.SerializerMethodField()

    class Meta:
        model = Part
        fields = ('id', 'kind', 'series', 'name', 'details', 'image_url', 'legacy_keys')

    def get_image_url(self, part):
        return reverse('catalog-image', args=[part.pk]) if part.has_image else None

    def get_legacy_keys(self, part):
        return sorted(mapping.key for mapping in part.legacy_mappings.all())


class CatalogViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = PartSerializer
    permission_classes = [AllowAny]
    authentication_classes = []
    queryset = Part.objects.prefetch_related('legacy_mappings').annotate(
        has_image=Exists(PartImage.objects.filter(part_id=OuterRef('pk')))
    )
    lookup_value_regex = UUID_PATH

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


class PlanSerializer(serializers.ModelSerializer):
    body = serializers.PrimaryKeyRelatedField(queryset=Part.objects.filter(kind__in=BODY_KINDS), pk_field=serializers.UUIDField(), required=False, allow_null=True)
    head = serializers.PrimaryKeyRelatedField(queryset=Part.objects.filter(kind__in=HEAD_KINDS), pk_field=serializers.UUIDField(), required=False, allow_null=True)
    face = serializers.PrimaryKeyRelatedField(queryset=Part.objects.filter(kind=Kind.FACE), pk_field=serializers.UUIDField(), required=False, allow_null=True)
    eye = serializers.PrimaryKeyRelatedField(queryset=Part.objects.filter(kind=Kind.FACE), pk_field=serializers.UUIDField(), required=False, allow_null=True)

    class Meta:
        model = Plan
        fields = ('id', 'name', 'body', 'head', 'face', 'eye', 'updated_at')
        read_only_fields = ('id', 'updated_at')

    def validate(self, attrs):
        face = attrs.get('face', self.instance.face if self.instance else None)
        eye = attrs.get('eye', self.instance.eye if self.instance else None)
        if eye and (not face or face.details.get('type') != '开眼' or face.series != eye.series
                    or eye.details.get('type') != '开眼' or eye.details.get('eye') in (None, '', '未记录')):
            raise serializers.ValidationError({'eye': '请选择同企划的开眼眼片。'})
        return attrs


@method_decorator(never_cache, name='dispatch')
class PlanViewSet(viewsets.ModelViewSet):
    serializer_class = PlanSerializer
    lookup_value_regex = UUID_PATH
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return Plan.objects.filter(owner=self.request.user).select_related('face', 'eye')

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
