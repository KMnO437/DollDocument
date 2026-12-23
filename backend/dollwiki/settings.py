import os
from pathlib import Path
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
DEBUG = os.getenv('WIKI_DEBUG') == '1'
SECRET_KEY = os.getenv('WIKI_SECRET_KEY') or ('django-insecure-local-wiki-only-do-not-deploy' if DEBUG else None)
ALLOWED_HOSTS = [host.strip() for host in os.getenv('WIKI_ALLOWED_HOSTS', 'localhost,127.0.0.1' if DEBUG else '').split(',') if host.strip()]
if not SECRET_KEY or not ALLOWED_HOSTS:
    raise ImproperlyConfigured('Set WIKI_SECRET_KEY and WIKI_ALLOWED_HOSTS, or WIKI_DEBUG=1 for development.')
if not DEBUG and not os.getenv('WIKI_STATE_DIR'):
    raise ImproperlyConfigured('Set WIKI_STATE_DIR in production.')
STATE_DIR = Path(os.getenv('WIKI_STATE_DIR', Path.home() / 'DollDocument-Data' / 'dev')).resolve()
DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': STATE_DIR / 'wiki.sqlite3',
                         'OPTIONS': {'timeout': 20, 'transaction_mode': 'IMMEDIATE'}}}
if DEBUG:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
USE_X_ACCEL = os.getenv('WIKI_X_ACCEL') == '1'
INSTALLED_APPS = ['django.contrib.admin', 'django.contrib.auth', 'django.contrib.contenttypes',
                  'django.contrib.sessions', 'django.contrib.messages', 'django.contrib.staticfiles',
                  'rest_framework', 'wiki']
MIDDLEWARE = ['django.middleware.security.SecurityMiddleware', 'wiki.middleware.PrivateApiCache', 'django.contrib.sessions.middleware.SessionMiddleware',
              'django.middleware.common.CommonMiddleware', 'django.middleware.csrf.CsrfViewMiddleware',
              'django.contrib.auth.middleware.AuthenticationMiddleware', 'django.contrib.messages.middleware.MessageMiddleware',
              'django.middleware.clickjacking.XFrameOptionsMiddleware']
ROOT_URLCONF = 'dollwiki.urls'
WSGI_APPLICATION = 'dollwiki.wsgi.application'
TEMPLATES = [{'BACKEND': 'django.template.backends.django.DjangoTemplates', 'APP_DIRS': True,
              'OPTIONS': {'context_processors': ['django.template.context_processors.request',
                  'django.contrib.auth.context_processors.auth', 'django.contrib.messages.context_processors.messages']}}]
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
USE_TZ = True
TIME_ZONE = 'UTC'
LANGUAGE_CODE = 'zh-hans'
STATIC_URL = '/static/'
STATIC_ROOT = STATE_DIR / 'static'
SECURE_SSL_REDIRECT = SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = not DEBUG
SECURE_HSTS_SECONDS = 31536000 if not DEBUG else 0
if os.getenv('WIKI_TRUST_PROXY_HTTPS') == '1':
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
CSRF_TRUSTED_ORIGINS = os.getenv('WIKI_CSRF_TRUSTED_ORIGINS', '').split()
X_FRAME_OPTIONS = 'DENY'
DATA_UPLOAD_MAX_MEMORY_SIZE = 512 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 512 * 1024
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['wiki.tickets.TicketAuthentication', 'rest_framework.authentication.SessionAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination', 'PAGE_SIZE': 50,
}
