from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import SimpleRouter
from wiki import accounts, api, catalog, maintenance, outfits, tags

router = SimpleRouter()
for prefix, view in [('brands', api.BrandView), ('projects', api.ProjectView), ('dolls', api.DollView),
                     ('parts', api.PartView), ('plans', api.PlanView), ('warehouse', api.WarehouseView),
                     ('favorites', api.FavoriteView), ('outfits', outfits.OutfitView)]:
    view.lookup_value_regex = '[0-9]{1,19}'
    router.register(prefix, view, basename=prefix)

urlpatterns = [
    path('api/v1/account/register/', accounts.account, {'action': 'register'}),
    path('api/v1/account/login/', accounts.account, {'action': 'login'}),
    path('api/v1/account/password/', accounts.change_password),
    path('api/v1/account/logout/', accounts.logout),
    path('api/v1/edits/source/<slug:kind>/<int:pk>/', maintenance.source),
    path('api/v1/edits/images/', maintenance.upload),
    path('api/v1/edits/images/<int:pk>/', maintenance.preview),
    path('api/v1/edits/', maintenance.edits),
    path('api/v1/edits/batch/', maintenance.review_batch),
    path('api/v1/edits/submit-batch/', maintenance.submit_batch),
    path('api/v1/edits/<int:pk>/', maintenance.review),
    path('admin/', admin.site.urls),
    path('auth/', include('rest_framework.urls')),
    path('api/v1/catalog/', catalog.catalog),
    path('api/v1/', include(router.urls)),
    path('api/v1/plans/<int:plan_id>/items/', api.PlanPartView.as_view({'get': 'list', 'post': 'create'})),
    path('api/v1/plans/<int:plan_id>/items/<int:pk>/', api.PlanPartView.as_view(
        {'get': 'retrieve', 'put': 'update', 'patch': 'partial_update', 'delete': 'destroy'})),
    path('api/v1/me/', api.my_profile),
    path('api/v1/users/<int:user_id>/edits/', api.public_edits),
    path('api/v1/users/<int:user_id>/', api.public_profile),
    path('api/v1/users/<int:user_id>/warehouse/', api.PublicWarehouseView.as_view({'get': 'list'})),
    path('api/v1/tags/<slug:kind>/<int:pk>/', tags.manage),
    path('api/v1/entity-tags/<int:tag_id>/vote/', api.vote),
    path('api/v1/dictionaries/', api.dictionaries),
    path('api/v1/staff/images/', api.catalog_image_upload),
    path('api/v1/images/<slug:kind>/<int:pk>/', api.reference_image, name='reference-image'),
]
