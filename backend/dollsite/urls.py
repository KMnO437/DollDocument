from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import SimpleRouter

from catalog import api

router = SimpleRouter()
router.register('catalog', api.CatalogViewSet, basename='catalog')
router.register('plans', api.PlanViewSet, basename='plan')
admin.site.site_header = '人偶档案 · 图鉴管理'
urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v1/me/', api.me),
    path('api/v1/login/', api.sign_in),
    path('api/v1/logout/', api.sign_out),
    path('api/v1/', include(router.urls)),
] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
