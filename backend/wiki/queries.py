from decimal import Decimal, InvalidOperation

from django.db.models import Count, Exists, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce
from rest_framework.exceptions import ValidationError

from . import models as m


def enabled(model):
    return model.objects.filter(deleted_at__isnull=True, is_enabled=True)


def visible(model, user=None):
    qs = enabled(model)
    if model is m.Plan:
        public = Q(is_public=True, owner__is_active=True)
        return model.objects.filter(deleted_at__isnull=True).filter(
            (public & Q(is_enabled=True)) | Q(owner=user) if getattr(user, 'is_authenticated', False)
            else public & Q(is_enabled=True))
    if model in (m.Project, m.Doll, m.Part):
        qs = qs.filter(Q(brand__isnull=True) | Q(brand_id__in=enabled(m.Brand)))
    if model is m.Doll:
        return qs.filter(Q(project__isnull=True) | Q(project_id__in=visible(m.Project)))
    return qs


def parse_mm_to_tenth(raw):
    try:
        d = Decimal(raw.strip())
    except InvalidOperation as exc:
        raise ValueError from exc
    if not d.is_finite() or d < 0:
        raise ValueError
    scaled = d * 10
    if scaled != scaled.to_integral_value():
        raise ValueError
    val = int(scaled)
    if not 0 <= val <= 2147483647:
        raise ValueError
    return val


def matches_metrics(qs, model, raw):
    if not raw:
        return qs
    if len(raw) > len(m.METRICS):
        raise ValidationError({'size': 'Too many measurement conditions.'})
    conditions = []
    for expression in raw:
        try:
            metric, low, high = expression.split(':')
            low = parse_mm_to_tenth(low) if low else 0
            high = parse_mm_to_tenth(high) if high else 2147483647
            if metric not in m.METRICS or not 0 <= low <= high <= 2147483647:
                raise ValueError
        except ValueError as exc:
            raise ValidationError({'size': 'Use metric:min:max (mm, up to 0.1mm precision; either bound may be empty).'}) from exc
        conditions.append((metric, low, high))
    if model is m.Part:
        for metric, low, high in conditions:
            qs = qs.filter(Exists(m.PartMeasurement.objects.filter(
                part_id=OuterRef('pk'), metric_code=metric, value_tenth_mm__range=(low, high))))
        return qs
    specs = m.EntitySpec.objects.filter(target_type=model._meta.model_name, target_id=OuterRef('pk'))
    for metric, low, high in conditions:
        specs = specs.filter(Exists(m.SpecMeasurement.objects.filter(
            spec_id=OuterRef('pk'), metric_code=metric, value_tenth_mm__range=(low, high))))
    return qs.filter(Exists(specs))


def parts_of(target_type, target_id):
    parts = visible(m.Part)
    if target_type == 'doll':
        return parts.filter(doll_links__doll_id=target_id)
    return parts.filter(Q(project_links__project_id=target_id) |
                        Q(doll_links__doll_id__in=visible(m.Doll).filter(project_id=target_id))).distinct()


def visible_warehouse():
    qs = m.WarehouseItem.objects.filter(user__is_active=True, user__wiki_profile__is_warehouse_public=True, is_public=True)
    allowed = Q(target_type='custom')
    for kind, model in m.CATALOG.items():
        allowed |= Q(target_type=kind, target_id__in=Subquery(visible(model).values('pk')))
    return qs.filter(allowed)


def with_favorite_count(qs):
    counts = (m.Favorite.objects.filter(target_type=qs.model._meta.model_name, target_id=OuterRef('pk'))
              .values('target_id').annotate(total=Count('pk')).values('total'))
    return qs.annotate(favorite_count=Coalesce(Subquery(counts), 0))


def term_data(term):
    return {'id': term.pk, 'code': term.dict_code, 'name': term.name, 'enabled': term.is_enabled}


def specification(kind, pk):
    spec = m.EntitySpec.objects.filter(target_type=kind, target_id=pk).first()
    if not spec:
        return None
    out = {name: getattr(spec, name) for name in ('open_eyes', 'rooted_hair', 'special_body', 'makeup',
           'complex_eye_color', 'complex_hair_color', 'extra_params')}
    out['terms'] = [{'attribute': x.attr_type, **term_data(x.term)}
                    for x in spec.terms.select_related('term').order_by('attr_type', 'term__sort_order', 'id')]
    if kind != 'part':
        out['measurements'] = measurements(spec)
    return out


def measurements(obj):
    return sorted([{'metric_code': x.metric_code, 'value_mm': x.api_value_mm(), 'note': x.note}
                   for x in obj.measurements.all()], key=lambda x: x['metric_code'])


def tags(kind, pk):
    rows = (m.EntityTag.objects.filter(target_type=kind, target_id=pk)
            .select_related('tag__category').annotate(supports=Count('votes', filter=Q(votes__value=1)))
            .order_by('-is_recommended', '-supports', 'id'))
    return [{'id': x.pk, 'name': x.tag.name, 'category': term_data(x.tag.category),
             'is_recommended': x.is_recommended, 'supports': x.supports} for x in rows]


def resolve_target(kind, pk, models, user=None):
    model = models.get(kind)
    if not model or type(pk) is not int or not 0 < pk < 2**63 or not visible(model, user).filter(pk=pk).exists():
        raise ValidationError({'target_id': 'Target not available.'})
