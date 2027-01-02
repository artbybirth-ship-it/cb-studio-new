"""What CB Studio remembers for everyone, apart from any project or character: the words added to the spelling dictionary, and the names
given to parts with each part's shape (Auto rig's name suggestions and Auto Name). Kept in MEDIA_ROOT/memory/memory.json. Mirrors
frontend/lib/server/memory.ts (the Next.js route /api/assets/memory)."""
import json
import math
import os
import re
import threading
import time
from pathlib import Path

from django.conf import settings

MAX_WORDS = 5000
MAX_NAMES = 4000
MAX_MOUTHS = 500
MAX_SETS = 3000
MAX_SETUPS = 1000
MAX_POSES = 400
MAX_SPOTS = 30
LIPSYNC_FILE = "cb-lipsync.json"  # a character's matched mouths, kept in its own folder so they go where it goes
WORD = re.compile(r"^[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ'’-]{0,39}$")
SHAPE = re.compile(r"^[A-Za-z0-9+/=]{1,400}$")
_lock = threading.Lock()


def _file() -> Path:
    return Path(settings.MEDIA_ROOT) / "memory" / "memory.json"


def _num(value, lo, hi):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return min(hi, max(lo, float(value)))


def _str(value, limit):
    return value.strip()[:limit] if isinstance(value, str) else ""


def clean_record(value):
    """A name record as it may be kept, or None."""
    if not isinstance(value, dict):
        return None
    key, name, shape, character = _str(value.get("key"), 300), _str(value.get("name"), 80), _str(value.get("shape"), 400), _str(value.get("character"), 120)
    ratio, size = _num(value.get("ratio"), 0.01, 100), _num(value.get("size"), 0, 1)
    when = _num(value.get("time"), 0, 1e14)
    at = [_num(v, -2, 2) for v in value.get("at")] if isinstance(value.get("at"), list) else []
    kind = value.get("kind") if value.get("kind") in ("body", "head", "inner") else None
    if not key or not name or not SHAPE.match(shape) or ratio is None or size is None or len(at) != 2 or None in at or not kind:
        return None
    return {"key": key, "name": name, "shape": shape, "ratio": ratio, "at": at, "size": size, "kind": kind, "character": character,
            "time": when if when is not None else time.time() * 1000}


def _clean_charts(value):
    """{ name: { sound: frame } } as it may be kept, or None."""
    if not isinstance(value, dict):
        return None
    kept = {}
    for item, chart in list(value.items())[:60]:
        if not isinstance(chart, dict):
            return None
        kept[str(item)[:300]] = {str(sound)[:10]: frame for sound, frame in list(chart.items())[:60]
                                 if isinstance(frame, int) and not isinstance(frame, bool) and 0 <= frame < 10000}
    return kept


def clean_mouth(value):
    """{ key: the character's file, charts: { symbol: { sound: frame } }, sets: the same by the drawings, own: [the user's sounds] } as it
    may be kept, or None."""
    if not isinstance(value, dict):
        return None
    key, charts = _str(value.get("key"), 600), _clean_charts(value.get("charts"))
    sets = {} if value.get("sets") is None else _clean_charts(value.get("sets"))
    if not key or charts is None or sets is None:
        return None
    own = []
    for sound in (value.get("own") if isinstance(value.get("own"), list) else [])[:40]:
        if isinstance(sound, dict):
            sound_id, name = _str(sound.get("id"), 10), _str(sound.get("name"), 12)
            if sound_id and name:
                own.append({"id": sound_id, "name": name, "letters": _str(sound.get("letters"), 60)})
    return {"key": key, "charts": charts, "own": own, "sets": sets}


def _keep_with_character(mouth):
    """Puts the matched mouths into the character's own folder too."""
    match = re.match(r"^/media/character_libraries/([a-f0-9]{32})/(.+)$", mouth["key"])
    root = Path(settings.MEDIA_ROOT) / "character_libraries" / match.group(1) if match else None
    if not root or not root.is_dir():
        return
    target = root / LIPSYNC_FILE
    try:
        had = json.loads(target.read_text("utf-8"))
    except (OSError, ValueError):
        had = {}
    had = had if isinstance(had, dict) else {}
    own = {**(had.get("own") or {}), match.group(2): mouth["own"]}
    if not mouth["own"]:
        del own[match.group(2)]
    temp = root / f".{LIPSYNC_FILE}.{os.getpid()}.{time.time_ns()}"
    temp.write_text(json.dumps({"version": 1, "sets": {**(had.get("sets") or {}), **mouth["sets"]}, "own": own}, ensure_ascii=False), "utf-8")
    os.replace(temp, target)


def _clean_guide(value):
    if not isinstance(value, dict):
        return None
    guide = {"x": _num(value.get("x"), -0.5, 1.5), "y": _num(value.get("y"), -0.5, 1.5), "h": _num(value.get("h"), 0.02, 3)}
    return None if None in guide.values() else guide


def clean_background(value):
    """A background's scene setup as it may be kept, or None (frontend/lib/smart/setup.ts cleanBackground)."""
    if not isinstance(value, dict) or not isinstance(value.get("spots"), list):
        return None
    back, front = _clean_guide(value.get("back")), _clean_guide(value.get("front"))
    if not back or not front:
        return None
    spots = []
    for spot in value["spots"][:MAX_SPOTS]:
        if not isinstance(spot, dict):
            return None
        spot_id, x, y = _str(spot.get("id"), 40), _num(spot.get("x"), 0, 1), _num(spot.get("y"), 0, 1)
        if not spot_id or x is None or y is None:
            return None
        spots.append({"id": spot_id, "name": _str(spot.get("name"), 40) or "Spot", "x": x, "y": y})
    return {"name": _str(value.get("name"), 80) or "Background", "back": back, "front": front, "spots": spots}


def clean_character(value):
    """A character's setup as it may be kept, or None (frontend/lib/smart/setup.ts cleanCharacter)."""
    if not isinstance(value, dict) or not isinstance(value.get("poses"), dict):
        return None
    height = _num(value.get("height"), 10, 300)
    if height is None:
        return None
    poses = {}
    for pose_id, pose in list(value["poses"].items())[:MAX_POSES]:
        if not isinstance(pose, dict):
            return None
        faces, kind, size = pose.get("faces"), pose.get("kind"), _num(pose.get("size"), 10, 200)
        if faces not in ("left", "front", "right") or kind not in ("standing", "sitting", "walking", "face") or size is None:
            return None
        poses[str(pose_id)[:200]] = {"faces": faces, "kind": kind, "size": size}
    return {"name": _str(value.get("name"), 80), "height": height, "flip": value.get("flip") is not False, "poses": poses}


def _read_smart(value):
    """Saved setups as they are read: whatever does not hold up is left out."""
    value = value if isinstance(value, dict) else {}
    kept = {}
    for part, clean in (("backgrounds", clean_background), ("characters", clean_character)):
        saved = value.get(part) if isinstance(value.get(part), dict) else {}
        kept[part] = {key: setup for key, setup in ((key, clean(raw)) for key, raw in saved.items()) if setup}
    return kept


def _clean_smart(value):
    """{ background: { key, setup } } and / or { character: { key, setup } } as (part, key, setup) rows, or None."""
    if not isinstance(value, dict):
        return None
    made = []
    for name, part, clean, limit in (("background", "backgrounds", clean_background, 600), ("character", "characters", clean_character, 200)):
        if value.get(name) is None:
            continue
        one = value[name] if isinstance(value[name], dict) else {}
        key, setup = _str(one.get("key"), limit), clean(one.get("setup"))
        if not key or not setup:
            return None
        made.append((part, key, setup))
    return made or None


def _read():
    try:
        parsed = json.loads(_file().read_text("utf-8"))
    except FileNotFoundError:
        return {"words": [], "names": [], "mouths": {}, "mouthSounds": {}, "mouthSets": {}, "smart": _read_smart(None)}
    words = [w for w in parsed.get("words", []) if isinstance(w, str) and WORD.match(w)] if isinstance(parsed.get("words"), list) else []
    names = [r for r in (clean_record(one) for one in parsed.get("names", [])) if r] if isinstance(parsed.get("names"), list) else []
    mouths = parsed.get("mouths") if isinstance(parsed.get("mouths"), dict) else {}
    sounds = parsed.get("mouthSounds") if isinstance(parsed.get("mouthSounds"), dict) else {}
    sets = parsed.get("mouthSets") if isinstance(parsed.get("mouthSets"), dict) else {}
    return {"words": words, "names": names, "mouths": mouths, "mouthSounds": sounds, "mouthSets": sets,
            "smart": _read_smart(parsed.get("smart"))}


def read_memory():
    with _lock:
        return _read()


def add_to_memory(data):
    """Adds a word and / or name records (a record replaces the one with its key; the oldest go past the limits). Returns (memory, error)."""
    word = None if data.get("word") is None else _str(data.get("word"), 40)
    if word is not None and not WORD.match(word):
        return None, "Not a word"
    raw = data.get("names")
    records = [] if raw is None else [clean_record(one) for one in raw[:500]] if isinstance(raw, list) else [None]
    if any(r is None for r in records):
        return None, "Bad name record"
    mouth = None
    if data.get("mouth") is not None:
        mouth = clean_mouth(data.get("mouth"))
        if mouth is None:
            return None, "Bad mouth chart"
    smart = None
    if data.get("smart") is not None:
        smart = _clean_smart(data.get("smart"))
        if smart is None:
            return None, "Bad scene setup"
    if word is None and not records and not mouth and not smart:
        return None, "Nothing to remember"
    with _lock:
        memory = _read()
        if word and not any(w.lower() == word.lower() for w in memory["words"]):
            memory["words"] = (memory["words"] + [word])[-MAX_WORDS:]
        if records:
            fresh = {r["key"]: r for r in records}
            memory["names"] = ([r for r in memory["names"] if r["key"] not in fresh] + list(fresh.values()))[-MAX_NAMES:]
        if mouth:
            rest = [(key, value) for key, value in memory["mouths"].items() if key != mouth["key"]]
            memory["mouths"] = dict((rest + [(mouth["key"], mouth["charts"])])[-MAX_MOUTHS:])
            sounds = [(key, value) for key, value in memory["mouthSounds"].items() if key != mouth["key"]]
            memory["mouthSounds"] = dict((sounds + ([(mouth["key"], mouth["own"])] if mouth["own"] else []))[-MAX_MOUTHS:])
            sets = [(key, value) for key, value in memory["mouthSets"].items() if key not in mouth["sets"]]
            memory["mouthSets"] = dict((sets + list(mouth["sets"].items()))[-MAX_SETS:])
        for part, key, setup in smart or []:
            rest = [(other, value) for other, value in memory["smart"][part].items() if other != key]
            memory["smart"][part] = dict((rest + [(key, setup)])[-MAX_SETUPS:])
        target = _file()
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(f"{target.name}.{os.getpid()}.{time.time_ns()}.tmp")
        temp.write_text(json.dumps(memory), "utf-8")
        os.replace(temp, target)
        if mouth:
            try:
                _keep_with_character(mouth)
            except OSError:
                pass  # remembered all the same when the character's folder cannot be written
        return memory, None
