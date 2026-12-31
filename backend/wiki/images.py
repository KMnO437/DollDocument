"""Image representations. Callers resolve the business reference and permissions first."""
import base64

from django.conf import settings
from django.core.exceptions import ValidationError
from django.http import Http404, HttpResponse, HttpResponseBadRequest
from django.urls import reverse
from rest_framework.exceptions import ParseError
from rest_framework.response import Response

from . import storage


def image_version(image):
    return f'{storage.VARIANT_VERSION}-{image.sha256}'


def image_url(kind, obj, field='image'):
    image = getattr(obj, field)
    if image:
        return reverse('reference-image', args=[kind, obj.pk], query={'v': image_version(image)})
    return None


def representation(request, image):
    if not image:
        raise Http404
    versions = request.GET.getlist('v')
    if versions and versions != [image_version(image)]:
        raise Http404
    sizes = request.GET.getlist('size')
    if not sizes:
        return image.key, image.content_type
    if len(sizes) != 1 or sizes[0] not in map(str, storage.VARIANT_SIZES):
        raise ParseError('Invalid image size.')
    size = int(sizes[0])
    try:
        storage.generate_variants(image.sha256, [size])
    except (FileNotFoundError, ValidationError) as exc:
        raise Http404 from exc
    return storage.variant_key(image.sha256, size), 'image/webp'


def serve_image(request, image, *, published=False):
    try:
        key, content_type = representation(request, image)
    except ParseError:
        return HttpResponseBadRequest()
    path = settings.STATE_DIR / 'objects' / key
    public = published and image.is_catalog and 'v' in request.GET and 'size' in request.GET
    response = HttpResponse(content_type=content_type)
    try:
        response['Content-Length'] = str(path.stat().st_size)
        if settings.USE_X_ACCEL:
            response['X-Accel-Redirect'] = ('/_public_variants/' + key.removeprefix('variants/') if public
                                            else '/_objects/' + key)
        elif request.method != 'HEAD':
            response.content = path.read_bytes()
    except FileNotFoundError as exc:
        raise Http404 from exc
    response.public_image = public
    response['X-Content-Type-Options'] = 'nosniff'
    return response


def image_preview(request, image):
    key, content_type = representation(request, image)
    try:
        data = (settings.STATE_DIR / 'objects' / key).read_bytes()
    except FileNotFoundError as exc:
        raise Http404 from exc
    return Response({'src': f'data:{content_type};base64,' + base64.b64encode(data).decode()})
