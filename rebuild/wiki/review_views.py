import json
from decimal import Decimal, InvalidOperation

from django import forms
from django.contrib.auth.decorators import user_passes_test
from django.core import signing
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils.text import slugify
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_http_methods

from . import models as m
from .review_logic import (
    ATTR_LABELS,
    AUTO_NA_RULES,
    BOOL_FIELDS,
    parse_bool_choice,
    readable_source,
    save_entity_tags,
    save_spec_and_measurements,
    suggested_body_type_codes,
    suggested_extra_params,
)
from .storage import ObjectStore


staff = user_passes_test(lambda u: u.is_active and u.is_superuser, login_url='/admin/login/')
D = m.ReviewRow.Decision


class TargetForm(forms.Form):
    brand = forms.ModelChoiceField(m.Brand.objects.filter(deleted_at__isnull=True).order_by('name', 'id'), required=False, label='已有品牌')
    brand_rename = forms.CharField(required=False, max_length=200, label='修改选中品牌名称')
    new_brand = forms.CharField(required=False, max_length=200, label='或新建品牌')
    project = forms.ModelChoiceField(m.Project.objects.filter(deleted_at__isnull=True).order_by('name', 'id'), required=False, label='已有企划')
    project_rename = forms.CharField(required=False, max_length=200, label='修改选中企划名称')
    new_project = forms.CharField(required=False, max_length=200, label='或新建企划')
    doll = forms.ModelChoiceField(m.Doll.objects.filter(deleted_at__isnull=True).order_by('name', 'id'), required=False, label='已有人偶')
    doll_rename = forms.CharField(required=False, max_length=200, label='修改选中人偶名称')
    new_doll = forms.CharField(required=False, max_length=200, label='或新建人偶')
    doll_description = forms.CharField(required=False, label='人偶介绍', widget=forms.Textarea(attrs={'rows': 2}))
    doll_is_extra = forms.BooleanField(required=False, label='是否额外款（满赠/隐藏/特典等）')
    doll_extra_type = forms.CharField(required=False, max_length=100, label='特殊款说明')
    doll_is_secret = forms.ChoiceField(required=False, choices=[('', '未知'), ('true', '是'), ('false', '否')], label='是否隐藏款')
    doll_is_carded = forms.ChoiceField(required=False, choices=[('', '未知'), ('true', '是'), ('false', '否')], label='是否吊卡')
    doll_image_row = forms.IntegerField(required=False, min_value=1, label='用作新建人偶主图的旧记录 ID')
    rationale = forms.CharField(required=False, max_length=1000, label='校对备注')

    def clean(self):
        data = super().clean()
        for name in ('brand', 'project', 'doll'):
            if data.get(name) and data.get('new_' + name):
                self.add_error('new_' + name, '请选择已有对象或新建对象，不可同时填写。')
            if data.get(name) and data[name].deleted_at:
                self.add_error(name, '此对象已软删除。')
        if any(data.get(k) for k in ('brand', 'new_brand')) and not (data.get('project') or data.get('new_project')):
            self.add_error('brand', '请先选择或新建企划，再指定其品牌。')
        if data.get('doll_image_row') and not data.get('new_doll'):
            self.add_error('doll_image_row', '主图来源仅可用于新建人偶。')
        return data


ROW_DECISIONS = [*D.choices, ('part', '保留为部件')]


class RowForm(forms.Form):
    decision = forms.ChoiceField(choices=ROW_DECISIONS, label='处理方式')
    name = forms.CharField(max_length=200, label='确认的部件名称', required=False)
    part_type = forms.ModelChoiceField(m.DictEntry.objects.filter(dict_type=m.DictType.PART).order_by('sort_order'),
                                      required=False, label='确认的部件类型')
    use_image = forms.BooleanField(required=False, label='将此记录图片设为新建企划/人偶封面')

    def clean(self):
        data = super().clean()
        if data.get('decision') in ('part', D.DOLL, D.PROJECT, D.INDEPENDENT):
            for field in ('name', 'part_type'):
                if not data.get(field):
                    self.add_error(field, '公开部件前请确认名称和类型。')
        return data


def parse_row_extras(post, row):
    prefix = f'r{row.pk}-'
    spec_flags = {}
    for field, _ in BOOL_FIELDS:
        raw = post.get(prefix + field, m.SpecStatus.PENDING)
        if raw in m.SpecStatus.values:
            spec_flags[field] = raw

    term_ids_by_attr = {}
    for attr_type, _ in ATTR_LABELS:
        raw_ids = post.getlist(prefix + 'term_' + attr_type)
        term_ids = [int(val) for val in raw_ids if val.isdecimal()]
        if term_ids:
            term_ids_by_attr[attr_type] = term_ids

    extra_params = []
    labels = post.getlist(prefix + 'extra_label')
    values = post.getlist(prefix + 'extra_value')
    for lbl, val in zip(labels, values):
        lbl, val = lbl.strip(), val.strip()
        if lbl and val:
            extra_params.append({'label': lbl, 'value': val})

    measurements = {}
    for code in m.METRICS:
        raw_val = post.get(prefix + 'm_' + code, '').strip()
        raw_note = post.get(prefix + 'mn_' + code, '').strip()
        if raw_val:
            try:
                d = Decimal(raw_val)
                if not d.is_finite() or d < 0:
                    raise ValueError
                scaled = d * 10
                if scaled != scaled.to_integral_value():
                    raise ValueError
                val_tenth_mm = int(scaled)
                if not 0 <= val_tenth_mm <= 2_147_483_647:
                    raise ValueError
            except (InvalidOperation, ValueError) as exc:
                raise ValidationError(f'记录 #{row.source.old_id} 的 {m.METRICS[code]} 必须是 0 或正数(mm，最多一位小数)。') from exc
            measurements[code] = (val_tenth_mm, raw_note)

    tag_ids = [int(x) for x in post.getlist(prefix + 'tags') if x.isdecimal()]
    rec_tag_ids = [int(x) for x in post.getlist(prefix + 'rec_tags') if x.isdecimal()]

    return {
        'spec_flags': spec_flags,
        'term_ids_by_attr': term_ids_by_attr,
        'extra_params': extra_params,
        'measurements': measurements,
        'tag_ids': tag_ids,
        'rec_tag_ids': rec_tag_ids,
    }


def parse_target_tags(post):
    return {
        'project': {
            'tag_ids': [int(x) for x in post.getlist('project_tags') if x.isdecimal()],
            'rec_tag_ids': [int(x) for x in post.getlist('project_rec_tags') if x.isdecimal()],
        },
        'doll': {
            'tag_ids': [int(x) for x in post.getlist('doll_tags') if x.isdecimal()],
            'rec_tag_ids': [int(x) for x in post.getlist('doll_rec_tags') if x.isdecimal()],
        },
    }


def review_queryset():
    return m.ReviewCase.objects.annotate(total=Count('rows'), pending=Count('rows', filter=Q(rows__decision=D.PENDING)))


@staff
@never_cache
@require_GET
def index(request):
    cases = review_queryset()
    query = request.GET.get('q', '').strip()[:200]
    state = request.GET.get('state', 'pending')
    if query:
        match = Q(title__icontains=query) | Q(rows__source__payload__icontains=query)
        if query.isdecimal() and len(query) < 19:
            match |= Q(rows__source__old_id=int(query))
        cases = cases.filter(pk__in=m.ReviewCase.objects.filter(match).values('pk'))
    if state == 'done':
        cases = cases.filter(pending=0)
    elif state != 'all':
        cases = cases.filter(pending__gt=0)
    total_rows = m.ReviewRow.objects.count()
    pending_rows = m.ReviewRow.objects.filter(decision=D.PENDING).count()
    done_rows = total_rows - pending_rows
    pct = round(done_rows * 100 / total_rows) if total_rows else 0
    page = Paginator(cases.order_by('-pending', 'id'), 30).get_page(request.GET.get('page'))
    return render(request, 'wiki/review_index.html', {
        'page': page, 'q': query, 'state': state,
        'total_rows': total_rows, 'pending_rows': pending_rows, 'done_rows': done_rows, 'pct': pct,
    })


def validate_selection(data, selections, sources):
    if not selections:
        raise ValidationError('至少选择一条记录进行确认（不能全选「未核对」）。')
    has_project = bool(data['project'] or data['new_project'])
    has_doll = bool(data['doll'] or data['new_doll'])
    if any(item['decision'] in (D.PROJECT, D.AS_PROJECT) for _, item, _ in selections) and not has_project:
        raise ValidationError('选择「转为企划」或「关联企划」时，请在上方选择已有企划或填写新建企划名称。')
    if any(item['decision'] in (D.DOLL, D.AS_DOLL) for _, item, _ in selections) and not has_doll:
        raise ValidationError('选择「转为人偶」或「关联人偶」时，请在上方选择已有人偶或填写新建人偶名称。')
    if data['doll'] and not any(item['decision'] in ('part', D.DOLL, D.AS_DOLL) for _, item, _ in selections):
        raise ValidationError('选择了已有人偶时，至少一条记录需设为「转为人偶」或「保留为部件」。')
    if data['project'] and not (data['new_doll'] or any(item['decision'] in ('part', D.PROJECT, D.AS_PROJECT) for _, item, _ in selections)):
        raise ValidationError('选择了已有企划时，至少一条记录需设为「转为企划」或「保留为部件」，或同时新建该企划下的人偶。')
    if data['doll_image_row'] and not any(row.source.old_id == data['doll_image_row'] and row.part.image_id for row in sources):
        raise ValidationError('主图来源必须是本组内带图的旧记录。')


def enable(obj, changes):
    if obj and not obj.is_enabled:
        obj.is_enabled = True
        obj.save(update_fields=['is_enabled'])
        changes.append({'action': 'enable', 'type': obj._meta.model_name, 'id': obj.pk, 'name': obj.name})


def apply(case, actor, data, picks, sources, target_tags=None):
    changes = []

    def new(model, name, **values):
        result = model(name=name, **values)
        result.full_clean()
        result.save()
        changes.append({'action': 'create', 'type': result._meta.model_name, 'id': result.pk, 'name': name})
        return result

    cover_image = None
    for row, choice, _ in picks:
        if choice.get('use_image') and row.part.image_id:
            cover_image = row.part.image
            break
    if not cover_image and data.get('doll_image_row'):
        cover_image = next((r.part.image for r in sources if r.source.old_id == data['doll_image_row']), None)

    brand = data['brand']
    if data['new_brand']:
        brand = new(m.Brand, data['new_brand'])
    elif brand and data.get('brand_rename', '').strip() and data['brand_rename'].strip() != brand.name:
        old_name = brand.name
        brand.name = data['brand_rename'].strip()
        brand.full_clean()
        brand.save(update_fields=['name'])
        changes.append({'action': 'rename', 'type': 'brand', 'id': brand.pk, 'before': old_name, 'after': brand.name})

    project = data['project']
    if data['new_project']:
        proj_img = cover_image if any(c['decision'] == D.AS_PROJECT for _, c, _ in picks) and not data['new_doll'] else None
        project = new(m.Project, data['new_project'], brand=brand, image=proj_img)
    elif project:
        proj_updates = []
        if data.get('project_rename', '').strip() and data['project_rename'].strip() != project.name:
            old_name = project.name
            project.name = data['project_rename'].strip()
            proj_updates.append('name')
            changes.append({'action': 'rename', 'type': 'project', 'id': project.pk, 'before': old_name, 'after': project.name})
        if brand and project.brand_id != brand.pk:
            old_brand = project.brand_id
            project.brand = brand
            proj_updates.append('brand')
            changes.append({'action': 'rebind_brand', 'type': 'project', 'id': project.pk, 'before': old_brand, 'after': brand.pk})
        if proj_updates:
            project.full_clean()
            project.save(update_fields=proj_updates)

    doll = data['doll']
    if data['new_doll']:
        doll = new(
            m.Doll, data['new_doll'], project=project, image=cover_image,
            description=data.get('doll_description', ''),
            is_extra=bool(data.get('doll_is_extra')),
            extra_type=data.get('doll_extra_type', ''),
            is_secret=parse_bool_choice(data.get('doll_is_secret', '')),
            is_carded=parse_bool_choice(data.get('doll_is_carded', '')),
        )
    elif doll:
        doll_updates = []
        if data.get('doll_rename', '').strip() and data['doll_rename'].strip() != doll.name:
            old_name = doll.name
            doll.name = data['doll_rename'].strip()
            doll_updates.append('name')
            changes.append({'action': 'rename', 'type': 'doll', 'id': doll.pk, 'before': old_name, 'after': doll.name})
        if project and doll.project_id != project.pk:
            old_proj = doll.project_id
            doll.project = project
            doll_updates.append('project')
            changes.append({'action': 'rebind_project', 'type': 'doll', 'id': doll.pk, 'before': old_proj, 'after': project.pk})
        if doll_updates:
            doll.full_clean()
            doll.save(update_fields=doll_updates)
    project = project or (doll.project if doll else None)
    if project and project.deleted_at or project and project.brand and project.brand.deleted_at:
        raise ValidationError('关联的企划或品牌已软删除。')
    enable(project.brand if project else brand, changes)
    enable(project, changes)
    enable(doll, changes)
    if project and target_tags:
        save_entity_tags(
            'project', project.pk,
            tag_ids=target_tags['project']['tag_ids'],
            recommended_tag_ids=target_tags['project']['rec_tag_ids'],
        )
    if doll and target_tags:
        save_entity_tags(
            'doll', doll.pk,
            tag_ids=target_tags['doll']['tag_ids'],
            recommended_tag_ids=target_tags['doll']['rec_tag_ids'],
        )

    for row, choice, extras in picks:
        part = row.part
        state = choice['decision']
        is_part_decision = state in ('part', D.INDEPENDENT, D.PROJECT, D.DOLL)
        if state == 'part':
            resolved_state = D.DOLL if doll else (D.PROJECT if project else D.INDEPENDENT)
        else:
            resolved_state = state
        change = {
            'action': resolved_state, 'type': 'part', 'id': part.pk, 'source_id': row.source.old_id,
            'before': {'name': part.name, 'part_type': part.part_type_id, 'is_enabled': part.is_enabled},
        }
        if is_part_decision:
            if part.deleted_at:
                raise ValidationError(f'部件 #{part.pk} 已软删除。')
            part.name, part.part_type, part.is_enabled = choice['name'], choice['part_type'], True
            part.full_clean()
            part.save(update_fields=['name', 'part_type', 'is_enabled'])
            save_spec_and_measurements(
                'part', part.pk,
                spec_flags=extras['spec_flags'],
                term_ids_by_attr=extras['term_ids_by_attr'],
                extra_params=extras['extra_params'],
                measurements=extras['measurements'],
            )
            save_entity_tags(
                'part', part.pk,
                tag_ids=extras['tag_ids'],
                recommended_tag_ids=extras['rec_tag_ids'],
            )
        else:
            if part.is_enabled:
                part.is_enabled = False
                part.save(update_fields=['is_enabled'])

        if resolved_state == D.AS_PROJECT:
            if choice.get('use_image') and part.image_id and not project.image_id:
                project.image = part.image
                project.save(update_fields=['image'])
            save_spec_and_measurements(
                'project', project.pk,
                spec_flags=extras['spec_flags'],
                term_ids_by_attr=extras['term_ids_by_attr'],
                extra_params=extras['extra_params'],
                measurements=extras['measurements'],
            )
            save_entity_tags(
                'project', project.pk,
                tag_ids=extras['tag_ids'],
                recommended_tag_ids=extras['rec_tag_ids'],
            )
            change['migrated_to'] = {'type': 'project', 'id': project.pk, 'measurements': len(extras['measurements'])}
        elif resolved_state == D.AS_DOLL:
            if choice.get('use_image') and part.image_id and not doll.image_id:
                doll.image = part.image
                doll.save(update_fields=['image'])
            save_spec_and_measurements(
                'doll', doll.pk,
                spec_flags=extras['spec_flags'],
                term_ids_by_attr=extras['term_ids_by_attr'],
                extra_params=extras['extra_params'],
                measurements=extras['measurements'],
            )
            save_entity_tags(
                'doll', doll.pk,
                tag_ids=extras['tag_ids'],
                recommended_tag_ids=extras['rec_tag_ids'],
            )
            change['migrated_to'] = {'type': 'doll', 'id': doll.pk, 'measurements': len(extras['measurements'])}
        elif is_part_decision:
            if project:
                m.ProjectPart.objects.get_or_create(project=project, part=part)
                change['project_id'] = project.pk
            if doll:
                m.DollPart.objects.get_or_create(doll=doll, part=part)
                change['doll_id'] = doll.pk

        change['after'] = {'name': part.name, 'part_type': part.part_type_id, 'is_enabled': part.is_enabled}
        row.decision = resolved_state
        row.save(update_fields=['decision'])
        changes.append(change)
    m.ReviewCommit.objects.create(case=case, actor=actor, changes={'rationale': data['rationale'], 'actions': changes})


def build_row_context(row, post=None):
    prefix = f'r{row.pk}-'
    payload_text = json.dumps(row.source.payload, ensure_ascii=False, indent=2)
    existing_spec = m.EntitySpec.objects.filter(target_type='part', target_id=row.part.pk).prefetch_related('terms').first()

    spec_flags = {}
    selected_terms = {}
    extra_params = []
    if post is not None:
        for f, _ in BOOL_FIELDS:
            spec_flags[f] = post.get(prefix + f, m.SpecStatus.PENDING)
        for attr_type, _ in ATTR_LABELS:
            selected_terms[attr_type] = {int(x) for x in post.getlist(prefix + 'term_' + attr_type) if x.isdecimal()}
        for lbl, val in zip(post.getlist(prefix + 'extra_label'), post.getlist(prefix + 'extra_value')):
            if lbl.strip() or val.strip():
                extra_params.append({'label': lbl, 'value': val})
    else:
        if existing_spec:
            for f, _ in BOOL_FIELDS:
                spec_flags[f] = getattr(existing_spec, f, m.SpecStatus.PENDING)
            for t in existing_spec.terms.all():
                selected_terms.setdefault(t.attr_type, set()).add(t.term_id)
            extra_params = list(existing_spec.extra_params or [])
        if not extra_params:
            extra_params = suggested_extra_params(row)

    bool_rows = [
        {'code': fcode, 'label': flabel, 'value': spec_flags.get(fcode, m.SpecStatus.PENDING)}
        for fcode, flabel in BOOL_FIELDS
    ]

    all_dicts = list(m.DictEntry.objects.filter(is_enabled=True).order_by('dict_type', 'sort_order', 'id'))
    by_type = {}
    for d in all_dicts:
        by_type.setdefault(d.dict_type, []).append(d)
    if post is None and not selected_terms.get('body_type'):
        suggested_codes = set(suggested_body_type_codes(row))
        if suggested_codes:
            selected_terms['body_type'] = {t.pk for t in by_type.get(m.DictType.BODY, []) if t.dict_code in suggested_codes}
    dict_groups = []
    for attr_type, attr_label in ATTR_LABELS:
        entries = by_type.get(m.ATTR_TYPES[attr_type], [])
        chosen = set(selected_terms.get(attr_type, set()))
        if post is None and not chosen:
            pending_entry = next((t for t in entries if t.dict_code == 'pending'), None)
            if pending_entry:
                chosen.add(pending_entry.pk)
        terms = [{'id': t.pk, 'code': t.dict_code, 'name': t.name, 'checked': t.pk in chosen} for t in entries]
        if terms:
            dict_groups.append({'attr_type': attr_type, 'label': attr_label, 'terms': terms})

    meas_by_code = {x.metric_code: {'value_mm': x.format_mm(), 'note': x.note} for x in row.part.measurements.all()}
    metric_rows = []
    filled_count = 0
    for code, label in m.METRICS.items():
        if post is not None:
            val_mm = post.get(prefix + 'm_' + code, '')
            note = post.get(prefix + 'mn_' + code, '')
        else:
            val_mm = meas_by_code.get(code, {}).get('value_mm', '')
            note = meas_by_code.get(code, {}).get('note', '')
        if val_mm or note:
            filled_count += 1
        metric_rows.append({'code': code, 'label': label, 'value_mm': val_mm, 'note': note})

    if post is not None:
        selected_tags = [int(x) for x in post.getlist(prefix + 'tags') if x.isdecimal()]
        selected_rec_tags = [int(x) for x in post.getlist(prefix + 'rec_tags') if x.isdecimal()]
    else:
        part_tags = list(m.EntityTag.objects.filter(target_type='part', target_id=row.part.pk))
        selected_tags = [x.tag_id for x in part_tags]
        selected_rec_tags = [x.tag_id for x in part_tags if x.is_recommended]

    return {
        'source_info': readable_source(row),
        'payload': payload_text,
        'bool_rows': bool_rows,
        'dict_groups': dict_groups,
        'extra_params': extra_params,
        'metric_rows': metric_rows,
        'meas_count': filled_count,
        'selected_tags_json': json.dumps(selected_tags),
        'selected_rec_tags_json': json.dumps(selected_rec_tags),
    }


@staff
@never_cache
@require_http_methods(['GET', 'POST'])
def detail(request, pk):
    case = get_object_or_404(m.ReviewCase, pk=pk)
    posted = request.method == 'POST'
    error = ''
    preview = None
    preview_token = ''

    with transaction.atomic():
        rows = list(case.rows.select_related('source', 'part__image', 'part__part_type').order_by('source__old_id'))
        form = TargetForm(request.POST if posted else None)
        entries = []
        picks = []
        valid = form.is_valid() if posted else False
        for row in rows:
            ctx = build_row_context(row, request.POST if posted else None)
            rf = RowForm(request.POST if posted else None, prefix=f'r{row.pk}', initial={
                'decision': D.PENDING, 'name': row.part.name, 'part_type': row.part.part_type_id,
            }) if row.decision == D.PENDING else None
            if rf and posted:
                if not rf.is_valid():
                    valid = False
                elif rf.cleaned_data['decision'] != D.PENDING:
                    try:
                        extras = parse_row_extras(request.POST, row)
                        picks.append((row, rf.cleaned_data, extras))
                    except ValidationError as exc:
                        valid = False
                        error = ' '.join(exc.messages)
            if posted and not rf and request.POST.get(f'r{row.pk}-decision') not in (None, D.PENDING):
                valid = False
                error = '有记录已由其他操作确认，请刷新后重做。'
            entries.append((row, rf, ctx))
        if valid:
            try:
                targets = form.cleaned_data
                validate_selection(targets, picks, rows)
                fields = {key: value for key, value in request.POST.lists()
                          if key not in {'stage', 'csrfmiddlewaretoken', 'preview_token'}}
                fingerprint = [request.user.pk, case.pk, fields]
                if request.POST.get('stage') == 'commit':
                    try:
                        signed = signing.loads(request.POST.get('preview_token', ''), salt='catalog-review', max_age=1800)
                    except signing.BadSignature:
                        signed = None
                    if signed != fingerprint:
                        raise ValidationError('表单已变化或预览已过期，请重新预览。')
                    target_tags = parse_target_tags(request.POST)
                    with transaction.atomic():
                        apply(case, request.user, targets, picks, rows, target_tags=target_tags)
                    return redirect('review-detail', pk=case.pk)
                def preview_label(action):
                    if action == 'part':
                        if targets.get('doll') or targets.get('new_doll'):
                            return '保留为部件（关联人偶及企划）' if (targets.get('project') or targets.get('new_project')) else '保留为部件（关联人偶）'
                        if targets.get('project') or targets.get('new_project'):
                            return '保留为部件（关联企划）'
                        return '独立部件'
                    return dict(ROW_DECISIONS)[action]
                preview = [(r, a, preview_label(a['decision']), e) for r, a, e in picks]
                preview_token = signing.dumps(fingerprint, salt='catalog-review', compress=True)
            except ValidationError as exc:
                error = ' '.join(exc.messages)

        brands_meta = json.dumps(
            {str(b.pk): {'name': b.name} for b in m.Brand.objects.filter(deleted_at__isnull=True)},
            ensure_ascii=False,
        )
        projects_meta = json.dumps(
            {str(p.pk): {'name': p.name, 'brand_id': p.brand_id, 'brand_name': p.brand.name if p.brand_id else ''}
             for p in m.Project.objects.select_related('brand').filter(deleted_at__isnull=True)},
            ensure_ascii=False,
        )
        dolls_meta = json.dumps(
            {str(d.pk): {'name': d.name, 'project_id': d.project_id, 'project_name': d.project.name if d.project_id else ''}
             for d in m.Doll.objects.select_related('project').filter(deleted_at__isnull=True)},
            ensure_ascii=False,
        )
        tags_by_type = {}
        for t in m.Tag.objects.select_related('category').order_by('category__sort_order', 'name'):
            tags_by_type.setdefault(t.target_type, []).append({'id': t.pk, 'name': t.name, 'category': t.category.name})
        projects_tags = {}
        dolls_tags = {}
        for et in m.EntityTag.objects.filter(target_type__in=('project', 'doll')):
            bucket = projects_tags if et.target_type == 'project' else dolls_tags
            entry = bucket.setdefault(str(et.target_id), {'tags': [], 'rec_tags': []})
            entry['tags'].append(et.tag_id)
            if et.is_recommended:
                entry['rec_tags'].append(et.tag_id)
        target_tags_init = parse_target_tags(request.POST) if posted else {'project': {'tag_ids': [], 'rec_tag_ids': []}, 'doll': {'tag_ids': [], 'rec_tag_ids': []}}
        part_type_codes = {
            str(d.pk): d.dict_code
            for d in m.DictEntry.objects.filter(dict_type=m.DictType.PART)
        }
        return render(request, 'wiki/review_detail.html', {
            'case': case, 'entries': entries, 'form': form, 'preview': preview,
            'preview_token': preview_token,
            'targets': form.cleaned_data if posted and hasattr(form, 'cleaned_data') else {},
            'error': error, 'commits': case.commits.order_by('-id'),
            'brands_meta': brands_meta, 'projects_meta': projects_meta, 'dolls_meta': dolls_meta,
            'tags_by_type_json': json.dumps(tags_by_type, ensure_ascii=False),
            'projects_tags_json': json.dumps(projects_tags, ensure_ascii=False),
            'dolls_tags_json': json.dumps(dolls_tags, ensure_ascii=False),
            'target_tags_json': json.dumps(target_tags_init, ensure_ascii=False),
            'part_type_codes_json': json.dumps(part_type_codes, ensure_ascii=False),
            'auto_na_rules_json': json.dumps(AUTO_NA_RULES, ensure_ascii=False),
            'spec_status_choices': m.SpecStatus.choices,
        })


@staff
@never_cache
@require_http_methods(['GET', 'POST'])
def tags_library(request):
    if request.method == 'GET' and request.GET.get('format') == 'json':
        by_type = {'project': [], 'doll': [], 'part': []}
        for t in m.Tag.objects.select_related('category').order_by('category__sort_order', 'name'):
            by_type.setdefault(t.target_type, []).append({'id': t.pk, 'name': t.name, 'category': t.category.name})
        return JsonResponse(by_type)

    error = ''
    message = ''
    if request.method == 'POST':
        action = request.POST.get('action')
        try:
            if action == 'add_category':
                name = request.POST.get('cat_name', '').strip()
                raw_code = request.POST.get('cat_code', '').strip()
                if not name:
                    raise ValidationError('分类名称不能为空。')
                code = slugify(raw_code or name)[:32] or f'cat_{m.DictEntry.objects.filter(dict_type=m.DictType.TAG).count() + 1}'
                if m.DictEntry.objects.filter(dict_type=m.DictType.TAG, name=name).exists():
                    raise ValidationError(f'标签分类「{name}」已存在。')
                entry = m.DictEntry(dict_type=m.DictType.TAG, dict_code=code, name=name)
                entry.full_clean()
                entry.save()
                message = f'已添加标签分类：{entry.name}（{entry.dict_code}）'
            elif action == 'add_tag':
                name = request.POST.get('tag_name', '').strip()
                cat_id = request.POST.get('tag_category', '')
                target_type = request.POST.get('target_type', '')
                if not name or target_type not in m.CATALOG or not cat_id.isdecimal():
                    raise ValidationError('请完整填写标签名称、分类与适用对象。')
                cat = m.DictEntry.objects.filter(pk=int(cat_id), dict_type=m.DictType.TAG, is_enabled=True).first()
                if not cat:
                    raise ValidationError('所选标签分类无效或已停用。')
                tag = m.Tag(name=name, category=cat, target_type=target_type)
                tag.save()
                message = f'已添加标签：{tag.name}（{cat.name} / {tag.get_target_type_display()}）'
        except ValidationError as exc:
            error = ' '.join(exc.messages)

    categories = list(m.DictEntry.objects.filter(dict_type=m.DictType.TAG).order_by('sort_order', 'id'))
    tags_qs = m.Tag.objects.select_related('category').order_by('target_type', 'category__sort_order', 'name')
    filter_type = request.GET.get('target_type', '')
    filter_cat = request.GET.get('category', '')
    if filter_type in m.CATALOG:
        tags_qs = tags_qs.filter(target_type=filter_type)
    if filter_cat.isdecimal():
        tags_qs = tags_qs.filter(category_id=int(filter_cat))
    return render(request, 'wiki/review_tags.html', {
        'categories': categories,
        'enabled_categories': [c for c in categories if c.is_enabled],
        'tags': list(tags_qs),
        'filter_type': filter_type,
        'filter_cat': filter_cat,
        'error': error,
        'message': message,
    })


@staff
@never_cache
@require_GET
def source_image(request, pk):
    row = get_object_or_404(m.ReviewRow.objects.select_related('part__image'), pk=pk, part__image__isnull=False)
    image = row.part.image
    response = HttpResponse(ObjectStore().read(image.key), content_type=image.content_type)
    response['X-Content-Type-Options'] = 'nosniff'
    return response
