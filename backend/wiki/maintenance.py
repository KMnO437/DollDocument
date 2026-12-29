import base64
import binascii

from django.conf import settings
from django.core.exceptions import ValidationError as InvalidImage
from django.db import transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, parser_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import BaseParser, JSONParser
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from . import tags
from .models import EditUpload, Revision
from .revisions import MODELS, available_image, choices, publish, require, snapshot, string, valid_id, validate
from .storage import save_image


class LimitedJSON(JSONParser):
    limit = 512 * 1024

    def parse(self, stream, media_type=None, parser_context=None):
        require(0 < int(parser_context['request'].META.get('CONTENT_LENGTH') or 0) <= self.limit, '提交内容过大')
        value = super().parse(stream, media_type, parser_context)
        require(isinstance(value, dict))
        return value


class ImageJSON(BaseParser):
    # DRF buffers JSONParser subclasses via request.body before calling parse(),
    # which applies Django's 512 KiB limit even to valid base64 image uploads.
    media_type = 'application/json'
    limit = 14 * 1024 * 1024

    def parse(self, stream, media_type=None, parser_context=None):
        length = parser_context['request'].META.get('CONTENT_LENGTH') or '0'
        require(0 < int(length) <= self.limit, '请选择 10 MiB 以内的图片')
        value = JSONParser().parse(stream, media_type, parser_context)
        require(isinstance(value, dict))
        return value


class UploadRate(UserRateThrottle):
    rate = '60/hour'


@api_view(['POST'])
@parser_classes([ImageJSON])
@throttle_classes([UploadRate])
def upload(request):
    content = request.data.get('content')
    require(isinstance(content, str))
    try:
        raw = base64.b64decode(content, validate=True)
        with transaction.atomic():
            image = save_image(raw)
            EditUpload.objects.get_or_create(owner=request.user, image=image)
    except (ValueError, binascii.Error, InvalidImage):
        raise ValidationError({'detail': '请上传 10 MB 以内的 JPEG、PNG 或 WebP 图片'})
    return Response({'id': image.pk}, status=201)


@api_view(['GET'])
def preview(request, pk):
    image = valid_id(pk) and available_image(request.user, pk)
    return image_preview(image)


def image_preview(image):
    if not image:
        raise Http404
    try:
        data = (settings.STATE_DIR / 'objects' / image.key).read_bytes()
    except FileNotFoundError:
        raise Http404
    return Response({'src': f'data:{image.content_type};base64,' + base64.b64encode(data).decode()})


@api_view(['GET'])
@transaction.atomic
def source(request, kind, pk):
    require(kind in MODELS and (not pk or valid_id(pk)))
    base, data = snapshot(kind, pk)
    return Response(dict(base=base, data=data, choices=choices(kind, pk)))


def record(row):
    fields = ('id', 'kind', 'target_id', 'base', 'before', 'data', 'summary', 'created_at',
              'reviewed_at', 'status', 'comment')
    return {**{k: getattr(row, k) for k in fields}, 'author': f'用户 #{row.author_id}',
            'reviewer': f'管理员 #{row.reviewer_id}' if row.reviewer_id else None}


def conflict():
    return Response({'detail': '资料已有变化，请重新打开词条，核对后再提交'}, status=409)


@api_view(['GET', 'POST'])
@parser_classes([LimitedJSON])
def edits(request):
    if request.method == 'GET':
        rows = Revision.objects.order_by('-id')
        if 'queue' in request.GET or 'all' in request.GET:
            if not request.user.is_staff:
                raise PermissionDenied
            if 'queue' in request.GET:
                rows = rows.filter(status='pending')
        else:
            rows = rows.filter(author=request.user)
        return Response([record(row) for row in rows])
    body = request.data
    kind, pk = body.get('kind'), body.get('target_id')
    require(isinstance(kind, str) and kind in MODELS and type(pk) is int and 0 <= pk < 2**63)
    summary = body.get('summary', '')
    string(summary, 500, True)
    with transaction.atomic():
        base, before = snapshot(kind, pk)
        if base != body.get('base'):
            return conflict()
        data = body.get('data')
        validate(kind, pk, data, before, request.user)
        row = Revision.objects.create(kind=kind, target_id=pk, author=request.user, summary=summary,
                                      base=base, before=before, data=data)
    return Response(record(row), status=201)


@api_view(['POST'])
@parser_classes([LimitedJSON])
@transaction.atomic
def review(request, pk):
    if not request.user.is_staff:
        raise PermissionDenied
    require(valid_id(pk))
    row = get_object_or_404(Revision.objects.select_for_update(), pk=pk)
    if row.status != 'pending':
        return Response({'detail': '此提交已处理'}, status=409)
    decision = request.data.get('decision')
    require(decision in ('approve', 'reject'))
    row.comment = request.data.get('comment', '').strip() if isinstance(request.data.get('comment', ''), str) else None
    string(row.comment, 500, decision == 'approve')
    row.reviewed_at, row.reviewer = timezone.now(), request.user
    row.status = 'rejected'
    if decision == 'approve' and row.kind == 'tag':
        try:
            tags.approve(row)
        except (Http404, ValidationError):
            row.status = 'conflict'
            row.save()
            return conflict()
        row.status = 'approved'
    elif decision == 'approve':
        try:
            legacy_owners = row.kind == 'part' and 'projects' not in row.before
            base, before = snapshot(row.kind, row.target_id, legacy_owners=legacy_owners)
            require(base == row.base and row.author.is_active)
            # Older pending edits predate the optional brand description.
            data = row.data
            if row.kind == 'brand' and 'description' not in row.before:
                data = {'description': '', **data}
            if row.kind in ('doll', 'part') and 'brand' not in row.before:
                data = {**before, **data}
            validate(row.kind, row.target_id, data, before, row.author)
        except (Http404, ValidationError):
            row.status = 'conflict'
            row.save()
            return conflict()
        row.target_id = publish(row.kind, row.target_id, data, before)
        row.status = 'approved'
    row.save()
    return Response(record(row))
