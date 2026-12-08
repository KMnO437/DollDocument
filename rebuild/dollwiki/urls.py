from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import SimpleRouter
from wiki import api, review_views

router = SimpleRouter()
for prefix, view in [('brands', api.BrandView), ('projects', api.ProjectView), ('dolls', api.DollView),
                     ('parts', api.PartView), ('plans', api.PlanView), ('warehouse', api.WarehouseView),
                     ('favorites', api.FavoriteView)]:
    view.lookup_value_regex = '[0-9]{1,19}'
    router.register(prefix, view, basename=prefix)

urlpatterns = [
    path('admin/', admin.site.urls),
    path('review/', review_views.index, name='review-index'),
    path('review/tags/', review_views.tags_library, name='review-tags'),
    path('review/<int:pk>/', review_views.detail, name='review-detail'),
    path('review/source-image/<int:pk>/', review_views.source_image, name='review-source-image'),
    path('auth/', include('rest_framework.urls')),
    path('api/v1/', include(router.urls)),
    path('api/v1/plans/<int:plan_id>/items/', api.PlanPartView.as_view({'get': 'list', 'post': 'create'})),
    path('api/v1/plans/<int:plan_id>/items/<int:pk>/', api.PlanPartView.as_view(
        {'get': 'retrieve', 'put': 'update', 'patch': 'partial_update', 'delete': 'destroy'})),
    path('api/v1/me/', api.my_profile),
    path('api/v1/users/<int:user_id>/', api.public_profile),
    path('api/v1/users/<int:user_id>/warehouse/', api.PublicWarehouseView.as_view({'get': 'list'})),
    path('api/v1/entity-tags/<int:tag_id>/vote/', api.vote),
    path('api/v1/dictionaries/', api.dictionaries),
    path('api/v1/staff/images/', api.catalog_image_upload),
    path('api/v1/images/<slug:kind>/<int:pk>/', api.reference_image, name='reference-image'),
]
