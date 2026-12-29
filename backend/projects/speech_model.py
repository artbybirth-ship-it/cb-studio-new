"""Auto Lip Sync's speech model (wav2vec2-lv-60-espeak-cv-ft, int8, Apache-2.0; 318 MB): fetched once, from the CB server if it has it,
else from where it is published, checked, and kept in MEDIA_ROOT/lipsync/. After that no network is used. Mirrors
frontend/lib/server/speechModel.ts (the Next.js route /api/lipsync/model)."""
import hashlib
import os
import threading
import urllib.request
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, JsonResponse
from django.views.decorators.http import require_GET

MODEL_SIZE = 317712852
MODEL_SHA256 = "3d1479b5c70836645a4310902479f7f7e8bbc8c16c58745d918804f4f6f9d120"
SOURCES = (
    os.environ.get("CB_LIPSYNC_MODEL_URL") or "http://122.180.242.125:3000/api/lipsync/model?have=1",
    "https://huggingface.co/onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX/resolve/c69750f5043e5e1f8a71ab95dd3b98338c280c92/onnx/model_quantized.onnx",
)
_lock = threading.Lock()
_job = {"running": False, "done": 0, "error": None}


def _file() -> Path:
    return Path(settings.MEDIA_ROOT) / "lipsync" / "speech-model.onnx"


def _have() -> bool:
    try:
        return _file().stat().st_size == MODEL_SIZE
    except OSError:
        return False


def _fetch_from(url) -> bool:
    part = _file().with_name(f"speech-model.onnx.{os.getpid()}.part")
    try:
        with urllib.request.urlopen(url, timeout=30) as res:
            if res.status != 200 or int(res.headers.get("Content-Length") or 0) != MODEL_SIZE:
                return False
            part.parent.mkdir(parents=True, exist_ok=True)
            digest = hashlib.sha256()
            _job["done"] = 0
            with part.open("wb") as out:
                while chunk := res.read(1 << 20):
                    digest.update(chunk)
                    out.write(chunk)
                    _job["done"] += len(chunk)
        if digest.hexdigest() != MODEL_SHA256:
            return False
        os.replace(part, _file())
        return True
    except (OSError, ValueError):
        return False
    finally:
        part.unlink(missing_ok=True)


def _run():
    ok = any(_fetch_from(url) for url in SOURCES)
    with _lock:
        _job["running"] = False
        if not ok:
            _job["error"] = "The speech model could not be downloaded. Check the internet connection and try again; it is needed this one time."


@require_GET
def model(request):
    """The file when it is here; 202 { done, total } while it is fetched (ask again); 502 { error }. ?have=1: 404 instead of fetching it."""
    if _have():
        return FileResponse(_file().open("rb"), content_type="application/octet-stream", headers={"Cache-Control": "no-store"})
    if request.GET.get("have"):
        return JsonResponse({"error": "Not here"}, status=404)
    with _lock:
        if _job["error"]:
            error, _job["error"] = _job["error"], None
            return JsonResponse({"error": error}, status=502)
        if not _job["running"]:
            _job.update(running=True, done=0)
            threading.Thread(target=_run, daemon=True).start()
        return JsonResponse({"done": _job["done"], "total": MODEL_SIZE}, status=202)
