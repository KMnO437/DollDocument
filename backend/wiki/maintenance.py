import base64
import binascii
import logging
import re

from django.conf import settings
from django.core.exceptions import ValidationError as InvalidImage
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes, throttle_classes
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.parsers import BaseParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from . import tags
from .models import EditUpload, Revision
from .revisions import MODELS, available_image, choices, publish, require, snapshot, string, valid_id, validate
from .storage import MAX_BYTES, save_image


class LimitedJSON(JSONParser):
    limit = 512 * 1024

    def parse(self, stream, media_type=None, parser_context=None):
        require(0 < int(parser_context['request'].META.get('CONTENT_LENGTH') or 0) <= self.limit, '提交内容过大')
        value = super().parse(stream, media_type, parser_context)
        require(isinstance(value, dict))
        return value


class LargeJSON(BaseParser):
    # DRF buffers JSONParser subclasses via request.body before calling parse(),
    # which would apply Django's 512 KiB limit to batches and image uploads.
    media_type = 'application/json'
    limit = 14 * 1024 * 1024
    size_error = '每批提交内容不能超过 14 MiB'

    def parse(self, stream, media_type=None, parser_context=None):
        length = parser_context['request'].META.get('CONTENT_LENGTH') or '0'
        require(0 < int(length) <= self.limit, self.size_error)
        value = JSONParser().parse(stream, media_type, parser_context)
        require(isinstance(value, dict))
        return value


class ImageJSON(LargeJSON):
    size_error = '请选择 10 MiB 以内的图片'


class UploadRate(UserRateThrottle):
    rate = '60/hour'


@api_view(['POST'])
@parser_classes([ImageJSON, MultiPartParser])
@throttle_classes([UploadRate])
def upload(request):
    try:
        if request.content_type.startswith('multipart/'):
            file = request.FILES.get('image')
            require(file and file.size <= MAX_BYTES, '请选择 10 MB 以内的图片')
            raw = file.read()
        else:
            content = request.data.get('content')
            require(isinstance(content, str))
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


def record(row, user):
    fields = ('id', 'kind', 'target_id', 'base', 'before', 'data', 'summary', 'created_at',
              'reviewed_at', 'status', 'comment')
    return {**{k: getattr(row, k) for k in fields}, 'author': f'用户 #{row.author_id}',
            'mine': row.author_id == user.pk,
            'reviewer': f'管理员 #{row.reviewer_id}' if row.reviewer_id else None}


class Conflict(APIException):
    status_code = 409
    default_detail = '资料已有变化，请重新打开词条，核对后再提交'


def list_edits(user, params):
    scope = params.get('scope', 'queue' if 'queue' in params else 'all' if 'all' in params else 'mine')
    require(scope in ('mine', 'queue', 'all'))
    if scope != 'mine' and not user.is_staff:
        raise PermissionDenied
    rows = Revision.objects.all()
    if scope == 'mine':
        rows = rows.filter(author=user)
    elif scope == 'queue':
        rows = rows.filter(status='pending')
    # Keep the original array response for older clients.
    if not params.keys() & {'scope', 'page', 'page_size', 'q', 'kind', 'status', 'action', 'order'}:
        return Response([record(row, user) for row in rows.order_by('-id')])

    if kind := params.get('kind'):
        require(kind in MODELS or kind == 'tag')
        rows = rows.filter(kind=kind)
    if status := params.get('status'):
        require(status in ('pending', 'approved', 'rejected', 'conflict', 'withdrawn'))
        rows = rows.filter(status=status)
    if action := params.get('action'):
        require(action in ('create', 'update'))
        # Approval replaces a creation's zero target_id with the published ID.
        created = Q(kind='tag') | Q(before__name='')
        rows = rows.filter(created if action == 'create' else ~created)
    if q := params.get('q', '').strip():
        matches = Q(data__name__icontains=q) | Q(before__name__icontains=q) | Q(author__username__icontains=q)
        number = re.fullmatch(r'(?:用户\s*)?#?([0-9]{1,19})', q)
        if number and valid_id(int(number[1])):
            matches |= Q(author_id=int(number[1]))
        rows = rows.filter(matches)
    order = params.get('order', 'desc')
    require(order in ('asc', 'desc'))
    page = serializers.IntegerField(min_value=1).run_validation(params.get('page', 1))
    size = serializers.IntegerField(min_value=1, max_value=100).run_validation(params.get('page_size', 20))
    rows = rows.order_by('id' if order == 'asc' else '-id')
    ids = list(rows.values_list('id', flat=True))
    start = (page - 1) * size
    results = [record(row, user) for row in rows.filter(pk__in=ids[start:start + size])]
    pending = Revision.objects.filter(status='pending')
    if not user.is_staff:
        pending = pending.filter(author=user)
    return Response(dict(results=results, ids=ids, count=len(ids), pending_count=pending.count()))


def approval_requested(body, user):
    approve = body.get('approve', False)
    require(type(approve) is bool)
    if approve and not user.is_staff:
        raise PermissionDenied
    return approve


@transaction.atomic
def submit(user, body, approve):
    client_id = None
    if 'client_id' in body:
        require(isinstance(body['client_id'], str))
        client_id = serializers.UUIDField().run_validation(body['client_id'])
        existing = Revision.objects.filter(author=user, client_id=client_id).first()
        if existing:
            return existing
    kind, pk = body.get('kind'), body.get('target_id')
    require(isinstance(kind, str) and kind in MODELS and type(pk) is int and 0 <= pk < 2**63)
    summary = body.get('summary', '')
    string(summary, 500, True)
    base, before = snapshot(kind, pk)
    if base != body.get('base'):
        raise Conflict
    data = body.get('data')
    validate(kind, pk, data, before, user)
    row = Revision.objects.create(kind=kind, target_id=pk, author=user, summary=summary, client_id=client_id,
                                  base=base, before=before, data=data)
    if approve:
        row.target_id = publish(kind, pk, data, before)
        row.status, row.reviewer, row.reviewed_at = 'approved', user, timezone.now()
        row.save()
    return row


@api_view(['GET', 'POST'])
@parser_classes([LimitedJSON])
def edits(request):
    if request.method == 'GET':
        return list_edits(request.user, request.GET)
    row = submit(request.user, request.data, approval_requested(request.data, request.user))
    return Response(record(row, request.user), status=201)


def review_options(user, body):
    if not user.is_staff:
        raise PermissionDenied
    decision = body.get('decision')
    require(decision in ('approve', 'reject'))
    comment = body.get('comment', '')
    require(isinstance(comment, str))
    string(comment.strip(), 500, decision == 'approve')
    return decision, comment.strip()


def approve_revision(row):
    if row.kind == 'tag':
        tags.approve(row)
        return
    legacy_owners = row.kind == 'part' and 'projects' not in row.before
    base, before = snapshot(row.kind, row.target_id, legacy_owners=legacy_owners)
    require(base == row.base and row.author.is_active)
    # Older pending edits predate the optional brand description and direct ownership.
    data = row.data
    if row.kind == 'brand' and 'description' not in row.before:
        data = {'description': '', **data}
    if row.kind in ('doll', 'part') and 'brand' not in row.before:
        data = {**before, **data}
    if row.kind == 'doll' and 'secret_tier' not in row.before:
        data = {**before, **data}
    validate(row.kind, row.target_id, data, before, row.author)
    row.target_id = publish(row.kind, row.target_id, data, before)


def decide(user, pk, decision, comment=''):
    with transaction.atomic():
        row = get_object_or_404(Revision.objects.select_for_update(), pk=pk)
        if decision == 'withdraw' and row.author_id != user.pk:
            raise PermissionDenied
        if row.status != 'pending':
            raise Conflict('此提交已处理')
        if decision == 'withdraw':
            row.status = 'withdrawn'
        else:
            row.comment, row.reviewed_at, row.reviewer = comment, timezone.now(), user
            row.status = 'rejected'
            if decision == 'approve':
                try:
                    with transaction.atomic():
                        approve_revision(row)
                except (Http404, ValidationError):
                    row.status = 'conflict'
                else:
                    row.status = 'approved'
        row.save()
    # Commit the conflict marker, but not a partial publication.
    if row.status == 'conflict':
        raise Conflict
    return row


@api_view(['GET', 'POST'])
@parser_classes([LimitedJSON, MultiPartParser])
def review(request, pk):
    require(valid_id(pk))
    if request.method == 'GET':
        row = get_object_or_404(Revision, pk=pk)
        if not request.user.is_staff and row.author_id != request.user.pk:
            raise PermissionDenied
    elif request.data.get('decision') == 'withdraw':
        row = decide(request.user, pk, 'withdraw')
    else:
        row = decide(request.user, pk, *review_options(request.user, request.data))
    return Response(record(row, request.user))


def batch_result(operation, item):
    try:
        return dict(ok=True, **operation(item))
    except Http404:
        error = '找不到相应资料'
    except APIException as exc:
        detail = exc.detail
        if isinstance(detail, dict):
            detail = detail.get('detail', '资料格式不正确')
        error = str(detail[0] if isinstance(detail, list) else detail)
    except Exception:
        logging.getLogger(__name__).exception('处理单项修订失败')
        error = '处理失败，请稍后重试'
    return dict(ok=False, error=error)


@api_view(['POST'])
@parser_classes([LimitedJSON])
def review_batch(request):
    decision, comment = review_options(request.user, request.data)
    ids = request.data.get('ids')
    require(isinstance(ids, list) and 1 <= len(ids) <= 100 and all(map(valid_id, ids)), '请选择 1 至 100 条提交')

    def review_one(pk):
        decide(request.user, pk, decision, comment)
        return {}

    return Response({'results': [dict(id=pk, **batch_result(review_one, pk)) for pk in ids]})


@api_view(['POST'])
@parser_classes([LargeJSON])
def submit_batch(request):
    approve = approval_requested(request.data, request.user)
    items = request.data.get('items')
    require(isinstance(items, list) and 1 <= len(items) <= 50, '每批可以新增 1 至 50 条')
    require(all(isinstance(item, dict) and item.get('kind') == items[0].get('kind') and item.get('target_id') == 0
                for item in items), '每批只能新增同类词条')
    require(isinstance(items[0].get('kind'), str) and items[0]['kind'] in MODELS)

    def submit_one(item):
        row = submit(request.user, item, approve)
        return {'record': record(row, request.user)}

    return Response({'results': [batch_result(submit_one, item) for item in items]})
