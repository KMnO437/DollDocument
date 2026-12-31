from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from wiki.models import Image
from wiki.storage import VARIANT_SIZES, generate_variants


class Command(BaseCommand):
    help = 'Generate missing WebP variants once per original, without changing image records.'

    def add_arguments(self, parser):
        parser.add_argument('--sizes', nargs='+', type=int, choices=VARIANT_SIZES, default=VARIANT_SIZES)

    def handle(self, sizes, **options):
        generated = failed = 0
        for digest in Image.objects.values_list('sha256', flat=True).distinct().iterator():
            try:
                generated += generate_variants(digest, sizes)
            except (OSError, ValidationError, ValueError) as exc:
                self.stderr.write(f'{digest}: {exc}')
                failed += 1
        self.stdout.write(f'Generated {generated} variants.')
        if failed:
            raise CommandError(f'Failed to process {failed} originals.')
