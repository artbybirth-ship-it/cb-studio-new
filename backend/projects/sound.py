"""What the scene's sounds play, and when (Animate's Sound settings).

The same rule as the app's playback and export (frontend/lib/audio/sound.ts): change both. No Django imports,
so it can be tested on its own.
"""

from math import floor


def _clamp(v, low, high):
    return max(low, min(high, v))


def _gains_at(points, t):
    if not points:
        return 1.0, 1.0
    if t <= points[0][0]:
        return points[0][1], points[0][2]
    for (t0, l0, r0), (t1, l1, r1) in zip(points, points[1:]):
        if t > t1:
            continue
        k = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
        return l0 + (l1 - l0) * k, r0 + (r1 - r0) * k
    return points[-1][1], points[-1][2]


def _effect_points(effect, length):
    ramp = min(1.0, length / 2)
    return {
        "left": [(0, 1, 0)],
        "right": [(0, 0, 1)],
        "left-to-right": [(0, 1, 0), (length, 0, 1)],
        "right-to-left": [(0, 0, 1), (length, 1, 0)],
        "fade-in": [(0, 0, 0), (ramp, 1, 1)],
        "fade-out": [(max(0.0, length - ramp), 1, 1), (length, 0, 0)],
    }.get(effect, [])


def _cut(points, start, end):
    """The points between start and end, ends included, counted from start."""
    def at(t):
        return (t - start, *_gains_at(points, t))
    return [at(start), *[(t - start, l, r) for t, l, r in points if start < t < end], at(end)]


def sound_plan(objects, duration, length_of):
    """Every piece a scene plays. length_of(url): the file's length in seconds (0: not known)."""
    sounds = [o for o in objects if o.get("type") == "audio" and o.get("assetUrl")]
    ordered = sorted(enumerate(sounds), key=lambda item: (max(0.0, float(item[1].get("startTime") or 0)), item[0]))
    pieces = []
    for _, o in ordered:
        at = max(0.0, float(o.get("startTime") or 0))
        url, sync = o["assetUrl"], o.get("audioSync") or "stream"
        if sync == "stop":
            kept = []
            for p in pieces:
                if p["url"] != url or p["at"] + p["length"] <= at:
                    kept.append(p)
                elif at - p["at"] > 0.001:
                    kept.append({**p, "length": at - p["at"], "points": _cut(p["points"], 0, at - p["at"])})
            pieces = kept
            continue
        if sync == "start" and any(p["url"] == url and p["at"] <= at and p["at"] + p["length"] > at + 0.001 for p in pieces):
            continue
        file = length_of(url)
        skipped = max(0.0, float(o.get("audioInMs") or 0)) / 1000
        offset = min(skipped, max(0.0, file - 0.01)) if file > 0 else skipped
        one = file - offset if file > 0 else duration
        repeat = floor(float(o.get("audioRepeat") if o.get("audioRepeat") is not None else 1) + 0.5)  # 0: loop
        total = min(max(0.0, duration - at), duration if repeat <= 0 else one * repeat)
        if sync == "stream" and o.get("actionDurationMs"):
            total = min(total, max(0.001, float(o["actionDurationMs"]) / 1000))
        if total <= 0.001:
            continue
        effect = o.get("audioEffect") or "none"
        volume = _clamp(float(o.get("volume") if o.get("volume") is not None else 1.0), 0.0, 4.0)
        custom = [(ms / 1000 - offset, l, r) for ms, l, r in (o.get("audioEnvelope") or [])]
        whole = [] if effect == "custom" else _effect_points(effect, total)
        start = 0.0
        while start < total - 0.001:
            length = min(one, total - start)
            points = _cut(custom, 0, length) if effect == "custom" else _cut(whole, start, start + length)
            pieces.append({"id": o.get("id"), "url": url, "at": at + start, "offset": offset, "length": length,
                           "points": [(t, l * volume, r * volume) for t, l, r in points]})
            start += one
    return pieces


def _gain_expression(points, side):
    """One channel's envelope as an ffmpeg expression of t (a flat sum, so many points don't nest)."""
    values = [(t, point[side]) for t, *point in points]
    if all(abs(v - values[0][1]) < 1e-6 for _, v in values):
        return f"{values[0][1]:.5f}"
    terms = [f"lt(t,{values[0][0]:.5f})*{values[0][1]:.5f}"]
    for (t0, v0), (t1, v1) in zip(values, values[1:]):
        if t1 - t0 > 1e-5:
            terms.append(f"gte(t,{t0:.5f})*lt(t,{t1:.5f})*({v0:.5f}+({v1 - v0:.5f})*(t-{t0:.5f})/{t1 - t0:.5f})")
    terms.append(f"gte(t,{values[-1][0]:.5f})*{values[-1][1]:.5f}")
    return "+".join(terms)


def piece_filter(index, piece, channels):
    """The ffmpeg filter chain that turns input `index` into this piece, placed on the scene's time, labelled [s<index>]."""
    # A mono file is heard at full level on both sides, as in the app (ffmpeg's own up-mix would lower it).
    stereo = "pan=stereo|c0=c0|c1=c0" if channels < 2 else "pan=stereo|c0=c0|c1=c1"
    delay = int(round(piece["at"] * 1000))
    return (
        f"[{index}:a]atrim=start={piece['offset']:.6f}:duration={piece['length']:.6f},asetpts=PTS-STARTPTS,"
        f"aresample=48000,{stereo},asetnsamples=n=480,channelsplit=channel_layout=stereo[l{index}][r{index}];"
        f"[l{index}]volume='{_gain_expression(piece['points'], 0)}':eval=frame[lv{index}];"
        f"[r{index}]volume='{_gain_expression(piece['points'], 1)}':eval=frame[rv{index}];"
        f"[lv{index}][rv{index}]join=inputs=2:channel_layout=stereo,adelay={delay}|{delay}[s{index}]"
    )
