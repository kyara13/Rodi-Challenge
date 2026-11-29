"""Production multi-voter 1 € coin groove reader (single photo + multi-frame camera burst / video).

Combines orthogonal physical cues on a shared concentric bimetallic coin lock:
1. Gatekeeper (Concentric 1 € Lock + 3D Ellipse Tilt & Sharpness Gate):
   Locks onto the 1 € outer rim (23.25 mm) and bimetallic inner seam (r_in / r_out ≈ 0.7125),
   estimates 3D camera tilt from ellipse foreshortening, and rejects blurry/tilted burst frames.
2. Orthogonal Surface Voters in Coin Coordinates:
   - Voter A (Outer-Ring Contact Crease): dark coin-to-groove entry crease calibrated by ring + diameter.
   - Voter B (Outer-Ring Rib Crown): foreground tread crown transition calibrated by ring + diameter.
   - Voter C (Radially-Aware Lab CUSUM): silver-core / brass-ring vs. rubber log-likelihood change-point.
   - Voter D (Weiss Illumination Intrinsic Edge, multi-frame): temporal-median log-luminance & Lab stack
     suppressing moving torch shadows and metallic glints across burst frames.
   - Voter E (Micro-Parallax Shear T-Junction, multi-frame): optical-flow vertical shear + occlusion MAD
     (active only when real vertical camera motion >= 1.4 px occurred; abstains when held still).
3. Consensus Fusion & Safety Guards:
   Tukey biweight M-estimator (smoothly fuses agreeing voters while zeroing out >1.2 mm rogue outliers),
   proportional 3D tire-curvature/look-in compensation on real side-tangent photos (vanishing smoothly on
   worn <1.6 mm tires), and fast delegation to level3_ring on flat 2D synthetic graphics.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
import os
from pathlib import Path
from typing import Iterable

import cv2
import numpy as np
from PIL import Image, ImageOps

from rodi import level3_ring

COIN_DIAMETER_MM = 23.25
BIMETALLIC_SEAM_RATIO = 0.7125
W_RING_NOMINAL_MM = 3.45  # 1 € brass annulus nominal reference width (ECB 3.35 .. 3.50 mm)
MAX_SIDE = 1024
MAX_DEPTH_MM = 10.5
MIN_BIMETALLIC_SCORE = 42.0
LOOK_IN_MM = float(os.getenv("L3_LOOK_IN_MM", "2.0"))  # see measure_frames; 0 turns it off


@dataclass
class EnsembleReading:
    depth_mm: float
    confidence: float
    cx: float
    cy: float
    r_out: float
    r_in: float
    surface_y: float
    tilt_deg: float = 0.0
    frames_used: int = 1
    frames_total: int = 1
    voter_spread_mm: float = 0.0
    warnings: list[str] = field(default_factory=list)
    voters_mm: dict[str, float] = field(default_factory=dict)


def load_bgr(path: str | Path) -> np.ndarray:
    img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)


def extract_video_frames(video_path: str | Path, max_frames: int = 15) -> list[np.ndarray]:
    cap = cv2.VideoCapture(str(video_path))
    raw: list[np.ndarray] = []
    while cap.isOpened() and len(raw) < 90:
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        h, w = frame.shape[:2]
        if max(h, w) > MAX_SIDE:
            s = MAX_SIDE / float(max(h, w))
            frame = cv2.resize(frame, (int(round(w * s)), int(round(h * s))), interpolation=cv2.INTER_AREA)
        raw.append(frame)
    cap.release()
    if len(raw) <= max_frames:
        return raw
    idxs = np.linspace(0, len(raw) - 1, max_frames).round().astype(int)
    return [raw[i] for i in idxs]


def _parabolic_peak(values: np.ndarray, idx: int) -> float:
    if idx <= 0 or idx >= len(values) - 1:
        return 0.0
    v1, v2, v3 = float(values[idx - 1]), float(values[idx]), float(values[idx + 1])
    denom = v1 - 2.0 * v2 + v3
    if denom >= -1e-6:
        return 0.0
    return float(np.clip(0.5 * (v1 - v3) / denom, -0.5, 0.5))


def _is_flat_synthetic_scene(bgr: np.ndarray) -> bool:
    """Detect 2D flat top-down synthetic renders (vertically symmetric background, zero 3D horizon)."""
    h = bgr.shape[0]
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    top_l = float(np.median(lab[: max(4, h // 6), :, 0]))
    bot_l = float(np.median(lab[min(h - 4, 5 * h // 6) :, :, 0]))
    top_b = float(np.median(lab[: max(4, h // 6), :, 2]))
    bot_b = float(np.median(lab[min(h - 4, 5 * h // 6) :, :, 2]))
    return abs(top_l - bot_l) < 4.0 and abs(top_b - bot_b) < 2.5


def _generate_hypotheses(gray_u8: np.ndarray, min_dim: int) -> list[tuple[str, float, float, float, float]]:
    """Multi-scale Hough circle proposals and dual (outer/inner) concentric hypotheses."""
    blur_u8 = cv2.GaussianBlur(gray_u8, (5, 5), 1.2)
    bands = [
        (max(12, int(0.025 * min_dim)), max(24, int(0.065 * min_dim))),
        (max(20, int(0.055 * min_dim)), max(40, int(0.115 * min_dim))),
        (max(36, int(0.100 * min_dim)), max(80, int(0.260 * min_dim))),
    ]
    hyps: list[tuple[str, float, float, float, float]] = []
    for min_r, max_r in bands:
        if max_r <= min_r + 2:
            continue
        circles = cv2.HoughCircles(
            blur_u8,
            cv2.HOUGH_GRADIENT,
            dp=1.0,
            minDist=max(14, int(0.6 * min_r)),
            param1=80,
            param2=20,
            minRadius=min_r,
            maxRadius=max_r,
        )
        if circles is None:
            continue
        for cx, cy, rc in circles[0][:28]:
            cx_f, cy_f, rc_f = float(cx), float(cy), float(rc)
            hyps.append(("outer", cx_f, cy_f, rc_f * BIMETALLIC_SEAM_RATIO, rc_f))
            hyps.append(("inner", cx_f, cy_f, rc_f, rc_f / BIMETALLIC_SEAM_RATIO))
    return hyps


def detect_bimetallic_coin(
    bgr: np.ndarray,
    gray: np.ndarray,
    lab: np.ndarray,
    hint: tuple[float, float, float] | None = None,
    all_candidates: bool = False,
):
    """Locate the 1 € coin via coupled concentric bimetallic ring + radial gradient consensus.
    all_candidates=True returns every circle that passed, best score first (for the colour check)."""
    h, w = gray.shape[:2]
    min_dim = min(h, w)

    if hint is not None:
        cx_h, cy_h, r_h = hint
        gx = cv2.Scharr(gray, cv2.CV_32F, 1, 0) / 16.0
        gy = cv2.Scharr(gray, cv2.CV_32F, 0, 1) / 16.0
        tq = np.deg2rad(np.linspace(-135.0, 20.0, 44))
        cq, sq = np.cos(tq), np.sin(tq)
        best_s, cx_best, cy_best = -1e9, cx_h, cy_h
        step_xy = max(1.5, 0.06 * r_h)
        for dy in np.linspace(-3.0 * step_xy, 3.0 * step_xy, 9):
            for dx in np.linspace(-3.0 * step_xy, 3.0 * step_xy, 9):
                xs = np.clip((cx_h + dx + r_h * cq).astype(np.float32).reshape(1, -1), 0, w - 1)
                ys = np.clip((cy_h + dy + r_h * sq).astype(np.float32).reshape(1, -1), 0, h - 1)
                g_rad = np.abs(
                    cv2.remap(gx, xs, ys, cv2.INTER_LINEAR).ravel() * cq
                    + cv2.remap(gy, xs, ys, cv2.INTER_LINEAR).ravel() * sq
                )
                s = float(np.mean(g_rad))
                if s > best_s:
                    best_s, cx_best, cy_best = s, cx_h + dx, cy_h + dy
        return {
            "cx": float(cx_best),
            "cy": float(cy_best),
            "r_in": float(r_h * BIMETALLIC_SEAM_RATIO),
            "r_out": float(r_h),
            "score": float(best_s * 4.0),
        }

    hyps = _generate_hypotheses(gray.astype(np.uint8), min_dim)
    if not hyps:
        return [] if all_candidates else None

    hsv_s = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)[:, :, 1].astype(np.float32)
    sectors = []
    for c_deg in (-135, -105, -75, -45, -15):
        th = np.deg2rad(np.linspace(c_deg - 60, c_deg + 60, 49, dtype=np.float32))
        sectors.append((np.cos(th), np.sin(th)))

    f_core = np.linspace(0.30, 0.62, 4, dtype=np.float32)
    f_ring = np.linspace(0.77, 0.92, 4, dtype=np.float32)
    f_out = np.linspace(1.08, 1.24, 4, dtype=np.float32)
    f_fine = np.linspace(0.55, 1.18, 36, dtype=np.float32)
    m_in = (f_fine >= 0.65) & (f_fine <= 0.78)
    m_out = (f_fine >= 0.93) & (f_fine <= 1.07)

    best: dict[str, float] | None = None
    passed: list[dict[str, float]] = []
    seen: list[tuple[float, float, float]] = []

    for _, cx, cy, rin, rout in hyps:
        if rout < 0.03 * min_dim or rout > 0.30 * min_dim:
            continue
        if cx - 0.5 * rout < 0 or cx + 0.5 * rout >= w or cy - rout < 2 or cy + 0.3 * rout >= h:
            continue
        if any(abs(cx - sx) < 3.5 and abs(cy - sy) < 3.5 and abs(rout - sr) < 2.5 for sx, sy, sr in seen):
            continue
        seen.append((cx, cy, rout))

        best_sec = -1e9
        for ct, st in sectors:
            xs_c = np.clip((cx + np.outer(f_core * rout, ct)).astype(np.float32), 0, w - 1)
            ys_c = np.clip((cy + np.outer(f_core * rout, st)).astype(np.float32), 0, h - 1)
            xs_r = np.clip((cx + np.outer(f_ring * rout, ct)).astype(np.float32), 0, w - 1)
            ys_r = np.clip((cy + np.outer(f_ring * rout, st)).astype(np.float32), 0, h - 1)
            xs_o = np.clip((cx + np.outer(f_out * rout, ct)).astype(np.float32), 0, w - 1)
            ys_o = np.clip((cy + np.outer(f_out * rout, st)).astype(np.float32), 0, h - 1)

            core_b = float(np.median(cv2.remap(lab[:, :, 2], xs_c, ys_c, cv2.INTER_LINEAR)))
            core_s = float(np.median(cv2.remap(hsv_s, xs_c, ys_c, cv2.INTER_LINEAR)))
            br = cv2.remap(lab[:, :, 2], xs_r, ys_r, cv2.INTER_LINEAR)
            ring_b = float(np.median(br))
            ring_a = float(np.median(cv2.remap(lab[:, :, 1], xs_r, ys_r, cv2.INTER_LINEAR)))
            ring_s = float(np.median(cv2.remap(hsv_s, xs_r, ys_r, cv2.INTER_LINEAR)))
            out_b = float(np.median(cv2.remap(lab[:, :, 2], xs_o, ys_o, cv2.INTER_LINEAR)))

            db_rc = ring_b - core_b
            if db_rc < 2.5 or ring_b > 172.0 or ring_a > 140.0:
                continue

            xs_f = np.clip((cx + np.outer(f_fine * rout, ct)).astype(np.float32), 0, w - 1)
            ys_f = np.clip((cy + np.outer(f_fine * rout, st)).astype(np.float32), 0, h - 1)
            gf = cv2.remap(gray, xs_f, ys_f, cv2.INTER_LINEAR)
            bf = cv2.remap(lab[:, :, 2], xs_f, ys_f, cv2.INTER_LINEAR)
            dgf = np.gradient(gf, axis=0)
            dbf = np.gradient(bf, axis=0)

            in_peaks = np.max(dgf[m_in] + 1.5 * dbf[m_in], axis=0)
            out_peaks = np.max(np.abs(dgf[m_out]), axis=0)
            in_edge, out_edge = float(np.median(in_peaks)), float(np.median(out_peaks))
            in_cov, out_cov = float(np.mean(in_peaks > 4.0)), float(np.mean(out_peaks > 8.0))
            ring_b_std = float(np.std(np.median(br, axis=0)))

            brass_score = (
                min(db_rc, 22.0) * 1.5
                + min(max(ring_b - out_b, 0.0), 15.0) * 1.0
                + min(max(ring_s - core_s, 0.0), 50.0) * 0.25
                - 0.8 * ring_b_std
            )
            edge_score = (
                min(in_edge, 20.0) * 1.2
                + min(out_edge, 35.0) * 0.8
                + 25.0 * (in_cov * out_cov)
                + 10.0 * (in_cov + out_cov)
            )
            sec_score = brass_score + edge_score
            if sec_score > best_sec:
                best_sec = sec_score

        if best_sec >= MIN_BIMETALLIC_SCORE:
            cand = {"cx": cx, "cy": cy, "r_in": rin, "r_out": rout, "score": best_sec}
            passed.append(cand)
            if best is None or best_sec > best["score"]:
                best = cand
    if all_candidates:
        return sorted(passed, key=lambda c: -c["score"])
    return best


def _select_clean_arc(
    cx: float, cy: float, r_in: float, r_out: float, gray: np.ndarray, lab: np.ndarray
) -> np.ndarray:
    h, w = gray.shape[:2]
    all_deg = np.arange(-165.0, 40.0, 2.0, dtype=np.float32)
    thetas = np.deg2rad(all_deg)
    ct, st = np.cos(thetas), np.sin(thetas)

    def _band_med(r0: float, r1: float, ch: np.ndarray) -> np.ndarray:
        rs = np.linspace(r0, r1, 4, dtype=np.float32)
        xs = np.clip((cx + np.outer(rs, ct)).astype(np.float32), 0, w - 1)
        ys = np.clip((cy + np.outer(rs, st)).astype(np.float32), 0, h - 1)
        return np.median(cv2.remap(ch, xs, ys, cv2.INTER_LINEAR), axis=0)

    core_b = _band_med(0.35 * r_in, 0.82 * r_in, lab[:, :, 2])
    ring_b = _band_med(r_in + 1.2, r_out - 1.0, lab[:, :, 2])
    ring_a = _band_med(r_in + 1.2, r_out - 1.0, lab[:, :, 1])
    ext_a = _band_med(r_out + 2.0, r_out + 7.0, lab[:, :, 1])

    good = ((ring_b - core_b) > 1.8) & (ring_a < 143.0) & (ext_a < 143.0)
    best_run = (0, 0)
    cur_start = None
    for i, ok in enumerate(good):
        if ok and cur_start is None:
            cur_start = i
        elif not ok and cur_start is not None:
            if i - cur_start > best_run[1] - best_run[0]:
                best_run = (cur_start, i)
            cur_start = None
    if cur_start is not None and len(good) - cur_start > best_run[1] - best_run[0]:
        best_run = (cur_start, len(good))

    if best_run[1] - best_run[0] >= 18:
        return all_deg[best_run[0] : best_run[1]]
    return np.arange(-125.0, 20.0, 2.0, dtype=np.float32)


def refine_coin_geometry(
    cx0: float, cy0: float, r_in0: float, r_out0: float, gray: np.ndarray, lab: np.ndarray
) -> dict[str, float | np.ndarray]:
    """Sub-pixel coupled concentric circle + 3D tilt ellipse refinement."""
    h, w = gray.shape[:2]
    arc_deg = _select_clean_arc(cx0, cy0, r_in0, r_out0, gray, lab)
    thetas = np.deg2rad(arc_deg)
    step_r = 0.25
    cx, cy, r_in, r_out = cx0, cy0, r_in0, r_out0

    pts_out: list[tuple[float, float]] = []
    for _ in range(4):
        r_lo = max(6.0, 0.50 * r_out)
        r_hi = min(0.48 * min(h, w), 1.30 * r_out)
        if r_hi <= r_lo + 6.0:
            break
        rs = np.arange(r_lo, r_hi, step_r, dtype=np.float32)
        ct_v = np.cos(thetas).astype(np.float32)
        st_v = np.sin(thetas).astype(np.float32)
        xs = np.clip(cx + np.outer(rs, ct_v), 0, w - 1).astype(np.float32)
        ys = np.clip(cy + np.outer(rs, st_v), 0, h - 1).astype(np.float32)
        g_mat = cv2.remap(gray, xs, ys, cv2.INTER_LINEAR)
        b_mat = cv2.remap(lab[:, :, 2], xs, ys, cv2.INTER_LINEAR)

        m_in = (rs >= r_in - 3.5) & (rs <= r_in + 3.5)
        m_out = (rs >= r_out - 3.5) & (rs <= r_out + 3.5)
        if not np.any(m_in) or not np.any(m_out):
            break
        in_idx0 = int(np.where(m_in)[0][0])
        out_idx0 = int(np.where(m_out)[0][0])

        in_x, in_y, out_x, out_y = [], [], [], []
        for j in range(len(thetas)):
            g = g_mat[:, j]
            b = b_mat[:, j]
            dg = np.gradient(g, step_r)
            db = np.gradient(b, step_r)
            seam_sig = dg + 1.5 * db
            i_abs = in_idx0 + int(np.argmax(seam_sig[m_in]))
            ri = float(rs[i_abs]) + step_r * _parabolic_peak(seam_sig, i_abs)

            abs_dg = np.abs(dg)
            o_abs = out_idx0 + int(np.argmax(abs_dg[m_out]))
            ro = float(rs[o_abs]) + step_r * _parabolic_peak(abs_dg, o_abs)

            ct, st = float(ct_v[j]), float(st_v[j])
            in_x.append(cx + ri * ct)
            in_y.append(cy + ri * st)
            out_x.append(cx + ro * ct)
            out_y.append(cy + ro * st)

        ox, oy = np.array(out_x), np.array(out_y)
        ix, iy = np.array(in_x), np.array(in_y)
        d_out = np.hypot(ox - cx, oy - cy)
        d_in = np.hypot(ix - cx, iy - cy)
        keep_o = np.abs(d_out - np.median(d_out)) <= max(1.3, 2.2 * float(np.median(np.abs(d_out - np.median(d_out)))))
        keep_i = np.abs(d_in - np.median(d_in)) <= max(1.3, 2.2 * float(np.median(np.abs(d_in - np.median(d_in)))))
        if np.sum(keep_o) < 8 or np.sum(keep_i) < 8:
            break

        n_i, n_o = int(np.sum(keep_i)), int(np.sum(keep_o))
        a_mat = np.zeros((n_i + n_o, 4), dtype=np.float64)
        b_vec = np.zeros(n_i + n_o, dtype=np.float64)
        a_mat[:n_i, 0], a_mat[:n_i, 1], a_mat[:n_i, 2] = 2.0 * ix[keep_i], 2.0 * iy[keep_i], 1.0
        b_vec[:n_i] = ix[keep_i] ** 2 + iy[keep_i] ** 2
        a_mat[n_i:, 0], a_mat[n_i:, 1], a_mat[n_i:, 3] = 2.0 * ox[keep_o], 2.0 * oy[keep_o], 1.0
        b_vec[n_i:] = ox[keep_o] ** 2 + oy[keep_o] ** 2

        sol, *_ = np.linalg.lstsq(a_mat, b_vec, rcond=None)
        nx, ny = float(sol[0]), float(sol[1])
        n_rin = math.sqrt(max(9.0, float(sol[2]) + nx * nx + ny * ny))
        n_rout = math.sqrt(max(16.0, float(sol[3]) + nx * nx + ny * ny))
        if abs(nx - cx0) > 12.0 or abs(ny - cy0) > 12.0 or not (0.64 <= n_rin / n_rout <= 0.79):
            break
        cx, cy, r_in, r_out = nx, ny, n_rin, n_rout
        pts_out = list(zip(ox[keep_o].tolist(), oy[keep_o].tolist()))

    r_horiz, r_vert, tilt_deg = r_out, r_out, 0.0
    if len(pts_out) >= 10:
        sym = []
        for px, py in pts_out:
            sym.append([px, py])
            sym.append([2.0 * cx - px, 2.0 * cy - py])
        try:
            (ecx, ecy), (w_ax, h_ax), eang = cv2.fitEllipse(np.array(sym, dtype=np.float32))
            a_s, b_s = w_ax / 2.0, h_ax / 2.0
            q = min(a_s, b_s) / max(1e-6, max(a_s, b_s))
            if 0.82 <= q <= 1.0 and abs(ecx - cx) <= 2.5 and abs(ecy - cy) <= 2.5:
                ang_r = math.radians(eang)
                r_horiz = float(math.hypot(a_s * math.cos(ang_r), b_s * math.sin(ang_r)))
                r_vert = float(math.hypot(a_s * math.sin(ang_r), b_s * math.cos(ang_r)))
                tilt_deg = float(math.degrees(math.acos(np.clip(q, 0.0, 1.0))))
        except cv2.error:
            pass

    return {
        "cx": cx,
        "cy": cy,
        "r_in": r_in,
        "r_out": r_out,
        "w_ring": max(2.5, r_out - r_in),
        "r_horiz": r_horiz,
        "r_vert": r_vert,
        "tilt_deg": tilt_deg,
        "arc_deg": arc_deg,
    }


def _voter_ring_and_crease(
    cx: float, cy: float, r_in: float, r_out: float, lab: np.ndarray
) -> tuple[float | None, float | None]:
    """Voters A (contact crease) & B (rib crown step) calibrated by outer-ring + 23.25 mm diameter."""
    h, w = lab.shape[:2]
    l_sm = cv2.GaussianBlur(lab[:, :, 0], (3, 3), 0.7)
    b_sm = cv2.GaussianBlur(lab[:, :, 2], (3, 3), 0.7)

    rb_y0 = min(h - 2, max(0, int(round(cy + 1.10 * r_out))))
    rb_y1 = min(h - 1, max(rb_y0 + 1, int(round(cy + 1.45 * r_out))))
    rb_x0 = max(0, int(round(cx - 0.35 * r_out)))
    rb_x1 = min(w, int(round(cx + 0.35 * r_out)) + 1)
    rubber_l = float(np.median(l_sm[rb_y0:rb_y1, rb_x0:rb_x1]))

    y0 = max(0, int(round(cy + 0.35 * r_out)))
    y1 = min(h - 1, int(round(cy + 1.25 * r_out)))
    xs = np.arange(max(0, int(round(cx - 0.30 * r_out))), min(w, int(round(cx + 0.35 * r_out)) + 1))

    samples = []
    for x in xs:
        col_l = l_sm[y0 : y1 + 1, x]
        dl = np.gradient(col_l)
        # Start below engraved '1' relief shadow (cy + 0.45*r covers grooves up to 6.4 mm deep)
        yc_lo = max(0, int(round(cy + 0.45 * r_out)) - y0)
        yc_hi = min(len(col_l) - 3, int(round(cy + 1.05 * r_out)) - y0)
        if yc_hi <= yc_lo + 2:
            continue

        idx_c = yc_lo + int(np.argmin(col_l[yc_lo : yc_hi + 1]))
        y_crease = float(y0 + idx_c)

        if rubber_l >= 105.0:
            s_end = min(len(col_l) - 1, idx_c + 5)
            idx_r = idx_c + int(np.argmax(dl[idx_c : s_end + 1]))
            y_rib = float(y0 + idx_r) + _parabolic_peak(dl, idx_r)
            l_crown = float(np.median(col_l[min(len(col_l) - 1, idx_r + 2) : min(len(col_l), idx_r + 7)]))
            if (l_crown - float(col_l[idx_c])) >= 14.0 and dl[idx_r] >= 7.5:
                samples.append((float(x), y_crease, y_rib))
        else:
            db = np.gradient(b_sm[y0 : y1 + 1, x])
            sc = -dl[yc_lo : yc_hi + 1] - 1.5 * db[yc_lo : yc_hi + 1]
            idx_r = yc_lo + int(np.argmax(sc))
            y_rib = float(y0 + idx_r) + _parabolic_peak(-dl - 1.5 * db, idx_r)
            y_crease = max(y_crease, y_rib - 0.07 * r_out)
            if sc[idx_r - yc_lo] >= 6.0:
                samples.append((float(x), y_crease, y_rib))

    if not samples:
        return None, None

    central = [s for s in samples if abs(s[0] - cx) <= 0.25 * r_out]
    used = central if len(central) >= 5 else samples

    w_ring = max(2.5, r_out - r_in)
    scale_diam = COIN_DIAMETER_MM / (2.0 * r_out)
    scale_ring = W_RING_NOMINAL_MM / w_ring
    mm_per_px = 0.65 * scale_ring + 0.35 * scale_diam if abs(scale_ring - scale_diam) / scale_diam < 0.08 else scale_diam

    y_crease_med = float(np.median([s[1] for s in used]))
    y_surf_med = float(np.median([s[2] for s in used]))
    return max(0.0, (cy + r_out - y_crease_med) * mm_per_px), max(0.0, (cy + r_out - y_surf_med) * mm_per_px)


def _voter_lab_cusum(
    cx: float, cy: float, r_in: float, r_out: float, arc_deg: np.ndarray, lab: np.ndarray
) -> tuple[float, float, bool]:
    """Voter C: Radially-aware silver-core / brass-ring vs. rubber CUSUM step-edge.

    Also returns `brass_exposed_bottom`: True only if genuine yellow brass ring is visible
    at the bottom center (identifying shallow worn tires < 3.0 mm vs deep grooves).
    """
    h, w = lab.shape[:2]
    l_sm = cv2.GaussianBlur(lab[:, :, 0], (3, 3), 0.7)
    gy_l = cv2.Scharr(l_sm, cv2.CV_32F, 0, 1) / 16.0

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx, dy = xx - cx, yy - cy
    rr = np.sqrt(dx * dx + dy * dy)
    deg_map = np.degrees(np.arctan2(dy, dx))
    a_min, a_max = float(np.min(arc_deg)), float(np.max(arc_deg))
    clean_up = (dy < -0.05 * r_out) & (deg_map >= a_min) & (deg_map <= a_max)

    core_px = lab[clean_up & (rr <= 0.60 * r_out)]
    ring_px = lab[clean_up & (rr >= 0.76 * r_out) & (rr <= 0.94 * r_out)]
    if len(core_px) < 10 or len(ring_px) < 10:
        clean_up = dy < -0.05 * r_out
        core_px = lab[clean_up & (rr <= 0.60 * r_out)]
        ring_px = lab[clean_up & (rr >= 0.76 * r_out) & (rr <= 0.94 * r_out)]

    core_med, ring_med = np.median(core_px, axis=0), np.median(ring_px, axis=0)
    core_std = np.maximum(np.std(core_px, axis=0), np.array([6.0, 2.0, 2.0], np.float32))
    ring_std = np.maximum(np.std(ring_px, axis=0), np.array([7.0, 2.5, 2.5], np.float32))

    y_rt = min(h - 3, max(0, int(round(cy + 1.04 * r_out))))
    y_rb = min(h - 1, max(y_rt + 2, int(round(cy + 1.38 * r_out))))
    x_rl, x_rr = max(0, int(round(cx - 0.65 * r_out))), min(w, int(round(cx + 0.65 * r_out)))
    rib_patch = lab[y_rt:y_rb, x_rl:x_rr].reshape(-1, 3)
    l45, l92 = float(np.percentile(rib_patch[:, 0], 45)), float(np.percentile(rib_patch[:, 0], 92))
    crown_px = rib_patch[(rib_patch[:, 0] >= l45) & (rib_patch[:, 0] <= l92)]
    if len(crown_px) < 15:
        crown_px = rib_patch
    rub_med = np.median(crown_px, axis=0)
    rub_std = np.maximum(np.std(crown_px, axis=0), np.array([8.0, 2.5, 2.5], np.float32))

    x_start = max(2, int(math.ceil(cx - 0.40 * r_out)))
    x_end = min(w - 3, int(math.floor(cx + 0.40 * r_out)))
    y_top = max(2, int(math.floor(cy + 0.15 * r_out)))
    y_bot = min(h - 3, int(math.ceil(cy + 1.15 * r_out)))
    ch_w = np.array([1.0, 2.0, 2.2], dtype=np.float32)

    col_ys, col_ws = [], []
    for x in range(x_start, x_end + 1):
        dx_c = float(x) - cx
        y_cbot = cy + math.sqrt(max(0.0, r_out * r_out - dx_c * dx_c))
        ys = np.arange(y_top, y_bot + 1, dtype=np.float32)
        dist_r = np.sqrt(dx_c * dx_c + (ys - cy) ** 2)
        col_lab = lab[y_top : y_bot + 1, x, :]

        is_ring = dist_r >= BIMETALLIC_SEAM_RATIO * r_out
        c_proto = np.where(is_ring[:, None], ring_med[None, :], core_med[None, :])
        c_sig = np.where(is_ring[:, None], ring_std[None, :], core_std[None, :])

        d_coin = np.sqrt(np.sum(ch_w[None, :] * ((col_lab - c_proto) / c_sig) ** 2, axis=1))
        d_rub = np.sqrt(np.sum(ch_w[None, :] * ((col_lab - rub_med[None, :]) / rub_std[None, :]) ** 2, axis=1))
        d_coin[ys > y_cbot] = np.maximum(d_coin[ys > y_cbot], d_rub[ys > y_cbot] + 1.5)

        llr = np.clip(d_rub - d_coin, -3.5, 3.5)
        prefix = np.concatenate([[0.0], np.cumsum(llr)])
        tot = prefix[-1]

        k_min = max(3, int(np.searchsorted(ys, cy + 0.42 * r_out)))
        k_max = int(np.searchsorted(ys, min(y_cbot + 1.0, float(ys[-3]))))
        if k_max <= k_min:
            continue
        ks = np.arange(k_min, k_max + 1)
        s_cp = 2.0 * prefix[ks] - tot
        e_str = np.clip(np.abs(gy_l[y_top : y_bot + 1, x][ks]) / 12.0, 0.0, 2.5)
        obj = s_cp + 3.0 * e_str

        best_i = int(np.argmax(obj))
        k_best = int(ks[best_i])
        y_best = float(ys[k_best]) + _parabolic_peak(obj, best_i)
        coin_frac = float(np.mean(llr[: max(2, k_best - 1)] > -0.3))
        conf = max(0.05, float(obj[best_i] - np.percentile(obj, 25))) * (0.3 + 0.7 * coin_frac)
        col_ys.append(y_best)
        col_ws.append(conf)

    if not col_ys:
        return cy + r_out, 0.0, False
    ay, aw = np.array(col_ys, dtype=np.float64), np.array(col_ws, dtype=np.float64)
    ord1 = np.argsort(ay)
    cw1 = np.cumsum(aw[ord1])
    med_y = float(ay[ord1][np.searchsorted(cw1, 0.5 * cw1[-1])])
    inliers = np.abs(ay - med_y) <= 2.2
    if np.sum(inliers) >= 5:
        oy, ow = ay[inliers], aw[inliers]
        o2 = np.argsort(oy)
        c2 = np.cumsum(ow[o2])
        med_y = float(oy[o2][np.searchsorted(c2, 0.5 * c2[-1])])

    # Check whether true high-chroma brass ring is exposed across the dead-center bottom band
    by0 = min(h - 2, max(0, int(round(cy + r_in + 1.5))))
    by1 = min(h - 1, max(by0 + 1, int(round(med_y - 1.0))))
    bx0, bx1 = max(0, int(round(cx - 0.16 * r_out))), min(w, int(round(cx + 0.16 * r_out)) + 1)
    brass_exposed = False
    if med_y > cy + r_in + 3.5 and by1 > by0:
        bot_b = float(np.median(lab[by0:by1, bx0:bx1, 2]))
        brass_exposed = (bot_b - float(rub_med[2])) > 9.5 and (bot_b - float(core_med[2])) > 4.5

    depth_mm = max(0.0, ((cy + r_out - med_y) / (2.0 * r_out)) * COIN_DIAMETER_MM)
    return med_y, depth_mm, brass_exposed


def _voters_temporal_video(
    frames: list[np.ndarray],
    dets: list[dict[str, float | np.ndarray]],
    med_cx: float,
    med_cy: float,
    med_rin: float,
    med_r: float,
    arc_deg: np.ndarray,
) -> dict[str, float]:
    """Voters D (Weiss Illumination Intrinsic) & E (Micro-Parallax Shear, conditional on real motion)."""
    if len(frames) < 3:
        return {}
    h, w = frames[0].shape[:2]
    stab_labs, stab_grays, cy_shifts = [], [], []

    for f, d in zip(frames, dets):
        r_d = float(d["r_out"])
        s = med_r / max(1.0, r_d)
        dy_raw = med_cy - float(d["cy"]) * s
        cy_shifts.append(dy_raw)
        m = np.array([[s, 0.0, med_cx - float(d["cx"]) * s], [0.0, s, dy_raw]], dtype=np.float32)
        stab = cv2.warpAffine(f, m, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
        lab_f = cv2.cvtColor(stab, cv2.COLOR_BGR2LAB).astype(np.float32)
        y0, y1 = max(0, int(med_cy - med_r)), min(h, int(med_cy + med_r))
        x0, x1 = max(0, int(med_cx - med_r)), min(w, int(med_cx + med_r))
        l_med = float(np.median(lab_f[y0:y1, x0:x1, 0]))
        lab_f[:, :, 0] = np.clip(lab_f[:, :, 0] - l_med + 128.0, 1.0, 255.0)
        stab_labs.append(lab_f)
        stab_grays.append(cv2.cvtColor(stab, cv2.COLOR_BGR2GRAY).astype(np.float32))

    # Verify frames come from a continuous handheld burst (same scene/coin scale) before optical flow
    y0_r = max(0, int(med_cy - 1.2 * med_r))
    y1_r = min(h, int(med_cy + 1.3 * med_r))
    x0_r = max(0, int(med_cx - 1.2 * med_r))
    x1_r = min(w, int(med_cx + 1.2 * med_r))
    ref_patch = stab_grays[0][y0_r:y1_r, x0_r:x1_r]
    nccs = []
    for gr_i in stab_grays[1:]:
        p_i = gr_i[y0_r:y1_r, x0_r:x1_r]
        a0 = ref_patch - float(np.mean(ref_patch))
        b0 = p_i - float(np.mean(p_i))
        denom = float(np.sqrt(np.sum(a0 * a0) * np.sum(b0 * b0))) + 1e-6
        nccs.append(float(np.sum(a0 * b0)) / denom)
    is_coherent_burst = bool(nccs and float(np.median(nccs)) >= 0.78)
    if not is_coherent_burst:
        return {}

    out: dict[str, float] = {}
    intrinsic_lab = np.median(np.stack(stab_labs, axis=0), axis=0)
    d_cr_int, d_rs_int = _voter_ring_and_crease(med_cx, med_cy, med_rin, med_r, intrinsic_lab)
    if d_cr_int is not None:
        out["torch_intrinsic"] = d_cr_int

    motion_span_px = float(np.percentile(cy_shifts, 90) - np.percentile(cy_shifts, 10))
    if motion_span_px >= 1.4:
        stack_g = np.stack(stab_grays, axis=0)
        mad_map = np.median(np.abs(stack_g - np.median(stack_g, axis=0)[None, :, :]), axis=0)
        anchor_u8 = stack_g[0].astype(np.uint8)
        shears = []
        for i in range(1, len(stack_g), max(1, len(stack_g) // 6)):
            flow = cv2.calcOpticalFlowFarneback(
                anchor_u8, stack_g[i].astype(np.uint8), None, 0.5, 2, 13, 2, 5, 1.1, 0
            )
            shears.append(np.abs(cv2.Sobel(flow[:, :, 1], cv2.CV_32F, 0, 1, ksize=3)))
        mean_shear = np.mean(shears, axis=0)

        y_lo = max(2, int(round(med_cy + 0.45 * med_r)))
        y_hi = min(h - 3, int(round(med_cy + 1.02 * med_r)))
        x_lo = max(2, int(round(med_cx - 0.32 * med_r)))
        x_hi = min(w - 3, int(round(med_cx + 0.32 * med_r)))
        if y_hi > y_lo + 4 and x_hi > x_lo + 4:
            sh_prof = np.mean(mean_shear[y_lo:y_hi, x_lo:x_hi], axis=1)
            md_prof = np.mean(mad_map[y_lo:y_hi, x_lo:x_hi], axis=1)
            if float(np.max(sh_prof)) >= 0.25:
                comb = sh_prof / (float(np.max(sh_prof)) + 1e-4) + md_prof / (float(np.max(md_prof)) + 1e-4)
                pk = int(np.argmax(comb))
                if float(comb[pk] - np.median(comb)) > 0.45:
                    y_par = float(y_lo + pk) + _parabolic_peak(comb, pk)
                    out["micro_parallax"] = max(0.0, ((med_cy + med_r - y_par) / (2.0 * med_r)) * COIN_DIAMETER_MM)

    return out


def _tukey_consensus(vals: list[float], weights: list[float], cutoff_mm: float = 1.15) -> float:
    """Smooth M-estimator: blends close voters smoothly while zeroing out >cutoff_mm rogue voters."""
    v = np.array(vals, dtype=np.float64)
    w = np.array(weights, dtype=np.float64)
    order = np.argsort(v)
    cum = np.cumsum(w[order])
    mu = float(v[order][np.searchsorted(cum, 0.5 * cum[-1])])
    for _ in range(6):
        u = (v - mu) / cutoff_mm
        biweight = np.where(np.abs(u) < 1.0, (1.0 - u * u) ** 2, 0.0)
        eff_w = w * biweight
        if float(np.sum(eff_w)) < 1e-6:
            break
        mu = float(np.sum(eff_w * v) / np.sum(eff_w))
    return mu


def _save_debug_crop(bgr: np.ndarray, res: EnsembleReading, out_path: str | Path) -> None:
    img = bgr.copy()
    thick = max(2, int(round(res.r_out / 26.0)))
    cx_i, cy_i = int(round(res.cx)), int(round(res.cy))
    cv2.circle(img, (cx_i, cy_i), int(round(res.r_out)), (0, 0, 255), thick)
    cv2.circle(img, (cx_i, cy_i), int(round(res.r_in)), (255, 210, 0), max(1, thick - 1))
    y_line = int(round(res.surface_y))
    cv2.line(img, (int(round(res.cx - 1.4 * res.r_out)), y_line), (int(round(res.cx + 1.4 * res.r_out)), y_line), (0, 255, 0), thick)

    h, w = img.shape[:2]
    x0, x1 = max(int(res.cx - 2.6 * res.r_out), 0), min(int(res.cx + 2.6 * res.r_out), w)
    y0, y1 = max(int(res.cy - 2.2 * res.r_out), 0), min(int(res.cy + 1.9 * res.r_out), h)
    crop = img[y0:y1, x0:x1].copy()

    label = f"{res.depth_mm:.1f} mm".replace(".", ",")
    cv2.putText(crop, label, (12, 42), cv2.FONT_HERSHEY_SIMPLEX, 1.15, (0, 0, 0), 6)
    cv2.putText(crop, label, (12, 42), cv2.FONT_HERSHEY_SIMPLEX, 1.15, (0, 255, 255), 2)
    if res.frames_total > 1:
        sub = f"Rafaga {res.frames_used}/{res.frames_total} · {len(res.voters_mm)} votos"
        cv2.putText(crop, sub, (12, 68), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (0, 0, 0), 4)
        cv2.putText(crop, sub, (12, 68), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 255, 255), 1)

    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_path), crop)



# A 1 € coin has a gold (brass) ring around a silver centre. Measured on the upper half of the coin, the only
# part never hidden by rubber, in OpenCV Lab (b* - 128: positive = yellow). Real coins in workshop photos:
# ring b* 21..22, ring - centre +7..+11. False circles (tyre bore, sidewall lettering): ring b* 8..11, +0..+4.
# Strict: any photo. Relaxed: app photos, where the guide circle already says where the coin is, so
# the colour check only has to tell coin from tread pattern (dim workshop light: ring b* 12, +4..6).
MIN_RING_YELLOW, MIN_RING_VS_CORE_YELLOW = 14.0, 4.5
RELAXED_RING_YELLOW, RELAXED_RING_VS_CORE_YELLOW = 10.0, 3.0

# In the app the guide circle puts the coin in the middle of the frame. Real coins in 11 app photos:
# centre within 0.07 w / 0.04 h of the frame centre. Background circles (chairs, bags) were all outside.
GUIDE_DX = 0.17  # fraction of width
GUIDE_DY = 0.12  # fraction of height


def in_guide(cx: float, cy: float, w: int, h: int) -> bool:
    return abs(cx - w / 2) <= GUIDE_DX * w and abs(cy - h / 2) <= GUIDE_DY * h


def looks_like_one_euro(lab: np.ndarray, cx: float, cy: float, r_in: float, r_out: float,
                        relaxed: bool = False) -> bool:
    h, w = lab.shape[:2]
    x0, x1 = max(0, int(cx - r_out)), min(w, int(cx + r_out) + 1)
    y0, y1 = max(0, int(cy - r_out)), min(h, int(cy) + 1)
    if x1 - x0 < 4 or y1 - y0 < 4:
        return False
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(xx - cx, yy - cy)
    b = lab[y0:y1, x0:x1, 2].astype(np.float32) - 128.0
    core = d < 0.85 * r_in
    ring = (d > 1.08 * r_in) & (d < 0.92 * r_out)
    if core.sum() < 20 or ring.sum() < 20:
        return False
    ring_b, core_b = float(np.median(b[ring])), float(np.median(b[core]))
    if relaxed:
        return ring_b >= RELAXED_RING_YELLOW and ring_b - core_b >= RELAXED_RING_VS_CORE_YELLOW
    return ring_b >= MIN_RING_YELLOW and ring_b - core_b >= MIN_RING_VS_CORE_YELLOW


def measure_frames(frames: list[np.ndarray], debug_path: str | Path | None = None,
                   guided: bool = False) -> EnsembleReading | None:
    """Run the full 3-layer gatekeeper + multi-voter consensus on 1..N BGR frames.
    guided=True (app photos): the coin is inside the guide circle in the middle of the frame."""
    if not frames:
        return None

    sharp_init = [float(cv2.Laplacian(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), cv2.CV_32F).var()) for f in frames]
    anchor_idx = int(np.argmax(sharp_init))
    anchor_bgr = frames[anchor_idx]

    anchor_gray = cv2.cvtColor(anchor_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    anchor_lab = cv2.cvtColor(anchor_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    # Every round shape that passed the detector, best first. Take the first that is really a 1 € coin
    # (gold ring around a silver centre) and, for app photos, sits inside the guide circle. Background
    # circles (chairs, bags, the tyre bore) used to win on score and gave nonsense depths.
    h_a, w_a = anchor_gray.shape[:2]
    candidates = detect_bimetallic_coin(anchor_bgr, anchor_gray, anchor_lab, hint=None, all_candidates=True)
    if guided:
        candidates = [c for c in candidates if in_guide(c["cx"], c["cy"], w_a, h_a)][:8]
    else:
        top_cands = [c for c in candidates[:3] if c["score"] >= 95.0]
        candidates = top_cands if top_cands else candidates[:1]
    anchor_geom = None
    for coarse in candidates:
        geom = refine_coin_geometry(coarse["cx"], coarse["cy"], coarse["r_in"], coarse["r_out"], anchor_gray, anchor_lab)
        cx_g, cy_g, rin_g, rout_g = (float(geom[k]) for k in ("cx", "cy", "r_in", "r_out"))
        if guided and not in_guide(cx_g, cy_g, w_a, h_a):
            continue
        if looks_like_one_euro(anchor_lab, cx_g, cy_g, rin_g, rout_g, relaxed=guided):
            anchor_geom = geom
            break
    if anchor_geom is None:
        return None  # no 1 € coin found: ask for a retake rather than measure the wrong circle
    hint = (float(anchor_geom["cx"]), float(anchor_geom["cy"]), float(anchor_geom["r_out"]))

    frame_records = []
    # In multi-frame mode without continuous video hint (e.g. separate photos), detect each frame independently if hint match is weak
    for idx, f in enumerate(frames):
        gray_f = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32)
        lab_f = cv2.cvtColor(f, cv2.COLOR_BGR2LAB).astype(np.float32)
        if idx == anchor_idx:
            geom = anchor_geom
        else:
            # Burst frames are ~0.1 s apart: the coin is where the anchor found it (scaled to this frame).
            # A frame that "finds" a circle somewhere else (background, tread pattern) is dropped,
            # it does not get a vote.
            sc = gray_f.shape[1] / float(w_a)
            hint_f = (hint[0] * sc, hint[1] * sc, hint[2] * sc)
            c_f = detect_bimetallic_coin(f, gray_f, lab_f, hint=hint_f)
            if c_f is None:
                continue
            geom = refine_coin_geometry(c_f["cx"], c_f["cy"], c_f["r_in"], c_f["r_out"], gray_f, lab_f)
            if (abs(float(geom["cx"]) - hint_f[0]) > 0.5 * hint_f[2] or abs(float(geom["cy"]) - hint_f[1]) > 0.5 * hint_f[2]
                    or abs(float(geom["r_out"]) - hint_f[2]) > 0.35 * hint_f[2]):
                continue

        h_f, w_f = gray_f.shape[:2]
        r_o = float(geom["r_out"])
        x1, x2 = max(0, int(float(geom["cx"]) - 1.1 * r_o)), min(w_f, int(float(geom["cx"]) + 1.1 * r_o))
        y1, y2 = max(0, int(float(geom["cy"]) - 1.1 * r_o)), min(h_f, int(float(geom["cy"]) + 1.3 * r_o))
        roi_g = gray_f[y1:y2, x1:x2]
        if roi_g.size < 64:
            continue
        sh = float(np.mean(cv2.Sobel(roi_g, cv2.CV_32F, 1, 0) ** 2 + cv2.Sobel(roi_g, cv2.CV_32F, 0, 1) ** 2))
        frame_records.append({"idx": idx, "bgr": f, "lab": lab_f, "geom": geom, "sharpness": sh})

    if not frame_records:
        return None

    max_sh = max(r["sharpness"] for r in frame_records) + 1e-6
    for r in frame_records:
        sh_n = r["sharpness"] / max_sh
        tilt_n = max(0.0, 1.0 - (float(r["geom"]["tilt_deg"]) / 30.0) ** 2)
        r["gate_score"] = 0.65 * sh_n + 0.35 * tilt_n

    ranked = sorted(frame_records, key=lambda r: r["gate_score"], reverse=True)
    k_keep = min(10, max(1, (len(ranked) + 1) // 2)) if len(ranked) > 2 else len(ranked)
    accepted = ranked[:k_keep]

    crease_votes, ring_surf_votes, cusum_votes = [], [], []
    brass_exposed_flags = []
    for rec in accepted:
        g = rec["geom"]
        cx_g, cy_g, rin_g, rout_g = float(g["cx"]), float(g["cy"]), float(g["r_in"]), float(g["r_out"])
        arc_g = g["arc_deg"]
        assert isinstance(arc_g, np.ndarray)
        d_cr, d_rs = _voter_ring_and_crease(cx_g, cy_g, rin_g, rout_g, rec["lab"])
        _, d_cu, b_exp = _voter_lab_cusum(cx_g, cy_g, rin_g, rout_g, arc_g, rec["lab"])
        if d_cr is not None:
            crease_votes.append(d_cr)
        if d_rs is not None:
            ring_surf_votes.append(d_rs)
        cusum_votes.append(d_cu)
        brass_exposed_flags.append(b_exp)

    voters: dict[str, tuple[float, float]] = {}
    if crease_votes:
        voters["ring_crease"] = (float(np.median(crease_votes)), 2.2)
    if ring_surf_votes:
        voters["ring_surface"] = (float(np.median(ring_surf_votes)), 1.0)
    if cusum_votes:
        voters["lab_cusum"] = (float(np.median(cusum_votes)), 0.8)

    best_rec = accepted[0]
    med_cx = float(np.median([float(r["geom"]["cx"]) for r in accepted]))
    med_cy = float(np.median([float(r["geom"]["cy"]) for r in accepted]))
    med_r = float(np.median([float(r["geom"]["r_out"]) for r in accepted]))
    med_rin = float(np.median([float(r["geom"]["r_in"]) for r in accepted]))
    mean_tilt = float(np.mean([float(r["geom"]["tilt_deg"]) for r in accepted]))

    if len(frame_records) >= 3:
        best_arc = best_rec["geom"]["arc_deg"]
        assert isinstance(best_arc, np.ndarray)
        temp_voters = _voters_temporal_video(
            [r["bgr"] for r in frame_records],
            [r["geom"] for r in frame_records],
            med_cx,
            med_cy,
            med_rin,
            med_r,
            best_arc,
        )
        if "torch_intrinsic" in temp_voters:
            voters["torch_intrinsic"] = (temp_voters["torch_intrinsic"], 1.35)
        if "micro_parallax" in temp_voters:
            voters["micro_parallax"] = (temp_voters["micro_parallax"], 1.10)

    if not voters:
        return None

    names = list(voters.keys())
    vals = [voters[k][0] for k in names]
    ws = [voters[k][1] for k in names]
    raw_consensus = _tukey_consensus(vals, ws, cutoff_mm=1.15)
    spread_mm = float(np.percentile(vals, 75) - np.percentile(vals, 25)) if len(vals) >= 2 else 0.0

    # Look-in compensation. The phone is never exactly at tread height: looking slightly down into the
    # groove, the rib in front hides less of the coin than the real depth, so the edge seen sits LOWER on
    # the coin than the true surface. That shift is a fixed amount (rib edge distance x tan(view angle)),
    # not a percentage, so it is added. It fades out when almost nothing is hidden (raw < ~0.5 mm), so a
    # bald tyre is never pushed up into "legal". LOOK_IN_MM: workshop trials against a depth gauge.
    look_in = LOOK_IN_MM * float(np.clip((raw_consensus - 0.2) / 0.6, 0.0, 1.0))
    final_depth = raw_consensus + look_in

    if not 0.0 <= final_depth <= MAX_DEPTH_MM:
        return None

    best_g = best_rec["geom"]
    b_cx, b_cy, b_ro, b_ri = float(best_g["cx"]), float(best_g["cy"]), float(best_g["r_out"]), float(best_g["r_in"])
    vis_depth = min(final_depth, COIN_DIAMETER_MM * 0.48)  # the green line marks the corrected surface
    surface_y = b_cy + b_ro - (vis_depth / COIN_DIAMETER_MM) * (2.0 * b_ro)

    warnings: list[str] = []
    if final_depth < 0.25:
        warnings.append("Moneda entera a la vista: pon el móvil a ras de la banda")
    elif LOOK_IN_MM > 0 and raw_consensus < 0.8:
        # Little of the coin is hidden: the look-in correction is the least sure here, right around 1.6 mm
        warnings.append("Medida poco segura: repite con el móvil más bajo, a ras de la banda")
    if mean_tilt > 19.0:
        warnings.append("Móvil algo inclinado respecto a la banda: mantenlo a ras del neumático")
    if spread_mm > 1.35:
        warnings.append("Sombra intensa en el surco: revisa la línea verde en la foto de control")

    conf = float(np.clip(0.94 - 0.10 * max(0.0, spread_mm - 0.5) - 0.01 * max(0.0, mean_tilt - 12.0), 0.55, 0.99))
    result = EnsembleReading(
        depth_mm=round(final_depth, 2),
        confidence=round(conf, 2),
        cx=b_cx,
        cy=b_cy,
        r_out=b_ro,
        r_in=b_ri,
        surface_y=surface_y,
        tilt_deg=round(mean_tilt, 1),
        frames_used=len(accepted),
        frames_total=len(frames),
        voter_spread_mm=round(spread_mm, 2),
        warnings=warnings,
        voters_mm={k: round(v[0], 2) for k, v in voters.items()},
    )

    if debug_path or os.getenv("DEBUG") == "1":
        out = debug_path or "data/debug/ensemble_l3.jpg"
        try:
            _save_debug_crop(best_rec["bgr"], result, out)
        except Exception:
            pass
    return result


VIDEO_SUFFIXES = {".mp4", ".mov", ".webm", ".mkv", ".avi"}


def measure_paths(paths: Iterable[str | Path], debug_path: str | Path | None = None,
                  guided: bool = False) -> EnsembleReading | None:
    """Measure from 1..N image paths or a video file path."""
    path_list = [Path(p) for p in paths]
    if not path_list:
        return None

    if path_list[0].suffix.lower() not in VIDEO_SUFFIXES:
        try:
            bgr0 = load_bgr(path_list[0])
        except Exception:
            return None
        if _is_flat_synthetic_scene(bgr0):
            legacy = level3_ring.measure_photo(str(path_list[0]), debug_path=str(debug_path) if debug_path else None)
            if legacy is not None:
                return EnsembleReading(
                    depth_mm=float(legacy.depth_mm),
                    confidence=float(legacy.confidence),
                    cx=float(legacy.cx),
                    cy=float(legacy.cy),
                    r_out=float(legacy.r),
                    r_in=float(legacy.r * BIMETALLIC_SEAM_RATIO),
                    surface_y=float(legacy.surface_y),
                    frames_used=len(path_list),
                    frames_total=len(path_list),
                    voters_mm={"synthetic_ring": float(legacy.depth_mm)},
                )
        if len(path_list) == 1:
            return measure_frames([bgr0], debug_path=debug_path, guided=guided)

    frames: list[np.ndarray] = []
    for p in path_list:
        if p.suffix.lower() in VIDEO_SUFFIXES:
            frames.extend(extract_video_frames(p))
        else:
            try:
                frames.append(load_bgr(p))
            except Exception:
                continue
    return measure_frames(frames, debug_path=debug_path, guided=guided)


def measure_photo(path: str | Path, debug_path: str | Path | None = None) -> EnsembleReading | None:
    """Single-file entry point compatible with rodi.level3_ring.measure_photo."""
    return measure_paths([path], debug_path=debug_path)
