import json
from pathlib import Path

from ._phase2_evidence import classify, project_for


def copy_catalog(apps, schema_editor):
    db = schema_editor.connection.alias

    def rows(name):
        return apps.get_model('catalog', name).objects.using(db)

    def reconnect(mapping, old_id, description):
        try:
            return mapping[old_id]
        except KeyError as exc:
            raise RuntimeError(f'Cannot reconnect {description}: missing phase-1 part {old_id}') from exc

    seed = Path(__file__).resolve().parents[1] / 'seed/catalog.json'
    expected = {row['id']: row for row in json.loads(seed.read_text(encoding='utf-8'))}
    projects, parts, plans = {}, {}, {}
    for old in rows('Phase1Part').order_by('pk').iterator():
        old_uuid = str(old.pk)
        fields = {k: getattr(old, k) for k in ('kind', 'series', 'name', 'details')}
        review, note, key = classify(old_uuid, fields, expected)
        new = rows('Part').create(**fields, review=review, review_note=note,
                                  source_project_id=project_for(apps, db, key, projects))
        parts[old.pk] = new.pk
        rows('LegacyMapping').create(source='phase1_uuid', key=old_uuid, part_id=new.pk)

    for old in rows('Phase1LegacyMapping').iterator():
        rows('LegacyMapping').create(source='old_site', key=old.key,
                                     part_id=reconnect(parts, old.part_id, f'alias {old.key!r}'))
    for old in rows('Phase1PartImage').iterator():
        rows('PartImage').create(part_id=reconnect(parts, old.part_id, 'image'),
                                 content_type=old.content_type, data=old.data)

    item_count = 0
    for old in rows('Phase1Plan').order_by('pk').iterator():
        new = rows('Plan').create(owner_id=old.owner_id, name=old.name)
        rows('Plan').filter(pk=new.pk).update(updated_at=old.updated_at)
        rows('PlanLegacyMapping').create(old_uuid=old.pk, plan_id=new.pk, target_id=new.pk)
        plans[old.pk] = new.pk
        for slot in ('body', 'head', 'face', 'eye'):
            old_id = getattr(old, f'{slot}_id')
            if old_id is not None:
                rows('PlanItem').create(plan_id=new.pk, slot=slot, position=0,
                                        part_id=reconnect(parts, old_id, f'plan {old.pk} / {slot}'))
                item_count += 1

    # Keep extant Django Admin logs pointing to the same resource after the change.
    logs = apps.get_model('admin', 'LogEntry').objects.using(db)
    content_types = apps.get_model('contenttypes', 'ContentType').objects.using(db)
    for model, mapping in [('part', parts), ('plan', plans)]:
        ct_id = content_types.filter(app_label='catalog', model=model).values_list('pk', flat=True).first()
        if ct_id is not None:
            for old_id, new_id in mapping.items():
                logs.filter(content_type_id=ct_id, object_id=str(old_id)).update(object_id=str(new_id))

    for name, count in {
        'Part': rows('Phase1Part').count(),
        'LegacyMapping': len(parts) + rows('Phase1LegacyMapping').count(),
        'PartImage': rows('Phase1PartImage').count(),
        'Plan': rows('Phase1Plan').count(),
        'PlanLegacyMapping': len(plans),
        'PlanItem': item_count,
    }.items():
        if rows(name).count() != count:
            raise RuntimeError(f'Phase 2 reconciliation failed for {name}: expected {count}')
    schema_editor.connection.check_constraints()
