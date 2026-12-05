from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import SimpleRouter

from catalog import api

router = SimpleRouter()
router.register('catalog', api.CatalogViewSet, basename='catalog')
router.register('brands', api.BrandViewSet, basename='brand')
router.register('projects', api.ProjectViewSet, basename='project')
router.register('dolls', api.DollViewSet, basename='doll')
router.register('plans', api.PlanViewSet, basename='plan')
admin.site.site_header = '人偶档案 · 图鉴管理'
urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/v2/me/', api.me),
    path('api/v2/login/', api.sign_in),
    path('api/v2/logout/', api.sign_out),
    path('api/v2/', include(router.urls)),
]
