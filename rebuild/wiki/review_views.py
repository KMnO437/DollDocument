import json

from django import forms
from django.contrib.auth.decorators import user_passes_test
from django.core import signing
from django.core.exceptions import ValidationError
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Count, Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_http_methods

from . import models as m
from .storage import ObjectStore


staff = user_passes_test(lambda u: u.is_active and u.is_superuser, login_url='/admin/login/')
D = m.ReviewRow.Decision


class TargetForm(forms.Form):
    brand = forms.ModelChoiceField(m.Brand.objects.order_by('name', 'id'), required=False, label='已有品牌')
    new_brand = forms.CharField(required=False, max_length=200, label='或新建品牌')
    project = forms.ModelChoiceField(m.Project.objects.order_by('name', 'id'), required=False, label='已有企划')
    new_project = forms.CharField(required=False, max_length=200, label='或新建企划')
    doll = forms.ModelChoiceField(m.Doll.objects.order_by('name', 'id'), required=False, label='已有人偶')
    new_doll = forms.CharField(required=False, max_length=200, label='或新建人偶')
    doll_image_row = forms.IntegerField(required=False, min_value=1, label='用作新建人偶主图的旧记录 ID')
    rationale = forms.CharField(required=False, max_length=1000, label='校对备注')

    def clean(self):
        data = super().clean()
        for name in ('brand', 'project', 'doll'):
            if data.get(name) and data.get('new_' + name):
                self.add_error('new_' + name, '请选择已有对象或新建对象，不可同时填写。')
            if data.get(name) and data[name].deleted_at:
                self.add_error(name, '此对象已软删除。')
        if data.get('doll') and any(data.get(k) for k in ('project', 'new_project', 'brand', 'new_brand')):
            self.add_error('doll', '关联已有人偶时，不在这里更改它的企划或品牌。')
        if data.get('project') and any(data.get(k) for k in ('brand', 'new_brand')):
            self.add_error('project', '关联已有企划时，不在这里更改它的品牌。')
        if any(data.get(k) for k in ('brand', 'new_brand')) and not data.get('new_project'):
            self.add_error('brand', '仅在新建企划时可指定品牌。')
        if data.get('doll_image_row') and not data.get('new_doll'):
            self.add_error('doll_image_row', '主图来源仅可用于新建人偶。')
        return data


class RowForm(forms.Form):
    decision = forms.ChoiceField(choices=D.choices, label='处理方式')
    name = forms.CharField(max_length=200, label='确认的部件名称', required=False)
    part_type = forms.ModelChoiceField(m.DictEntry.objects.filter(dict_type=m.DictType.PART).order_by('sort_order'),
                                      required=False, label='确认的部件类型')

    def clean(self):
        data = super().clean()
        if data.get('decision') in (D.DOLL, D.PROJECT, D.INDEPENDENT):
            for field in ('name', 'part_type'):
                if not data.get(field):
                    self.add_error(field, '公开部件前请确认名称和类型。')
        return data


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
    page = Paginator(cases.order_by('-pending', 'id'), 30).get_page(request.GET.get('page'))
    return render(request, 'wiki/review_index.html', {'page': page, 'q': query, 'state': state,
                  'total_rows': m.ReviewRow.objects.count(), 'pending_rows': m.ReviewRow.objects.filter(decision=D.PENDING).count()})


def validate_selection(data, selections, sources):
    if not selections:
        raise ValidationError('至少选择一条记录进行确认。')
    if any(item['decision'] == D.PROJECT for _, item in selections) and not (data['project'] or data['new_project']):
        raise ValidationError('选择「关联企划」时，请指定企划。')
    if any(item['decision'] == D.DOLL for _, item in selections) and not (data['doll'] or data['new_doll']):
        raise ValidationError('选择「关联人偶」时，请指定人偶。')
    if data['doll'] and not any(item['decision'] == D.DOLL for _, item in selections):
        raise ValidationError('选择已有的人偶时，至少一条记录需设为「关联人偶」。')
    if data['project'] and not (data['new_doll'] or any(item['decision'] == D.PROJECT for _, item in selections)):
        raise ValidationError('选择已有企划时，请关联一条记录或新建该企划下的人偶。')
    if data['doll_image_row'] and not any(row.source.old_id == data['doll_image_row'] and row.part.image_id for row in sources):
        raise ValidationError('主图来源必须是本组内带图的旧记录。')


def enable(obj, changes):
    if obj and not obj.is_enabled:
        obj.is_enabled = True
        obj.save(update_fields=['is_enabled'])
        changes.append({'action': 'enable', 'type': obj._meta.model_name, 'id': obj.pk, 'name': obj.name})


def apply(case, actor, data, picks, sources):
    changes = []
    def new(model, name, **values):
        result = model(name=name, **values)
        result.full_clean()
        result.save()
        changes.append({'action': 'create', 'type': result._meta.model_name, 'id': result.pk, 'name': name})
        return result

    brand = data['brand']
    if data['new_brand']:
        brand = new(m.Brand, data['new_brand'])
    project = data['project']
    if data['new_project']:
        project = new(m.Project, data['new_project'], brand=brand)
    doll = data['doll']
    if data['new_doll']:
        image = next((r.part.image for r in sources if r.source.old_id == data['doll_image_row']), None)
        doll = new(m.Doll, data['new_doll'], project=project, image=image)
    project = project or (doll.project if doll else None)
    if project and project.deleted_at or project and project.brand and project.brand.deleted_at:
        raise ValidationError('关联的企划或品牌已软删除。')
    enable(project.brand if project else brand, changes)
    enable(project, changes)
    enable(doll, changes)
    for row, choice in picks:
        part = row.part
        state = choice['decision']
        change = {'action': state, 'type': 'part', 'id': part.pk, 'source_id': row.source.old_id,
                  'before': {'name': part.name, 'part_type': part.part_type_id, 'is_enabled': part.is_enabled}}
        if state != D.EVIDENCE:
            if part.deleted_at:
                raise ValidationError(f'部件 #{part.pk} 已软删除。')
            part.name, part.part_type, part.is_enabled = choice['name'], choice['part_type'], True
            part.full_clean()
            part.save(update_fields=['name', 'part_type', 'is_enabled'])
        elif part.is_enabled:
            part.is_enabled = False
            part.save(update_fields=['is_enabled'])
        change['after'] = {'name': part.name, 'part_type': part.part_type_id, 'is_enabled': part.is_enabled}
        if state == D.PROJECT:
            m.ProjectPart.objects.get_or_create(project=project, part=part)
            change['project_id'] = project.pk
        elif state == D.DOLL:
            m.DollPart.objects.get_or_create(doll=doll, part=part)
            change['doll_id'] = doll.pk
        row.decision = state
        row.save(update_fields=['decision'])
        changes.append(change)
    m.ReviewCommit.objects.create(case=case, actor=actor, changes={'rationale': data['rationale'], 'actions': changes})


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
            payload = json.dumps(row.source.payload, ensure_ascii=False, indent=2)
            metrics = list(row.part.measurements.order_by('metric_code'))
            rf = RowForm(request.POST if posted else None, prefix=f'r{row.pk}', initial={
                'decision': D.PENDING, 'name': row.part.name, 'part_type': row.part.part_type_id}) if row.decision == D.PENDING else None
            if rf and posted:
                if not rf.is_valid():
                    valid = False
                elif rf.cleaned_data['decision'] != D.PENDING:
                    picks.append((row, rf.cleaned_data))
            if posted and not rf and request.POST.get(f'r{row.pk}-decision') not in (None, D.PENDING):
                valid = False
                error = '有记录已由其他操作确认，请刷新后重做。'
            entries.append((row, rf, payload, metrics))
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
                    with transaction.atomic():
                        apply(case, request.user, targets, picks, rows)
                    return redirect('review-detail', pk=case.pk)
                preview = [(r, a, dict(D.choices)[a['decision']]) for r, a in picks]
                preview_token = signing.dumps(fingerprint, salt='catalog-review', compress=True)
            except ValidationError as exc:
                error = ' '.join(exc.messages)
        return render(request, 'wiki/review_detail.html', {'case': case, 'entries': entries, 'form': form, 'preview': preview,
                      'preview_token': preview_token, 'targets': form.cleaned_data if posted and hasattr(form, 'cleaned_data') else {}, 'error': error,
                      'commits': case.commits.order_by('-id')})


@staff
@never_cache
@require_GET
def source_image(request, pk):
    row = get_object_or_404(m.ReviewRow.objects.select_related('part__image'), pk=pk, part__image__isnull=False)
    image = row.part.image
    response = HttpResponse(ObjectStore().read(image.key), content_type=image.content_type)
    response['X-Content-Type-Options'] = 'nosniff'
    return response
