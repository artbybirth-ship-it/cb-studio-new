""".cb project files that carry everything their project shows, like an Animate .fla.

A .cb is a ZIP:
  project.json  the project (scenes, layers, keyframes) + the library records of its characters
  media/...     every file the project uses, at its /media address: each character's whole package
                folder (all poses, timelines, thumbnails) and each image, sound and font.
Opening one puts the missing characters into this server's library and the missing files where
the project looks for them. Older .cb files (plain JSON, no files) still open.
frontend/lib/server/cbBundle.ts does the same for the desktop app: keep the two in step.
"""
from __future__ import annotations

import io
import json
import re
import shutil
import uuid
import zipfile
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote

from django.conf import settings
from django.http import HttpResponse
from rest_framework import status
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from .models import Asset

BUNDLE_PROJECT = "project.json"
BUNDLE_MEDIA = "media/"
PACKAGE_DIR = "character_libraries"
SKIP_DIRS = {"project_thumbnails", ".rig-backups", "tmp"}
MAX_BUNDLE_FILES = 20000
MAX_BUNDLE_BYTES = 2 * 1024 * 1024 * 1024
STORED_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp3", ".m4a", ".aac", ".ogg", ".flac", ".mp4", ".mov", ".webm", ".zip", ".fla", ".woff", ".woff2", ".apng"}
MEDIA_REF = re.compile(r"/media/([^\"'\s?#)<>]+)")
PACKAGE_FOLDER = re.compile(r"^[A-Za-z0-9_-]{6,80}$")


class BundleError(ValueError):
    pass


def _is_noise(name: str) -> bool:
    return name in (".DS_Store", "__MACOSX", "Thumbs.db") or name.startswith("._")


def _safe_parts(raw: str) -> list[str] | None:
    normalized = raw.replace("\\", "/").lstrip("/")
    if not normalized or "\0" in normalized:
        return None
    parts = [part for part in normalized.split("/") if part]
    if not parts or any(part in ("..", ".") for part in parts):
        return None
    return parts


def _media_root() -> Path:
    return Path(settings.MEDIA_ROOT).resolve()


def collect_media_refs(project: Any) -> tuple[dict[str, str], dict[str, str]]:
    """Every /media address in the project: package folders and single files, each with the name of
    the layer that uses it first (for "missing" messages)."""
    packages: dict[str, str] = {}
    files: dict[str, str] = {}

    def visit(value: Any, owner: str) -> None:
        if isinstance(value, str):
            if "/media/" not in value:
                return
            for match in MEDIA_REF.finditer(value):
                parts = _safe_parts("/".join(unquote(part) for part in match.group(1).split("/")))
                if not parts or parts[0] in SKIP_DIRS:
                    continue
                if parts[0] == PACKAGE_DIR:
                    if len(parts) >= 2 and PACKAGE_FOLDER.match(parts[1]) and parts[1] not in packages:
                        packages[parts[1]] = owner
                elif "/".join(parts) not in files:
                    files["/".join(parts)] = owner
        elif isinstance(value, list):
            for item in value:
                visit(item, owner)
        elif isinstance(value, dict):
            name = value["name"] if isinstance(value.get("name"), str) and isinstance(value.get("type"), str) else owner
            for item in value.values():
                visit(item, name)

    visit(project, "A layer")
    return packages, files


def _package_asset(folder: str) -> Asset | None:
    for asset in Asset.objects.filter(kind="character", project__isnull=True).order_by("created_at"):
        metadata = asset.metadata or {}
        if metadata.get("characterLibraryPackage") and str(metadata.get("packageId") or "") == folder:
            return asset
    return None


def _package_record(asset: Asset, folder: str) -> dict[str, Any]:
    metadata = asset.metadata or {}
    record: dict[str, Any] = {"folder": folder, "name": asset.name, "characters": metadata.get("characters") or []}
    for key in ("scope", "fingerprint", "bridgeVersion", "poseLengthVersion", "flaTimelineVersion"):
        if metadata.get(key):
            record[key] = metadata[key]
    if metadata.get("colorReplacements"):
        record["colorReplacements"] = metadata["colorReplacements"]
    if metadata.get("duplicateOf"):
        record["userNamed"] = True
    return record


def _missing(name: str, what: str, path: str) -> dict[str, str]:
    return {"name": name, "what": what, "path": path}


def pack_project_bundle(project_file: dict[str, Any]) -> tuple[bytes, list[dict[str, str]]]:
    media = _media_root()
    packages_used, files_used = collect_media_refs({key: value for key, value in project_file.items() if key not in ("packages", "files")})
    buffer = io.BytesIO()
    records: list[dict[str, Any]] = []
    missing: list[dict[str, str]] = []
    names: list[str] = []
    total = 0
    with zipfile.ZipFile(buffer, "w") as archive:
        def add(relative: str) -> None:
            nonlocal total
            source = media / relative
            total += source.stat().st_size
            if total > MAX_BUNDLE_BYTES:
                raise BundleError("This project uses more than 2 GB of characters and media: too large for one .cb file.")
            method = zipfile.ZIP_STORED if source.suffix.lower() in STORED_EXTENSIONS else zipfile.ZIP_DEFLATED
            archive.write(source, BUNDLE_MEDIA + relative, compress_type=method)
            names.append(relative)

        for folder, owner in packages_used.items():
            root = media / PACKAGE_DIR / folder
            if not root.is_dir():
                missing.append(_missing(owner, "character", f"{PACKAGE_DIR}/{folder}"))
                continue
            for path in sorted(root.rglob("*")):
                inside = path.relative_to(root)
                if path.is_file() and not path.is_symlink() and not any(_is_noise(part) for part in inside.parts):
                    add(f"{PACKAGE_DIR}/{folder}/{inside.as_posix()}")
            asset = _package_asset(folder)
            if asset:
                records.append(_package_record(asset, folder))
        for relative, owner in files_used.items():
            if (media / relative).is_file():
                add(relative)
            else:
                missing.append(_missing(owner, "file", relative))
        try:
            given_version = int(project_file.get("version") or 0)
        except (TypeError, ValueError):
            given_version = 0
        # Version 2: a ZIP with its files (version 1 files are plain JSON).
        project = {**project_file, "version": max(2, given_version), "packages": records, "files": names}
        archive.writestr(BUNDLE_PROJECT, json.dumps(project, indent=2), compress_type=zipfile.ZIP_DEFLATED)
    return buffer.getvalue(), missing


def _write_new(target: Path, data: bytes) -> None:
    if target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def unpack_project_bundle(data: bytes) -> dict[str, Any]:
    media = _media_root()
    installed: list[str] = []
    if data[:4] == b"PK\x03\x04":
        try:
            archive = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile as exc:
            raise BundleError("This .cb file is damaged.") from exc
        with archive:
            infos = [info for info in archive.infolist() if not info.is_dir()]
            if len(infos) > MAX_BUNDLE_FILES:
                raise BundleError("This .cb file holds too many files.")
            if sum(info.file_size for info in infos) > MAX_BUNDLE_BYTES:
                raise BundleError("This .cb file is too large to open (over 2 GB unpacked).")
            try:
                project = json.loads(archive.read(BUNDLE_PROJECT).decode("utf-8"))
            except (KeyError, ValueError) as exc:
                raise BundleError("This is not a CB Studio project file.") from exc

            by_package: dict[str, list[tuple[zipfile.ZipInfo, list[str]]]] = {}
            singles: list[tuple[zipfile.ZipInfo, list[str]]] = []
            for info in infos:
                if info.filename == BUNDLE_PROJECT or not info.filename.startswith(BUNDLE_MEDIA):
                    continue
                parts = _safe_parts(info.filename[len(BUNDLE_MEDIA):])
                if not parts:
                    raise BundleError("This .cb file contains an unsafe path.")
                if parts[0] in SKIP_DIRS or any(_is_noise(part) for part in parts):
                    continue
                if parts[0] == PACKAGE_DIR:
                    if len(parts) >= 3 and PACKAGE_FOLDER.match(parts[1]):
                        by_package.setdefault(parts[1], []).append((info, parts[2:]))
                else:
                    singles.append((info, parts))

            records = {
                str(item.get("folder")): item for item in (project.get("packages") or [])
                if isinstance(item, dict) and PACKAGE_FOLDER.match(str(item.get("folder") or ""))
            }
            for folder, members in by_package.items():
                # The same package is already in this server's library: it stays as it is.
                if _package_asset(folder):
                    continue
                root = media / PACKAGE_DIR / folder
                if root.is_dir():
                    for info, inside in members:
                        _write_new(root.joinpath(*inside), archive.read(info))
                else:
                    # Unpack beside it first, then move in: a failed open never leaves half a character.
                    temp = media / PACKAGE_DIR / f".unpacking-{folder}-{uuid.uuid4().hex}"
                    try:
                        for info, inside in members:
                            target = temp.joinpath(*inside)
                            target.parent.mkdir(parents=True, exist_ok=True)
                            target.write_bytes(archive.read(info))
                        temp.rename(root)
                    except Exception:
                        shutil.rmtree(temp, ignore_errors=True)
                        raise
                record = records.get(folder)
                if record:
                    characters = record.get("characters") if isinstance(record.get("characters"), list) else []
                    metadata: dict[str, Any] = {"characterLibraryPackage": True, "packageId": folder, "characters": characters, "originalName": "From a .cb project file"}
                    for key in ("fingerprint", "bridgeVersion", "poseLengthVersion", "flaTimelineVersion", "colorReplacements"):
                        if record.get(key):
                            metadata[key] = record[key]
                    if record.get("scope") == "custom":
                        metadata["scope"] = "custom"
                    if record.get("userNamed"):
                        metadata["duplicateOf"] = "cb-file"
                    name = str(record.get("name") or folder)[:200]
                    Asset.objects.create(project=None, kind="character", name=name, url=f"/media/{PACKAGE_DIR}/{folder}/", metadata=metadata)
                    installed.append(name)
            for info, parts in singles:
                target = media.joinpath(*parts)
                if not target.is_file():
                    _write_new(target, archive.read(info))
    else:
        try:
            project = json.loads(data.decode("utf-8"))
        except ValueError as exc:
            raise BundleError("This is not a CB Studio project file.") from exc
    if not isinstance(project, dict):
        raise BundleError("This is not a CB Studio project file.")

    file = {key: value for key, value in project.items() if key not in ("packages", "files")}
    packages_used, files_used = collect_media_refs(file)
    missing = [_missing(owner, "character", f"{PACKAGE_DIR}/{folder}") for folder, owner in packages_used.items() if not (media / PACKAGE_DIR / folder).is_dir()]
    missing += [_missing(owner, "file", relative) for relative, owner in files_used.items() if not (media / relative).is_file()]
    return {"file": file, "installed": installed, "missing": missing}


@api_view(["POST"])
@parser_classes([MultiPartParser, FormParser])
def pack(request):
    """Save: the project file comes in as a JSON file named "project"; the .cb ZIP goes back."""
    uploaded = request.FILES.get("project")
    if not uploaded:
        return Response({"detail": "project is required"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        project_file = json.loads(uploaded.read().decode("utf-8"))
        if not isinstance(project_file, dict):
            raise ValueError
    except ValueError:
        return Response({"detail": "The project could not be read."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        data, missing = pack_project_bundle(project_file)
    except (BundleError, OSError) as exc:
        return Response({"detail": str(exc) or "Could not pack the project"}, status=status.HTTP_400_BAD_REQUEST)
    response = HttpResponse(data, content_type="application/x-cb-studio")
    response["Content-Length"] = str(len(data))
    response["X-CB-Missing"] = quote(json.dumps(missing), safe="")
    response["Cache-Control"] = "no-store"
    return response


@api_view(["POST"])
@parser_classes([MultiPartParser, FormParser])
def unpack(request):
    """Open: a .cb comes in as "file"; its missing characters and files are put in place."""
    uploaded = request.FILES.get("file")
    if not uploaded:
        return Response({"detail": "file is required"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        return Response(unpack_project_bundle(uploaded.read()))
    except (BundleError, OSError, zipfile.BadZipFile) as exc:
        return Response({"detail": str(exc) or "Could not open the project file"}, status=status.HTTP_400_BAD_REQUEST)
