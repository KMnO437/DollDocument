from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from wiki.review_logic import prepare_review


class Command(BaseCommand):
    help = 'Initialize review drafts and hide unreviewed catalog in the isolated review database.'

    def add_arguments(self, parser):
        parser.add_argument('--confirm-review-copy', action='store_true')

    def handle(self, *args, **options):
        if not options['confirm_review_copy'] or Path(settings.STATE_DIR).name != 'review':
            raise CommandError('Set WIKI_STATE_DIR to an isolated directory named review, then pass --confirm-review-copy.')
        try:
            with transaction.atomic():
                groups, rows = prepare_review()
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(f'Prepared {groups} review groups and {rows} source rows; nothing published.')
