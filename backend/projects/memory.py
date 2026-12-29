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


def clean_mouth(value):
    """{ key: the character's file, charts: { symbol: { sound: frame } }, own: [the user's sounds] } as it may be kept, or None."""
    if not isinstance(value, dict):
        return None
    key, charts = _str(value.get("key"), 600), value.get("charts")
    if not key or not isinstance(charts, dict):
        return None
    kept = {}
    for item, chart in list(charts.items())[:60]:
        if not isinstance(chart, dict):
            return None
        kept[str(item)[:300]] = {str(sound)[:10]: frame for sound, frame in list(chart.items())[:60]
                                 if isinstance(frame, int) and not isinstance(frame, bool) and 0 <= frame < 10000}
    own = []
    for sound in (value.get("own") if isinstance(value.get("own"), list) else [])[:40]:
        if isinstance(sound, dict):
            sound_id, name = _str(sound.get("id"), 10), _str(sound.get("name"), 12)
            if sound_id and name:
                own.append({"id": sound_id, "name": name, "letters": _str(sound.get("letters"), 60)})
    return {"key": key, "charts": kept, "own": own}


def _read():
    try:
        parsed = json.loads(_file().read_text("utf-8"))
    except FileNotFoundError:
        return {"words": [], "names": [], "mouths": {}, "mouthSounds": {}}
    words = [w for w in parsed.get("words", []) if isinstance(w, str) and WORD.match(w)] if isinstance(parsed.get("words"), list) else []
    names = [r for r in (clean_record(one) for one in parsed.get("names", [])) if r] if isinstance(parsed.get("names"), list) else []
    mouths = parsed.get("mouths") if isinstance(parsed.get("mouths"), dict) else {}
    sounds = parsed.get("mouthSounds") if isinstance(parsed.get("mouthSounds"), dict) else {}
    return {"words": words, "names": names, "mouths": mouths, "mouthSounds": sounds}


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
    if word is None and not records and not mouth:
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
        target = _file()
        target.parent.mkdir(parents=True, exist_ok=True)
        temp = target.with_name(f"{target.name}.{os.getpid()}.{time.time_ns()}.tmp")
        temp.write_text(json.dumps(memory), "utf-8")
        os.replace(temp, target)
        return memory, None
