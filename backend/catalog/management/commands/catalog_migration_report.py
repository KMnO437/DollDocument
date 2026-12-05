import json
from collections import Counter

from django.core.management.base import BaseCommand

from catalog.models import Brand, Doll, DollPart, LegacyMapping, Part, PartImage, Plan, PlanItem, PlanLegacyMapping, Project, Review


class Command(BaseCommand):
    help = 'Report phase-2 reconciliation counts and list the catalog rows awaiting review (no user data).'

    def handle(self, *args, **options):
        parts = Part.objects.filter(legacy_mappings__source='phase1_uuid').prefetch_related('legacy_mappings')
        summary = Counter(dict.fromkeys(Review.values, 0))
        review = []
        for part in parts:
            summary[part.review] += 1
            if part.review == Review.REVIEW:
                review.append({
                    'part_id': part.pk, 'kind': part.kind, 'series': part.series, 'name': part.name,
                    'identifiers': {source: sorted(m.key for m in part.legacy_mappings.all() if m.source == source)
                                    for source in ('phase1_uuid', 'old_site')},
                    'reason': part.review_note,
                })
        counts = {model._meta.model_name: model.objects.count() for model in
                  (Brand, Project, Doll, DollPart, Part, PartImage, Plan, PlanItem, PlanLegacyMapping)}
        counts['part_identifiers'] = dict(Counter(LegacyMapping.objects.values_list('source', flat=True)))
        self.stdout.write(json.dumps({'counts': counts, 'imported_part_review': summary, 'review_queue': review},
                                     ensure_ascii=False, indent=2))
