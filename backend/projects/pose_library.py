"""Character Pose editor and the library's saved pose pictures.

- set_pose_thumb: a pose's picture (drawn by the app, a frame picked with Auto thumbnail, or an image the user added), kept in the
  package's cb-thumbs folder under a random name.
- forget_drawn_thumbs: after Auto rig "Move up" changed the drawing, the pictures the app drew are drawn again (chosen images stay).
- set_master_thumb: the picture on the character's own card: one of its poses, or an image the user added (kept in cb-thumbs too).
- remove_pose: takes one pose out of a character for good; its player folder and picture go to the backups folder.

Mirrors frontend/lib/server/poseLibrary.ts (the desktop backend).
"""
from __future__ import annotations

import base64
import binascii
import json
import re
import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

from django.conf import settings
from django.db import transaction

from .models import Asset, Scene
from .character_rig import BACKUPS_DIR

THUMBS_DIR = "cb-thumbs"
MAX_BYTES = 8 * 1024 * 1024
KEEP_BACKUPS = 3
KINDS = {"auto", "frame", "custom"}
EXT = {"png": "png", "jpeg": "jpg", "webp": "webp"}
DATA_URL = re.compile(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)")


def _locked(asset_id: Any) -> tuple[Asset, dict[str, Any], list[dict[str, Any]]]:
    asset = Asset.objects.select_for_update().get(pk=asset_id)
    metadata = asset.metadata or {}
    return asset, metadata, [item for item in metadata.get("characters") or [] if isinstance(item, dict)]


def _package_hex(metadata: dict[str, Any]) -> str:
    return uuid.UUID(str(metadata.get("packageId") or "")).hex


def _root(package_hex: str) -> Path:
    return (Path(settings.MEDIA_ROOT) / "character_libraries" / package_hex).resolve()


def _inside(url: Any, package_hex: str) -> str | None:
    prefix = f"/media/character_libraries/{package_hex}/"
    path = unquote(urlsplit(str(url or "")).path)
    if not path.startswith(prefix) or ".." in path.split("/"):
        return None
    return path[len(prefix):]


def _thumb_file(thumb: Any, package_hex: str) -> Path | None:
    rel = _inside((thumb or {}).get("url") if isinstance(thumb, dict) else None, package_hex)
    if not rel or not rel.startswith(f"{THUMBS_DIR}/") or "/" in rel[len(THUMBS_DIR) + 1:]:
        return None
    return _root(package_hex) / rel


def _pose(catalog: list[dict[str, Any]], character_id: Any, action_id: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    character = next((item for item in catalog if item.get("id") == str(character_id or "")), None)
    if not character:
        raise ValueError("Character not found")
    action = next((item for item in character.get("actions") or [] if isinstance(item, dict) and item.get("id") == str(action_id or "")), None)
    if not action:
        raise ValueError("That pose is no longer in the library — reload and try again")
    return character, action


def _image(value: Any) -> tuple[bytes, str]:
    found = DATA_URL.fullmatch(str(value or ""))
    if not found:
        raise ValueError("The picture has to be a PNG, JPEG or WebP image")
    try:
        data = base64.b64decode(found.group(2), validate=False)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("The picture could not be read") from exc
    if not data or len(data) > MAX_BYTES:
        raise ValueError("The picture is too big (8 MB at most)")
    return data, EXT[found.group(1)]


def set_pose_thumb(asset_id: Any, data: dict[str, Any], custom_only: bool) -> dict[str, Any]:
    """data: characterId, actionId, poseThumb {image (data: address), kind, frame?, colors?} or None (no picture: drawn again);
    replaces: a redraw names the picture it redraws ("" = none) and is refused when the pose's picture changed meanwhile."""
    body = data.get("poseThumb")
    asset = Asset.objects.get(pk=asset_id)
    package_hex = _package_hex(asset.metadata or {})
    written: Path | None = None
    new: dict[str, Any] | None = None
    if body:
        if not isinstance(body, dict):
            raise ValueError("poseThumb must be an object")
        kind = str(body.get("kind") or "")
        if kind not in KINDS:
            raise ValueError("Unknown kind of picture")
        if custom_only and kind != "auto":
            raise ValueError("Only My characters can be changed in the library")
        content, ext = _image(body.get("image"))
        name = f"{uuid.uuid4().hex}.{ext}"
        folder = _root(package_hex) / THUMBS_DIR
        folder.mkdir(parents=True, exist_ok=True)
        written = folder / name
        written.write_bytes(content)
        new = {"url": f"/media/character_libraries/{package_hex}/{THUMBS_DIR}/{name}", "kind": kind}
        try:
            frame = float(body.get("frame"))
        except (TypeError, ValueError):
            frame = -1
        if kind == "frame" and frame >= 0:
            new["frame"] = int(round(frame))
        if kind != "custom" and isinstance(body.get("colors"), str):
            new["colors"] = body["colors"][:64]
    elif custom_only:
        raise ValueError("Only My characters can be changed in the library")
    old: Path | None = None
    try:
        with transaction.atomic():
            asset, metadata, catalog = _locked(asset_id)
            _, action = _pose(catalog, data.get("characterId"), data.get("actionId"))
            current = action.get("poseThumb") if isinstance(action.get("poseThumb"), dict) else None
            # A drawing made by the app never replaces a picture the user chose.
            if new and new["kind"] == "auto" and current and current.get("kind") != "auto":
                raise ValueError("The pose already has a chosen picture")
            # A redraw started before the user chose another picture (Add / Auto thumbnail) never replaces it.
            replaces = data.get("replaces")
            if isinstance(replaces, str) and ((current or {}).get("url") or "") != replaces:
                raise ValueError("The pose's picture changed meanwhile")
            old = _thumb_file(current, package_hex)
            if new:
                action["poseThumb"] = new
            else:
                action.pop("poseThumb", None)
            asset.metadata = {**metadata, "characters": catalog}
            asset.save(update_fields=["metadata"])
    except Exception:
        if written:
            written.unlink(missing_ok=True)
        raise
    if old:
        old.unlink(missing_ok=True)
    return {"actionId": str(data.get("actionId")), "poseThumb": new}


def set_master_thumb(asset_id: Any, data: dict[str, Any]) -> dict[str, Any]:
    """data: characterId, masterThumb {actionId} (that pose's picture), {image} (a data: address, the user's own picture) or None (automatic)."""
    body = data.get("masterThumb")
    if body is not None and not isinstance(body, dict):
        raise ValueError("masterThumb must be an object")
    package_hex = _package_hex(Asset.objects.get(pk=asset_id).metadata or {})
    character_id = str(data.get("characterId") or "")
    written: Path | None = None
    new: dict[str, Any] | None = None
    if body is not None and "image" in body:
        content, ext = _image(body.get("image"))
        name = f"{uuid.uuid4().hex}.{ext}"
        folder = _root(package_hex) / THUMBS_DIR
        folder.mkdir(parents=True, exist_ok=True)
        written = folder / name
        written.write_bytes(content)
        new = {"url": f"/media/character_libraries/{package_hex}/{THUMBS_DIR}/{name}"}
    elif body is not None:
        new = {"actionId": str(body.get("actionId") or "")}
    old: Path | None = None
    try:
        with transaction.atomic():
            asset, metadata, catalog = _locked(asset_id)
            if new and "actionId" in new:
                character, _ = _pose(catalog, character_id, new["actionId"])
            else:
                character = next((item for item in catalog if item.get("id") == character_id), None)
            if not character:
                raise ValueError("Character not found")
            old = _thumb_file(character.get("masterThumb"), package_hex)
            if new:
                character["masterThumb"] = new
            else:
                character.pop("masterThumb", None)
            asset.metadata = {**metadata, "characters": catalog}
            asset.save(update_fields=["metadata"])
    except Exception:
        if written:
            written.unlink(missing_ok=True)
        raise
    if old:
        old.unlink(missing_ok=True)
    return {"characterId": character_id, "masterThumb": new}


def forget_drawn_thumbs(asset_id: Any) -> None:
    files: list[Path] = []
    with transaction.atomic():
        asset, metadata, catalog = _locked(asset_id)
        package_hex = _package_hex(metadata)
        for character in catalog:
            for action in character.get("actions") or []:
                thumb = action.get("poseThumb") if isinstance(action, dict) else None
                if not isinstance(thumb, dict) or thumb.get("kind") == "custom":
                    continue
                found = _thumb_file(thumb, package_hex)
                if found:
                    files.append(found)
                action.pop("poseThumb", None)
        asset.metadata = {**metadata, "characters": catalog}
        asset.save(update_fields=["metadata"])
    for path in files:
        path.unlink(missing_ok=True)


def _scenes_using(asset_url: str) -> int:
    plain = str(asset_url or "").split("?")[0].split("#")[0]
    decoded = unquote(plain)
    count = 0
    for scene in Scene.objects.only("editor_data"):
        text = json.dumps(scene.editor_data, ensure_ascii=False)
        if f'"{plain}' in text or (decoded != plain and f'"{decoded}' in text):
            count += 1
    return count


def remove_pose(asset_id: Any, data: dict[str, Any]) -> dict[str, Any]:
    """data: characterId, removePose (the action id), dryRun (only how many scenes show the pose)."""
    action_id = str(data.get("removePose") or "")
    media_root = Path(settings.MEDIA_ROOT)
    backups = media_root / BACKUPS_DIR
    with transaction.atomic():
        asset, metadata, catalog = _locked(asset_id)
        package_hex = _package_hex(metadata)
        root = _root(package_hex)
        character, action = _pose(catalog, data.get("characterId"), action_id)
        scenes = _scenes_using(str(action.get("assetUrl") or ""))
        if data.get("dryRun"):
            return {"actionId": action_id, "scenes": scenes, "removed": False}
        actions = [item for item in character.get("actions") or [] if isinstance(item, dict)]
        if len(actions) <= 1:
            raise ValueError("This is the character's only pose. Delete the whole character instead.")

        moving: list[str] = []
        player = _inside(action.get("assetUrl"), package_hex)
        if player and player.startswith("cb-isolated-symbols/") and player.endswith("/player.html") and len(player.split("/")) >= 4:
            folder = player.rsplit("/", 1)[0]
            shared = any(
                item is not action and (_inside(item.get("assetUrl"), package_hex) or "").startswith(f"{folder}/")
                for other in catalog for item in other.get("actions") or [] if isinstance(item, dict)
            )
            if not shared:
                moving.append(folder)
        thumb = _thumb_file(action.get("poseThumb"), package_hex)
        if thumb:
            moving.append(str(thumb.relative_to(root)).replace("\\", "/"))

        backup = backups / f"{package_hex}-pose-{datetime.now():%Y%m%d-%H%M%S-%f}"
        (backup / "files").mkdir(parents=True)
        rig_pose = ((character.get("rig") or {}).get("poses") or {}).get(action_id)
        (backup / "before.json").write_text(json.dumps({"asset": str(asset.pk), "characterId": character.get("id"), "action": action, "rigPose": rig_pose, "index": actions.index(action)}, ensure_ascii=False), encoding="utf-8")

        character["actions"] = [item for item in actions if item is not action]
        if isinstance(rig_pose, dict):
            character["rig"]["poses"].pop(action_id, None)
        master = character.get("masterThumb")
        if isinstance(master, dict) and master.get("actionId") == action_id:
            character.pop("masterThumb")  # chosen automatically again
        asset.metadata = {**metadata, "characters": catalog}
        asset.save(update_fields=["metadata"])
        # The files last: anything that failed above has changed nothing.
        for rel in moving:
            source = (root / rel).resolve()
            if root not in source.parents or not source.exists():
                continue
            target = backup / "files" / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            source.rename(target)
    kept = sorted(backups.glob(f"{package_hex}-pose-*"))
    for old in kept[:-KEEP_BACKUPS]:
        shutil.rmtree(old, ignore_errors=True)
    return {"actionId": action_id, "scenes": scenes, "removed": True}
