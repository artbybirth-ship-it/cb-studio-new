from django.urls import path
from rest_framework.routers import DefaultRouter

from . import project_files, speech_model
from .desktop_releases import publish as publish_desktop_release

from .views import AssetViewSet, ProjectViewSet, RenderJobViewSet, SceneViewSet

# Next.js normalizes browser URLs without a trailing slash by default.
# Expose DRF routes without trailing slashes too, so POST/PATCH requests never
# depend on Django APPEND_SLASH redirects (which cannot preserve POST bodies).
router = DefaultRouter(trailing_slash=False)
router.register("projects", ProjectViewSet)
router.register("scenes", SceneViewSet)
router.register("assets", AssetViewSet)
router.register("renders", RenderJobViewSet)

urlpatterns = [
    # Desktop app releases (projects/desktop_releases.py): the desktop app updates itself from the files published here.
    path("desktop/publish", publish_desktop_release),
    # .cb project files with their characters and media packed in (projects/project_files.py).
    path("project-files/pack", project_files.pack),
    path("project-files/unpack", project_files.unpack),
    # Auto Lip Sync's speech model (projects/speech_model.py).
    path("lipsync/model", speech_model.model),
    *router.urls,
]
