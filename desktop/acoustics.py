"""Offline speech measurements. stdin: mono little-endian float32 PCM at 24 kHz."""
import json
import math
import sys

import numpy as np
import parselmouth as pm

RATE = 24000
HOP = RATE // 100
MAX_SECONDS = 120


def db(value):
    return 20 * np.log10(np.maximum(value, 1e-6))


def runs(mask):
    edges = np.diff(np.r_[0, mask.astype(int), 0])
    return list(zip(np.flatnonzero(edges == 1), np.flatnonzero(edges == -1)))


def brightness(x):
    # Integrate power in the two bands in batches, independent of playback gain.
    frames = np.lib.stride_tricks.sliding_window_view(x, 4 * HOP)[::HOP]
    spectrum = np.zeros(481)
    window = np.hanning(4 * HOP)
    for start in range(0, len(frames), 256):
        fft = np.fft.rfft(frames[start:start + 256] * window)
        spectrum += np.sum(np.abs(fft) ** 2, axis=0)
    low, high = spectrum[2:40].sum(), spectrum[40:200].sum()
    if min(low, high) > 1e-10:
        return round(10 * math.log10(high / low), 2)


def analyze(samples):
    x = np.asarray(samples, dtype=float)
    if not 0 < len(x) <= RATE * MAX_SECONDS or not np.isfinite(x).all() or np.max(np.abs(x)) > 16:
        raise ValueError("Invalid PCM or length")
    span = len(x) / RATE
    result = dict(duration=round(span, 4), praat=pm.PRAAT_VERSION, warnings=[], curve=[])
    warn = result["warnings"].append
    if span < .25:
        warn("录音不足 0.25 秒，试着说完一句话。")
        return result
    power = np.mean(x[:len(x)//HOP*HOP].reshape(-1, HOP) ** 2, axis=1)
    levels = db(np.sqrt(power))
    if np.mean(np.abs(x) >= .999) > .001:
        warn("峰值多次接近上限，可能失真。请降低输入增益再录。")
    limit = max(-65, np.percentile(levels, 95) - 30)
    active = [(i, j) for i, j in runs(levels > limit) if j-i >= 3]
    if not active:
        warn("没有检测到足够的声音，请检查麦克风。")
        return result
    first, last = active[0][0], active[-1][1]
    pauses = [(int(a[1]), int(b[0])) for a, b in zip(active, active[1:]) if b[0]-a[1] >= 20]
    result.update(start=first/100, end=last/100, phrase=(last-first)/100,
                  rms=round(float(db(np.sqrt(power[first:last].mean()))), 2),
                  pauses=[[a/100, b/100] for a, b in pauses],
                  pauseTime=sum(b-a for a, b in pauses)/100, pauseCount=len(pauses))
    if result["rms"] < -45:
        warn("声音较轻，噪声可能影响结果。")
    sound = pm.Sound(x, RATE)
    pitch = sound.to_pitch_ac(time_step=.01, pitch_floor=75, pitch_ceiling=600)
    hz = pitch.selected_array["frequency"]
    times = pitch.xs()
    bins = np.minimum((times*100).astype(int), len(power)-1)
    voiced = (hz > 0) & (bins >= first) & (bins < last) & (levels[bins] > limit)
    f0 = hz[voiced]
    result["voiced"] = round(100 * len(f0)/(last-first), 1)
    reliable = len(f0) >= 15
    # Preserve gaps. Keep at most 1200 points, including the actual time axis.
    track = np.zeros(len(levels))
    if reliable:
        track[bins[voiced]] = f0
    step = math.ceil(len(levels)/1200)
    for i in range(0, len(levels), step):
        block = track[i:i+step]
        valid = block[block > 0]
        result["curve"].append([i/100, round(float(np.median(valid)), 1) if len(valid) >= len(block)/2 else None,
                                round(float(np.mean(levels[i:i+step])), 1)])
    if not reliable:
        warn("可辨认的有声帧不足 0.15 秒，暂不显示音高和音色指标。")
        return result
    low, q1, mid, q3, high = np.percentile(f0, [10, 25, 50, 75, 90])
    result.update(pitch=round(float(mid), 1), low=round(float(low), 1),
                  high=round(float(high), 1), iqr=round(float(q3-q1), 1),
                  brightness=brightness(x))
    if low < 82 or high > 550:
        warn("音高接近 75–600 Hz 检测边界，留意八度误差。")
    try:
        harm = sound.to_harmonicity_cc(time_step=.01, minimum_pitch=75)
        hnr = pm.praat.call(harm, "Get mean", 0, 0)
        if math.isfinite(hnr):
            result["hnr"] = round(hnr, 2)
    except pm.PraatError:
        warn("无法估计谐噪比。")
    try:
        form = sound.to_formant_burg(time_step=.02, max_number_of_formants=5, maximum_formant=5500)
        bands = np.array([[form.get_value_at_time(n, t) for n in (1, 2, 3)] for t in times[voiced][::2]])
        good = bands[np.isfinite(bands).all(axis=1)]
        if len(good) >= 8:
            result.update({f"f{i}": round(float(v)) for i, v in enumerate(np.median(good, axis=0), 1)})
    except pm.PraatError:
        warn("无法估计共振峰。")
    return result


if __name__ == "__main__":
    data = sys.stdin.buffer.read(MAX_SECONDS * RATE * 4 + 1)
    print(json.dumps(analyze(np.frombuffer(data, dtype="<f4")), allow_nan=False, separators=(",", ":")))
