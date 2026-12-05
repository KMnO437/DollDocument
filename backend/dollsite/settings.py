import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

from .admin_theme import UNFOLD  # Django settings expose this to django-unfold.

BASE_DIR = Path(__file__).resolve().parent.parent
DEBUG = os.getenv('DOLL_DEBUG') == '1'


def setting(key, development=None):
    value = os.getenv(key) or (development if DEBUG else None)
    if not value:
        raise ImproperlyConfigured(f'Set {key} (or DOLL_DEBUG=1 for local development)')
    return value


SECRET_KEY = setting('DOLL_SECRET_KEY', 'local-only-insecure-dolldocument-key')
ALLOWED_HOSTS = setting('DOLL_ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')
CSRF_TRUSTED_ORIGINS = os.getenv('DOLL_CSRF_TRUSTED_ORIGINS', '').split(',') if os.getenv('DOLL_CSRF_TRUSTED_ORIGINS') else []

INSTALLED_APPS = [
    'unfold',  # Its Admin templates must precede django.contrib.admin.
    'django.contrib.admin', 'django.contrib.auth', 'django.contrib.contenttypes',
    'django.contrib.sessions', 'django.contrib.messages', 'django.contrib.staticfiles',
    'rest_framework', 'catalog',
]
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]
ROOT_URLCONF = 'dollsite.urls'
WSGI_APPLICATION = 'dollsite.wsgi.application'
TEMPLATES = [{
    'BACKEND': 'django.template.backends.django.DjangoTemplates',
    'APP_DIRS': True,
    'OPTIONS': {'context_processors': [
        'django.template.context_processors.request',
        'django.contrib.auth.context_processors.auth',
        'django.contrib.messages.context_processors.messages',
    ]},
}]

DB_PATH = Path(setting('DOLL_DB_PATH', BASE_DIR.parent / '.local/db/db.sqlite3')).resolve()
# Read only during migration 0002; the application no longer serves or writes media files.
LEGACY_MEDIA_ROOT = Path(os.getenv('DOLL_MEDIA_ROOT') or BASE_DIR.parent / '.local/media').resolve()
STATIC_ROOT = Path(setting('DOLL_STATIC_ROOT', BASE_DIR.parent / '.local/static')).resolve()
for path in (DB_PATH, STATIC_ROOT):
    if any(path.is_relative_to(BASE_DIR.parent / directory) for directory in ('dist', 'frontend')):
        raise ImproperlyConfigured('Django storage must be separate from frontend directories')
    if not DEBUG and path.is_relative_to(BASE_DIR.parent):
        raise ImproperlyConfigured('Production state and collected static files must be outside the source checkout')
if STATIC_ROOT.is_relative_to(DB_PATH) or DB_PATH.is_relative_to(STATIC_ROOT):
    raise ImproperlyConfigured('Database and collected static paths must be separate')
if DEBUG:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': DB_PATH, 'OPTIONS': {'timeout': 10}}}
STATIC_URL = '/static/'
LANGUAGE_CODE = 'zh-hans'
TIME_ZONE = 'UTC'
USE_TZ = True
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
DATA_UPLOAD_MAX_MEMORY_SIZE = 256 * 1024  # non-file form data
FILE_UPLOAD_MAX_MEMORY_SIZE = 512 * 1024
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_HTTPONLY = True
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https') if not DEBUG else None
SECURE_SSL_REDIRECT = not DEBUG
SECURE_HSTS_SECONDS = 31536000 if not DEBUG else 0
X_FRAME_OPTIONS = 'DENY'
AUTH_PASSWORD_VALIDATORS = [{'NAME': 'django.contrib.auth.password_validation.' + name} for name in (
    'UserAttributeSimilarityValidator', 'MinimumLengthValidator', 'CommonPasswordValidator', 'NumericPasswordValidator',
)]
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['rest_framework.authentication.SessionAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_PARSER_CLASSES': ['rest_framework.parsers.JSONParser'],
}
