from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from wiki import snapshots


class Command(BaseCommand):
    help = 'Export/import trusted catalog snapshots or back up/restore the complete private wiki.'

    def add_arguments(self, parser):
        parser.add_argument('operation', choices=['export', 'import', 'backup', 'restore'])
        parser.add_argument('folder', type=Path)
        parser.add_argument('--destination', type=Path)

    def handle(self, operation, folder, destination, **options):
        if operation == 'restore':
            if not destination:
                raise CommandError('Restore requires a new --destination directory')
            snapshots.restore(folder, destination)
        else:
            if destination:
                raise CommandError('--destination is only valid for restore')
            {'export': snapshots.export_catalog, 'import': snapshots.import_catalog,
             'backup': snapshots.backup}[operation](folder)
        self.stdout.write(self.style.SUCCESS(f'{operation}: {folder}'))
