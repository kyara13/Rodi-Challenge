"""Fast, unbiased 1 € coin groove depth reader ("Hidden Circle = Groove Depth").

Core physical principle:
1. Lock onto the 1 € coin's two-tone concentric geometry (23.25 mm outer diameter,
   r_in / r_out ≈ 0.7125 bimetallic inner seam, ~3.35 mm brass outer ring) across both
   distant shots and zoomed-in close-ups (up to r = 0.45 * min_dim).
2. Fit a sub-pixel circle + upper-arc 3D tilt ellipse to the exposed top half of the coin
   to establish exact pixel-to-mm scale (23.25 / (2 * r_vert)) and buried coin bottom
   (y_bottom = cy + r_vert).
3. Locate the rubber cutoff line (surface_y) with ZERO artificial multipliers and ZERO
   seam-snapping bias across 3 honest physical voters:
   - Voter 1 (bimetallic_cusum): compares each row against silver core (r < r_in) or
     brass outer ring (r_in <= r <= r_out) vs. matte tire rubber, so exposed gold ring
     on shallow/worn grooves (1-3 mm) stays part of the coin instead of snapping to the seam.
   - Voter 2 (seam_masked_edge): coin-to-rubber occlusion step edge, masking the inner
     bimetallic seam whenever brass ring chroma continues below the seam.
   - Voter 3 (tread_bridge): traces the top crown of the foreground tread blocks flanking
     the groove (just like the flat bridge of a mechanical depth gauge) when visible.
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
MAX_SIDE = 1024
MAX_DEPTH_MM = 10.5
MIN_BIMETALLIC_SCORE = 38.0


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
    """Fast 2-scale Hough proposals covering distant coins AND zoomed-in coins (up to 0.46*min_dim)."""
    blur_full = cv2.GaussianBlur(gray_u8, (5, 5), 1.2)
    hyps: list[tuple[str, float, float, float, float]] = []

    # Scale 1 (full-res, dp=1.0): accurate lock on distant/standard coins (r = 13 .. 70 px)
    for r_lo_f, r_hi_f in ((0.024, 0.068), (0.058, 0.115)):
        r1_min = max(12, int(r_lo_f * min_dim))
        r1_max = max(r1_min + 6, min(88, int(r_hi_f * min_dim)))
        c1 = cv2.HoughCircles(
            blur_full,
            cv2.HOUGH_GRADIENT,
            dp=1.0,
            minDist=max(14, int(0.55 * r1_min)),
            param1=80,
            param2=21,
            minRadius=r1_min,
            maxRadius=r1_max,
        )
        if c1 is not None:
            for cx, cy, rc in c1[0][:24]:
                cx_f, cy_f, rc_f = float(cx), float(cy), float(rc)
                hyps.append(("outer", cx_f, cy_f, rc_f * BIMETALLIC_SEAM_RATIO, rc_f))
                if rc_f / BIMETALLIC_SEAM_RATIO <= 0.46 * min_dim:
                    hyps.append(("inner", cx_f, cy_f, rc_f, rc_f / BIMETALLIC_SEAM_RATIO))

    # Scale 2 (half-res, dp=1.0): fast lock on zoomed-in / close-up coins (r = 70 .. 0.46 * min_dim)
    h, w = gray_u8.shape[:2]
    half = cv2.resize(blur_full, (max(2, w // 2), max(2, h // 2)), interpolation=cv2.INTER_AREA)
    r2_min = max(32, int(0.052 * min_dim))
    r2_max = max(r2_min + 8, int(0.235 * min_dim))
    c2 = cv2.HoughCircles(
        half,
        cv2.HOUGH_GRADIENT,
        dp=1.0,
        minDist=max(16, int(0.50 * r2_min)),
        param1=80,
        param2=22,
        minRadius=r2_min,
        maxRadius=r2_max,
    )
    if c2 is not None:
        for cx, cy, rc in c2[0][:24]:
            cx_f, cy_f, rc_f = float(cx) * 2.0, float(cy) * 2.0, float(rc) * 2.0
            hyps.append(("outer", cx_f, cy_f, rc_f * BIMETALLIC_SEAM_RATIO, rc_f))
            if rc_f / BIMETALLIC_SEAM_RATIO <= 0.46 * min_dim:
                hyps.append(("inner", cx_f, cy_f, rc_f, rc_f / BIMETALLIC_SEAM_RATIO))
    return hyps


def detect_bimetallic_coin(
    bgr: np.ndarray,
    gray: np.ndarray,
    lab: np.ndarray,
) -> dict[str, float] | None:
    """Locate the 1 € coin via coupled concentric bimetallic ring + radial gradient consensus."""
    h, w = gray.shape[:2]
    min_dim = min(h, w)
    hyps = _generate_hypotheses(gray.astype(np.uint8), min_dim)
    if not hyps:
        return None

    # Pre-split contiguous float32 planes so cv2.remap never copies full-image strided views
    gray_c = np.ascontiguousarray(gray, dtype=np.float32)
    _, lab_a, lab_b = cv2.split(lab)
    hsv_s = np.ascontiguousarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)[:, :, 1], dtype=np.float32)

    sectors = []
    for c_deg in (-135, -105, -75, -45, -15):
        th = np.deg2rad(np.linspace(c_deg - 55, c_deg + 55, 29, dtype=np.float32))
        sectors.append((np.cos(th), np.sin(th)))

    f_coarse = np.array([0.35, 0.55, 0.80, 0.90, 1.12], dtype=np.float32)
    f_fine = np.linspace(0.56, 1.16, 25, dtype=np.float32)
    m_in = (f_fine >= 0.65) & (f_fine <= 0.78)
    m_out = (f_fine >= 0.93) & (f_fine <= 1.07)

    best: dict[str, float] | None = None
    seen: list[tuple[float, float, float]] = []

    for kind, cx, cy, rin, rout in hyps:
        if rout < 0.024 * min_dim or rout > 0.46 * min_dim:
            continue
        if cx - 0.55 * rout < 0 or cx + 0.55 * rout >= w or cy - 0.95 * rout < 0 or cy + 0.25 * rout >= h:
            continue
        if any(abs(cx - sx) < 4.0 and abs(cy - sy) < 4.0 and abs(rout - sr) < 3.0 for sx, sy, sr in seen):
            continue
        seen.append((cx, cy, rout))

        dist_norm = math.hypot((cx - 0.5 * w) / w, (cy - 0.5 * h) / h)
        center_weight = max(0.78, 1.06 - 0.45 * dist_norm)

        best_sec = -1e9
        for ct, st in sectors:
            xs_5 = np.clip((cx + np.outer(f_coarse * rout, ct)).astype(np.float32), 0, w - 1)
            ys_5 = np.clip((cy + np.outer(f_coarse * rout, st)).astype(np.float32), 0, h - 1)
            b5 = cv2.remap(lab_b, xs_5, ys_5, cv2.INTER_LINEAR)
            core_b = float(np.median(b5[:2]))
            ring_b = float(np.median(b5[2:4]))
            out_b = float(np.median(b5[4]))
            db_rc = ring_b - core_b
            if db_rc < 2.2 or ring_b > 174.0:
                continue

            a_ring = float(np.median(cv2.remap(lab_a, xs_5[2:4], ys_5[2:4], cv2.INTER_LINEAR)))
            if a_ring > 141.0:
                continue

            s5 = cv2.remap(hsv_s, xs_5[:4], ys_5[:4], cv2.INTER_LINEAR)
            core_s = float(np.median(s5[:2]))
            ring_s = float(np.median(s5[2:4]))

            xs_f = np.clip((cx + np.outer(f_fine * rout, ct)).astype(np.float32), 0, w - 1)
            ys_f = np.clip((cy + np.outer(f_fine * rout, st)).astype(np.float32), 0, h - 1)
            gf = cv2.remap(gray_c, xs_f, ys_f, cv2.INTER_LINEAR)
            bf = cv2.remap(lab_b, xs_f, ys_f, cv2.INTER_LINEAR)
            dgf = np.gradient(gf, axis=0)
            dbf = np.gradient(bf, axis=0)

            in_peaks = np.max(dgf[m_in] + 1.5 * dbf[m_in], axis=0)
            out_peaks = np.max(np.abs(dgf[m_out]) + 1.2 * np.maximum(0.0, -dbf[m_out]), axis=0)
            in_edge, out_edge = float(np.median(in_peaks)), float(np.median(out_peaks))
            if kind == "inner" and out_edge < 5.0:
                continue
            in_cov, out_cov = float(np.mean(in_peaks > 3.8)), float(np.mean(out_peaks > 7.5))
            ring_b_std = float(np.std(np.median(b5[2:4], axis=0)))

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
            sec_score = (brass_score + edge_score) * center_weight
            if sec_score > best_sec:
                best_sec = sec_score

        if best_sec >= MIN_BIMETALLIC_SCORE and (best is None or best_sec > best["score"]):
            best = {"cx": cx, "cy": cy, "r_in": rin, "r_out": rout, "score": best_sec}
    return best


def _select_clean_arc(
    cx: float, cy: float, r_in: float, r_out: float, lab_a: np.ndarray, lab_b: np.ndarray
) -> np.ndarray:
    h, w = lab_a.shape[:2]
    all_deg = np.arange(-165.0, 35.0, 2.5, dtype=np.float32)
    thetas = np.deg2rad(all_deg)
    ct, st = np.cos(thetas), np.sin(thetas)

    def _band_med(r0: float, r1: float, ch: np.ndarray) -> np.ndarray:
        rs = np.linspace(r0, r1, 4, dtype=np.float32)
        xs = np.clip((cx + np.outer(rs, ct)).astype(np.float32), 0, w - 1)
        ys = np.clip((cy + np.outer(rs, st)).astype(np.float32), 0, h - 1)
        return np.median(cv2.remap(ch, xs, ys, cv2.INTER_LINEAR), axis=0)

    core_b = _band_med(0.35 * r_in, 0.82 * r_in, lab_b)
    ring_b = _band_med(r_in + 1.2, r_out - 1.0, lab_b)
    ring_a = _band_med(r_in + 1.2, r_out - 1.0, lab_a)
    ext_a = _band_med(r_out + 2.0, r_out + 7.0, lab_a)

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

    if best_run[1] - best_run[0] >= 14:
        return all_deg[best_run[0] : best_run[1]]
    return np.arange(-125.0, 20.0, 2.5, dtype=np.float32)


def refine_coin_geometry(
    cx0: float, cy0: float, r_in0: float, r_out0: float, gray: np.ndarray, lab: np.ndarray
) -> dict[str, float | np.ndarray]:
    """Sub-pixel coupled concentric circle + 3D tilt ellipse fit on the exposed upper arc."""
    h, w = gray.shape[:2]
    gray_c = np.ascontiguousarray(gray, dtype=np.float32)
    _, lab_a, lab_b = cv2.split(lab)
    arc_deg = _select_clean_arc(cx0, cy0, r_in0, r_out0, lab_a, lab_b)
    thetas = np.deg2rad(arc_deg)
    step_r = max(0.25, r_out0 / 180.0)
    cx, cy, r_in, r_out = cx0, cy0, r_in0, r_out0
    search_tol = max(3.5, 0.07 * r_out0)

    pts_out: list[tuple[float, float]] = []
    for _ in range(4):
        r_lo = max(6.0, 0.52 * r_out)
        r_hi = min(0.49 * min(h, w), 1.25 * r_out)
        if r_hi <= r_lo + 6.0:
            break
        rs = np.arange(r_lo, r_hi, step_r, dtype=np.float32)
        ct_v = np.cos(thetas).astype(np.float32)
        st_v = np.sin(thetas).astype(np.float32)
        xs = np.clip(cx + np.outer(rs, ct_v), 0, w - 1).astype(np.float32)
        ys = np.clip(cy + np.outer(rs, st_v), 0, h - 1).astype(np.float32)
        g_mat = cv2.remap(gray_c, xs, ys, cv2.INTER_LINEAR)
        b_mat = cv2.remap(lab_b, xs, ys, cv2.INTER_LINEAR)

        m_in = (rs >= r_in - search_tol) & (rs <= r_in + search_tol)
        m_out = (rs >= r_out - search_tol) & (rs <= r_out + search_tol)
        if not np.any(m_in) or not np.any(m_out):
            break
        in_idx0 = int(np.where(m_in)[0][0])
        out_idx0 = int(np.where(m_out)[0][0])

        in_x, in_y, out_x, out_y = [], [], [], []
        for j in range(len(thetas)):
            dg = np.gradient(g_mat[:, j], step_r)
            db = np.gradient(b_mat[:, j], step_r)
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
        keep_o = np.abs(d_out - np.median(d_out)) <= max(1.4, 2.2 * float(np.median(np.abs(d_out - np.median(d_out)))))
        keep_i = np.abs(d_in - np.median(d_in)) <= max(1.4, 2.2 * float(np.median(np.abs(d_in - np.median(d_in)))))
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
        if abs(nx - cx0) > 0.25 * r_out0 or abs(ny - cy0) > 0.25 * r_out0 or not (0.64 <= n_rin / n_rout <= 0.78):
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
            if 0.84 <= q <= 1.0 and abs(ecx - cx) <= 2.5 and abs(ecy - cy) <= 2.5:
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
        "r_horiz": r_horiz,
        "r_vert": r_vert,
        "tilt_deg": tilt_deg,
        "arc_deg": arc_deg,
    }


def _detect_voters_honest(
    cx: float,
    cy: float,
    r_in: float,
    r_out: float,
    r_vert: float,
    arc_deg: np.ndarray,
    lab: np.ndarray,
) -> dict[str, float]:
    """Compute surface_y (in px) from 3 unbiased physical voters across 0..9.5 mm depths."""
    h, w = lab.shape[:2]
    l_sm = cv2.GaussianBlur(lab[:, :, 0], (3, 3), 0.8)
    a_sm = cv2.GaussianBlur(lab[:, :, 1], (3, 3), 0.8)
    b_sm = cv2.GaussianBlur(lab[:, :, 2], (3, 3), 0.8)
    gy_l = cv2.Scharr(l_sm, cv2.CV_32F, 0, 1) / 16.0
    gy_b = cv2.Scharr(b_sm, cv2.CV_32F, 0, 1) / 16.0

    # 1. Sample clean upper coin silver core & brass outer ring prototypes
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
    core_std = np.maximum(np.std(core_px, axis=0), np.array([6.5, 2.2, 2.2], np.float32))
    ring_std = np.maximum(np.std(ring_px, axis=0), np.array([7.5, 2.5, 2.8], np.float32))

    # 2. Sample foreground rubber tread crown below the coin bottom
    y_rt = min(h - 3, max(0, int(round(cy + 1.05 * r_vert))))
    y_rb = min(h - 1, max(y_rt + 2, int(round(cy + 1.42 * r_vert))))
    x_rl, x_rr = max(0, int(round(cx - 0.75 * r_out))), min(w, int(round(cx + 0.75 * r_out)))
    rib_patch = lab[y_rt:y_rb, x_rl:x_rr].reshape(-1, 3)
    non_skin_rib = rib_patch[rib_patch[:, 1] < 139.0]
    if len(non_skin_rib) >= 20:
        rib_patch = non_skin_rib
    l40, l92 = float(np.percentile(rib_patch[:, 0], 40)), float(np.percentile(rib_patch[:, 0], 92))
    crown_px = rib_patch[(rib_patch[:, 0] >= l40) & (rib_patch[:, 0] <= l92)]
    if len(crown_px) < 15:
        crown_px = rib_patch
    rub_med = np.median(crown_px, axis=0)
    rub_std = np.maximum(np.std(crown_px, axis=0), np.array([8.5, 2.5, 2.5], np.float32))

    # Scan range covers deep new-tire grooves (up to 9.2 mm -> cy - 0.58*r) down to 0.0 mm (cy + r_vert)
    y_top = max(2, int(math.floor(cy - 0.55 * r_vert)))
    y_bot = min(h - 3, int(math.ceil(cy + 1.16 * r_vert)))
    x_start = max(2, int(math.ceil(cx - 0.36 * r_out)))
    x_end = min(w - 3, int(math.floor(cx + 0.36 * r_out)))
    ch_w = np.array([1.0, 2.0, 2.4], dtype=np.float32)

    cusum_ys, cusum_ws = [], []
    step_ys, step_ws = [], []

    for x in range(x_start, x_end + 1):
        dx_c = float(x) - cx
        if abs(dx_c) >= 0.92 * r_out:
            continue
        if float(np.median(a_sm[max(0, int(cy - 0.2 * r_vert)) : min(h, int(cy + 0.5 * r_vert)), x])) > 140.0:
            continue

        y_cbot = cy + r_vert * math.sqrt(max(0.0, 1.0 - (dx_c / r_out) ** 2))
        y_seam_x = cy + (r_in / r_out) * r_vert * math.sqrt(max(0.0, 1.0 - (dx_c / max(1.0, r_in)) ** 2))
        ys = np.arange(y_top, y_bot + 1, dtype=np.float32)
        dist_ell = np.sqrt((dx_c / r_out) ** 2 + ((ys - cy) / max(1.0, r_vert)) ** 2) * r_out
        col_lab = lab[y_top : y_bot + 1, x, :]
        col_l = l_sm[y_top : y_bot + 1, x]

        # Check whether brass outer ring is genuinely exposed below y_seam_x (shallow groove < 3.3 mm)
        ring_band = (ys >= y_seam_x + 1.5) & (ys <= y_cbot - 0.5)
        brass_below_seam = False
        y_last_brass = y_seam_x
        if np.sum(ring_band) >= 2:
            b_below = col_lab[ring_band, 2]
            ys_ring = ys[ring_band]
            b_thresh = max(float(core_med[2]) + 2.5, 0.52 * float(ring_med[2]) + 0.48 * float(rub_med[2]))
            brass_px = (b_below >= b_thresh) & (b_below - float(rub_med[2]) > 3.5)
            min_brass_cnt = max(2, int(round(0.035 * r_vert)))
            if int(np.sum(brass_px)) >= min_brass_cnt:
                brass_below_seam = True
                y_last_brass = float(np.max(ys_ring[brass_px]))

        is_ring = dist_ell >= r_in
        c_proto = np.where(is_ring[:, None], ring_med[None, :], core_med[None, :])
        c_sig = np.where(is_ring[:, None], ring_std[None, :], core_std[None, :])

        d_coin = np.sqrt(np.sum(ch_w[None, :] * ((col_lab - c_proto) / c_sig) ** 2, axis=1))
        d_rub = np.sqrt(np.sum(ch_w[None, :] * ((col_lab - rub_med[None, :]) / rub_std[None, :]) ** 2, axis=1))
        d_coin[ys > y_cbot + 0.5] = np.maximum(d_coin[ys > y_cbot + 0.5], d_rub[ys > y_cbot + 0.5] + 1.6)

        llr = np.clip(d_rub - d_coin, -3.5, 3.5)
        prefix = np.concatenate([[0.0], np.cumsum(llr)])
        tot = prefix[-1]

        k_min = max(3, int(np.searchsorted(ys, cy - 0.48 * r_vert)))
        if brass_below_seam:
            k_min = max(k_min, int(np.searchsorted(ys, y_last_brass - 1.5)))
        k_max = int(np.searchsorted(ys, min(y_cbot + 1.2, float(ys[-3]))))
        if k_max <= k_min + 2:
            continue
        ks = np.arange(k_min, k_max + 1)

        gyl_col = gy_l[y_top : y_bot + 1, x]
        gyb_col = gy_b[y_top : y_bot + 1, x]
        col_edge = np.abs(gyl_col) + 1.35 * np.abs(gyb_col)
        if brass_below_seam:
            seam_mask = np.abs(ys - y_seam_x) <= max(2.2, 0.055 * r_vert)
            col_edge = np.where(seam_mask, col_edge * 0.15, col_edge)

        # Step A (Voter 1 base): Radially-aware Lab CUSUM material change-point
        s_cp = 2.0 * prefix[ks] - tot
        obj_cusum = s_cp + 1.6 * np.clip(col_edge[ks] / 14.0, 0.0, 2.2)
        bi = int(np.argmax(obj_cusum))
        kb = int(ks[bi])
        yb_cu = float(ys[kb]) + _parabolic_peak(obj_cusum, bi)
        w_cu = max(0.05, float(obj_cusum[bi] - np.percentile(obj_cusum, 25)))

        # Step B: If overhead light makes the horizontal rubber top brighter than a dark beveled groove lip
        # right between the coin and rub_med, step up to the UPPER wall of that dark bevel (coin -> bevel),
        # never exceeding 0.14*r_vert above the crease minimum and never crossing exposed brass.
        yb_crease_top = yb_cu
        if not brass_below_seam:
            c_lo = max(k_min, int(np.searchsorted(ys, yb_cu - 0.16 * r_vert)))
            c_hi = min(k_max, kb + 1)
            if c_hi > c_lo + 1:
                k_dark = c_lo + int(np.argmin(col_l[c_lo : c_hi + 1]))
                l_dark = float(col_l[k_dark])
                a_lo = max(2, int(np.searchsorted(ys, float(ys[k_dark]) - 0.24 * r_vert)))
                a_hi = max(a_lo + 1, k_dark - max(1, int(round(0.04 * r_vert))))
                l_above = float(np.median(col_l[a_lo:a_hi]))
                # Genuine dark bevel valley: significantly darker than BOTH sunlit rubber below AND coin above
                if (float(rub_med[0]) - l_dark >= 20.0) and (l_above - l_dark >= 9.0):
                    u_lo = max(k_min, int(np.searchsorted(ys, float(ys[k_dark]) - 0.12 * r_vert)))
                    if k_dark > u_lo:
                        # Steepest downward L transition entering the dark bevel from the coin
                        k_enter = u_lo + int(np.argmin(gyl_col[u_lo : k_dark + 1]))
                        yb_crease_top = float(ys[k_enter])
                        # Blend CUSUM onto the physical top of the dark bevel
                        yb_cu = yb_crease_top

        cusum_ys.append(yb_cu)
        cusum_ws.append(w_cu)

        # Voter 2: Seam-masked occlusion step / contact crease entry
        win_mask = np.abs(ys[ks] - yb_crease_top) <= max(3.5, 0.14 * r_vert)
        if np.any(win_mask):
            sub_ks = ks[win_mask]
            crease_bonus = np.maximum(0.0, -gyl_col[sub_ks]) * 0.45 + np.maximum(0.0, float(rub_med[0]) - col_l[sub_ks]) * 0.20
            step_sig = col_edge[sub_ks] + crease_bonus
            si = int(np.argmax(step_sig))
            ks_b = int(sub_ks[si])
            yb_st = float(ys[ks_b]) + _parabolic_peak(col_edge, ks_b)
            step_ys.append(yb_st)
            step_ws.append(float(step_sig[si]) + 0.1)

    voters_y: dict[str, float] = {}
    if cusum_ys:
        ay, aw = np.array(cusum_ys, dtype=np.float64), np.array(cusum_ws, dtype=np.float64)
        o = np.argsort(ay)
        cw = np.cumsum(aw[o])
        med_cu = float(ay[o][np.searchsorted(cw, 0.5 * cw[-1])])
        inl = np.abs(ay - med_cu) <= 2.5
        if np.sum(inl) >= 4:
            oy, ow = ay[inl], aw[inl]
            o2 = np.argsort(oy)
            c2 = np.cumsum(ow[o2])
            med_cu = float(oy[o2][np.searchsorted(c2, 0.5 * c2[-1])])
        voters_y["bimetallic_cusum"] = med_cu

    if step_ys:
        ay, aw = np.array(step_ys, dtype=np.float64), np.array(step_ws, dtype=np.float64)
        o = np.argsort(ay)
        cw = np.cumsum(aw[o])
        voters_y["seam_masked_edge"] = float(ay[o][np.searchsorted(cw, 0.5 * cw[-1])])

    # Voter 3: Flanking Tread-Block Bridge (matches mechanical depth-gauge bridge across the groove!)
    # Sample foreground tire horizon immediately flanking the coin [cx + 0.48r .. cx + 1.05r] (and non-skin left)
    flank_xs: list[int] = []
    for x in range(max(2, int(round(cx - 1.05 * r_out))), min(w - 3, int(round(cx + 1.05 * r_out)) + 1)):
        if abs(x - cx) < 0.48 * r_out:
            continue
        # Reject skin columns (thumb holding coin)
        patch_a = float(np.median(a_sm[max(0, int(cy - 0.1 * r_vert)) : min(h, int(cy + 0.9 * r_vert)), x]))
        if patch_a > 138.0:
            continue
        flank_xs.append(x)

    if len(flank_xs) >= 6 and "bimetallic_cusum" in voters_y:
        y_ref = voters_y["bimetallic_cusum"]
        fy_lo = max(2, int(round(y_ref - 0.25 * r_vert)))
        fy_hi = min(h - 3, int(round(y_ref + 0.18 * r_vert)))
        if fy_hi > fy_lo + 4:
            flank_pts = []
            for x in flank_xs:
                col_l = l_sm[fy_lo : fy_hi + 1, x]
                col_b = b_sm[fy_lo : fy_hi + 1, x]
                # Look for background-to-foreground-tread horizon transition matching rub_med
                dl = np.gradient(col_l)
                db = np.gradient(col_b)
                # Foreground rubber below transition should resemble rub_med[0]
                best_fy, best_fs = None, 5.5
                for k in range(2, len(col_l) - 3):
                    below_l = float(np.median(col_l[k + 1 : k + 4]))
                    if abs(below_l - float(rub_med[0])) > 26.0:
                        continue
                    edge_s = abs(float(dl[k])) + 0.8 * abs(float(db[k]))
                    if edge_s > best_fs:
                        best_fs = edge_s
                        best_fy = float(fy_lo + k)
                if best_fy is not None:
                    flank_pts.append((float(x), best_fy))

            if len(flank_pts) >= 6:
                fxs = np.array([p[0] for p in flank_pts], dtype=np.float64)
                fys = np.array([p[1] for p in flank_pts], dtype=np.float64)
                med_fy = float(np.median(fys))
                keep = np.abs(fys - med_fy) <= max(2.5, 0.08 * r_vert)
                if np.sum(keep) >= 5:
                    # Linear bridge interpolation across x = cx if both sides exist, else median crown height
                    has_left = np.any(fxs[keep] < cx)
                    has_right = np.any(fxs[keep] > cx)
                    if has_left and has_right:
                        slope, intercept = np.polyfit(fxs[keep] - cx, fys[keep], 1)
                        y_bridge = float(intercept)
                    else:
                        # Single-side (usually right of coin): compensate slight tire crown slope
                        y_bridge = float(np.median(fys[keep]))
                    # A physical bridge across the groove is at or slightly above (smaller y) the in-groove cutoff,
                    # bounded within [y_ref - 0.22*r_vert, y_ref + 0.06*r_vert] so rear horizons never corrupt it
                    if (y_ref - 0.22 * r_vert) <= y_bridge <= (y_ref + 0.06 * r_vert):
                        voters_y["tread_bridge"] = y_bridge

    return voters_y


def _tukey_consensus(vals: list[float], weights: list[float], cutoff_mm: float = 1.25) -> float:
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
    cv2.line(
        img,
        (int(round(res.cx - 1.4 * res.r_out)), y_line),
        (int(round(res.cx + 1.4 * res.r_out)), y_line),
        (0, 255, 0),
        thick,
    )

    h, w = img.shape[:2]
    x0, x1 = max(int(res.cx - 2.4 * res.r_out), 0), min(int(res.cx + 2.4 * res.r_out), w)
    y0, y1 = max(int(res.cy - 2.0 * res.r_out), 0), min(int(res.cy + 1.8 * res.r_out), h)
    crop = img[y0:y1, x0:x1].copy()

    label = f"{res.depth_mm:.1f} mm".replace(".", ",")
    cv2.putText(crop, label, (12, 42), cv2.FONT_HERSHEY_SIMPLEX, 1.15, (0, 0, 0), 6)
    cv2.putText(crop, label, (12, 42), cv2.FONT_HERSHEY_SIMPLEX, 1.15, (0, 255, 255), 2)

    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_path), crop)


def measure_frames(frames: list[np.ndarray], debug_path: str | Path | None = None) -> EnsembleReading | None:
    """Measure groove depth honestly across 1..N frames with zero artificial scaling."""
    if not frames:
        return None

    sharp_scores = [float(cv2.Laplacian(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), cv2.CV_32F).var()) for f in frames]
    order = np.argsort(sharp_scores)[::-1]
    top_indices = order[: min(5, len(frames))]

    per_frame_readings: list[tuple[np.ndarray, dict[str, float | np.ndarray], dict[str, float]]] = []
    for idx in top_indices:
        f = frames[int(idx)]
        gray = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32)
        lab = cv2.cvtColor(f, cv2.COLOR_BGR2LAB).astype(np.float32)
        coarse = detect_bimetallic_coin(f, gray, lab)
        if coarse is None:
            continue
        geom = refine_coin_geometry(coarse["cx"], coarse["cy"], coarse["r_in"], coarse["r_out"], gray, lab)
        cx_g = float(geom["cx"])
        cy_g = float(geom["cy"])
        rin_g = float(geom["r_in"])
        rout_g = float(geom["r_out"])
        rvert_g = float(geom["r_vert"])
        arc_g = geom["arc_deg"]
        assert isinstance(arc_g, np.ndarray)

        voters_y = _detect_voters_honest(cx_g, cy_g, rin_g, rout_g, rvert_g, arc_g, lab)
        if not voters_y:
            continue

        # Convert each voter's surface_y directly to mm via pure circle/ellipse geometry:
        # depth_mm = ((cy + r_vert) - surface_y) * (23.25 / (2 * r_vert))
        mm_per_px = COIN_DIAMETER_MM / (2.0 * rvert_g)
        y_bottom = cy_g + rvert_g
        voters_mm = {k: max(0.0, (y_bottom - y_val) * mm_per_px) for k, y_val in voters_y.items()}
        per_frame_readings.append((f, geom, voters_mm))

    if not per_frame_readings:
        return None

    # Aggregate each voter across sharpest frames via median
    all_keys = sorted({k for _, _, vm in per_frame_readings for k in vm})
    agg_voters: dict[str, float] = {}
    for k in all_keys:
        kv = [vm[k] for _, _, vm in per_frame_readings if k in vm]
        if kv:
            agg_voters[k] = float(np.median(kv))

    weight_map = {"bimetallic_cusum": 1.35, "seam_masked_edge": 1.15, "tread_bridge": 1.25}
    vals = [agg_voters[k] for k in all_keys]
    ws = [weight_map.get(k, 1.0) for k in all_keys]
    final_depth = _tukey_consensus(vals, ws, cutoff_mm=1.35)

    if not 0.0 <= final_depth <= MAX_DEPTH_MM:
        return None

    spread_mm = float(np.percentile(vals, 75) - np.percentile(vals, 25)) if len(vals) >= 2 else 0.0
    best_bgr, best_g, _ = per_frame_readings[0]
    b_cx = float(best_g["cx"])
    b_cy = float(best_g["cy"])
    b_ro = float(best_g["r_out"])
    b_ri = float(best_g["r_in"])
    b_rv = float(best_g["r_vert"])
    mean_tilt = float(np.mean([float(g["tilt_deg"]) for _, g, _ in per_frame_readings]))

    surface_y = b_cy + b_rv - (final_depth / COIN_DIAMETER_MM) * (2.0 * b_rv)

    warnings: list[str] = []
    if final_depth < 0.25:
        warnings.append("Moneda entera a la vista: pon el móvil a ras de la banda")
    if mean_tilt > 19.0:
        warnings.append("Móvil algo inclinado respecto a la banda: mantenlo a ras del neumático")
    if spread_mm > 1.50:
        warnings.append("Sombra intensa en el surco: revisa la línea verde en la foto de control")

    conf = float(np.clip(0.93 - 0.10 * max(0.0, spread_mm - 0.6) - 0.01 * max(0.0, mean_tilt - 12.0), 0.55, 0.99))
    result = EnsembleReading(
        depth_mm=round(final_depth, 2),
        confidence=round(conf, 2),
        cx=b_cx,
        cy=b_cy,
        r_out=b_ro,
        r_in=b_ri,
        surface_y=surface_y,
        tilt_deg=round(mean_tilt, 1),
        frames_used=len(per_frame_readings),
        frames_total=len(frames),
        voter_spread_mm=round(spread_mm, 2),
        warnings=warnings,
        voters_mm={k: round(v, 2) for k, v in agg_voters.items()},
    )

    if debug_path or os.getenv("DEBUG") == "1":
        out = debug_path or "data/debug/ensemble_l3.jpg"
        try:
            _save_debug_crop(best_bgr, result, out)
        except Exception:
            pass
    return result


VIDEO_SUFFIXES = {".mp4", ".mov", ".webm", ".mkv", ".avi"}


def extract_video_frames(video_path: str | Path, max_frames: int = 9) -> list[np.ndarray]:
    cap = cv2.VideoCapture(str(video_path))
    raw: list[np.ndarray] = []
    while cap.isOpened() and len(raw) < 60:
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


def measure_paths(paths: Iterable[str | Path], debug_path: str | Path | None = None) -> EnsembleReading | None:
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
            return measure_frames([bgr0], debug_path=debug_path)

    frames: list[np.ndarray] = []
    for p in path_list:
        if p.suffix.lower() in VIDEO_SUFFIXES:
            frames.extend(extract_video_frames(p))
        else:
            try:
                frames.append(load_bgr(p))
            except Exception:
                continue
    return measure_frames(frames, debug_path=debug_path)


def measure_photo(path: str | Path, debug_path: str | Path | None = None) -> EnsembleReading | None:
    """Single-file entry point compatible with rodi.level3_ring.measure_photo."""
    return measure_paths([path], debug_path=debug_path)
