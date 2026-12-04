"""Start an isolated, disposable loopback-only Django instance for browser tests."""
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'backend'))

with TemporaryDirectory(prefix='dolldocument-e2e-') as directory:
    root = Path(directory)
    os.environ.update(DJANGO_SETTINGS_MODULE='dollsite.settings', DOLL_DEBUG='1',
                      DOLL_ALLOWED_HOSTS='127.0.0.1', DOLL_DB_PATH=str(root / 'db.sqlite3'),
                      DOLL_MEDIA_ROOT=str(root / 'media'), DOLL_STATIC_ROOT=str(root / 'static'))
    import django
    django.setup()
    from django.contrib.auth import get_user_model
    from django.core.management import call_command

    call_command('migrate', interactive=False, verbosity=0)
    call_command('import_catalog')
    users = get_user_model().objects
    users.create_user(username='alice', password='browser-test-only')
    users.create_user(username='bob', password='browser-test-only')
    users.create_superuser(username='test-admin', password='browser-test-only')
    call_command('runserver', '127.0.0.1:18080', use_reloader=False)
