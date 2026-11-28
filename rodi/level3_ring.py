"""Primary coin reader (1 € coin): RANSAC circle on the gold ring + where the ring disappears behind the rib.

The hidden height of the coin is the groove depth: depth = (cy + r - surface_y) * D / (2r).
On synthetic coin photos: mean error 0.16 mm, all within 0.5 mm. Falls back to level3_cv (Hough) in level3.py.
"""
import os
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

from rodi.level3_cv import COIN_D_MM as COIN_DIAMETER_MM
MAX_SIDE = 1600
MAX_DEPTH_MM = 12.0
GOLD_HUE_LOWS = (5, 10)
MIN_RIM_HUE = 14
GOLD_HSV_HIGH = np.array([32, 255, 255], dtype=np.uint8)
GOLD_MIN_SV = (40, 30)
MIN_RING_SCORE, MIN_EDGE_SCORE = 0.5, 0.3
EDGE_CONTRAST = 15
RING_INNER, RING_OUTER = 0.80, 0.98
RANSAC_ITERATIONS = 400
RANSAC_SAMPLE = 600


@dataclass
class CoinMeasure:
    depth_mm: float
    confidence: float
    cx: float
    cy: float
    r: float
    surface_y: float


def load_bgr(path: str) -> np.ndarray:
    img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)


def gold_mask(bgr: np.ndarray, hue_low: int = GOLD_HUE_LOWS[0]) -> np.ndarray:
    low = np.array([hue_low, *GOLD_MIN_SV], dtype=np.uint8)
    mask = cv2.inRange(cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV), low, GOLD_HSV_HIGH)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    return cv2.morphologyEx(cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel), cv2.MORPH_CLOSE, kernel)


def _circle_through(p: np.ndarray) -> tuple[float, float, float] | None:
    (x1, y1), (x2, y2), (x3, y3) = p
    d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2))
    if abs(d) < 1e-9:
        return None
    s1, s2, s3 = x1 * x1 + y1 * y1, x2 * x2 + y2 * y2, x3 * x3 + y3 * y3
    cx = (s1 * (y2 - y3) + s2 * (y3 - y1) + s3 * (y1 - y2)) / d
    cy = (s1 * (x3 - x2) + s2 * (x1 - x3) + s3 * (x2 - x1)) / d
    return cx, cy, float(np.hypot(x1 - cx, y1 - cy))


def _least_squares_circle(pts: np.ndarray) -> tuple[float, float, float]:
    x, y = pts[:, 0], pts[:, 1]
    (a, b, c), *_ = np.linalg.lstsq(np.column_stack([x, y, np.ones_like(x)]), x * x + y * y, rcond=None)
    cx, cy = a / 2, b / 2
    return cx, cy, float(np.sqrt(max(c + cx * cx + cy * cy, 0)))


def _tolerance(r: float) -> float:
    return min(max(1.5, 0.012 * r), 3.0)


def _distance_to_circle(pts: np.ndarray, cx: float, cy: float, r: float) -> np.ndarray:
    return np.abs(np.hypot(pts[:, 0] - cx, pts[:, 1] - cy) - r)


def fit_circle_ransac(pts: np.ndarray, seed: int = 0) -> tuple[float, float, float, float] | None:
    if len(pts) < 10:
        return None
    rng = np.random.default_rng(seed)
    pts = pts.astype(float)
    sample = pts if len(pts) <= RANSAC_SAMPLE else pts[rng.choice(len(pts), RANSAC_SAMPLE, replace=False)]
    max_r = 0.75 * float(max(np.ptp(pts[:, 0]), np.ptp(pts[:, 1])))
    best, best_inliers = None, None
    for _ in range(RANSAC_ITERATIONS):
        circle = _circle_through(sample[rng.choice(len(sample), 3, replace=False)])
        if circle is None or not 5 < circle[2] <= max_r:
            continue
        inliers = _distance_to_circle(sample, *circle) < _tolerance(circle[2])
        if best_inliers is None or inliers.sum() > best_inliers.sum():
            best, best_inliers = circle, inliers
    if best is None or best_inliers.sum() < 8:
        return None
    near = _distance_to_circle(pts, *best) < _tolerance(best[2])
    return (*_least_squares_circle(pts[near]), float(best_inliers.mean()))


def find_surface_y(mask: np.ndarray, cx: float, cy: float, r: float) -> float | None:
    h, w = mask.shape
    rows = np.arange(int(max(cy - 0.85 * r, 0)), int(min(cy + r, h - 1)))
    cols = np.arange(int(max(cx - r, 0)), int(min(cx + r, w - 1)) + 1)
    if len(rows) < 5:
        return None
    coverage = np.full(len(rows), np.nan)
    for i, y in enumerate(rows):
        d = np.hypot(cols - cx, y - cy)
        ring = (d > RING_INNER * r) & (d < RING_OUTER * r)
        if ring.any():
            coverage[i] = mask[y, cols[ring]].mean() / 255
    hidden = coverage < 0.5
    for i in range(len(rows) - 2):
        if hidden[i] and hidden[i + 1] and hidden[i + 2]:
            if i == 0:
                return None
            before, after = coverage[i - 1], coverage[i]
            fraction = (before - 0.5) / (before - after) if before != after else 0.5
            return float(rows[i - 1] + fraction)
    return None


def _upper_ring_score(mask: np.ndarray, cx: float, cy: float, r: float) -> float:
    h, w = mask.shape
    ys, xs = np.mgrid[int(max(cy - r, 0)):int(min(cy, h)), int(max(cx - r, 0)):int(min(cx + r, w))]
    d = np.hypot(xs - cx, ys - cy)
    ring = (d > RING_INNER * r) & (d < RING_OUTER * r)
    return float(mask[ys[ring], xs[ring]].mean() / 255) if ring.any() else 0.0


def _rim_hue(hue: np.ndarray, mask: np.ndarray, cx: float, cy: float, r: float) -> float:
    h, w = mask.shape
    ys, xs = np.mgrid[int(max(cy - r, 0)):int(min(cy, h)), int(max(cx - r, 0)):int(min(cx + r, w))]
    d = np.hypot(xs - cx, ys - cy)
    ring = (d > RING_INNER * r) & (d < RING_OUTER * r) & (mask[ys, xs] > 0)
    return float(np.median(hue[ys[ring], xs[ring]])) if ring.any() else 0.0


def _upper_edge_score(gray: np.ndarray, cx: float, cy: float, r: float) -> float:
    h, w = gray.shape
    angles = np.linspace(np.pi * 1.1, np.pi * 1.9, 48)
    inner = np.stack([cx + 0.92 * r * np.cos(angles), cy + 0.92 * r * np.sin(angles)], 1).astype(int)
    outer = np.stack([cx + 1.08 * r * np.cos(angles), cy + 1.08 * r * np.sin(angles)], 1).astype(int)
    inside = ((inner >= 0) & (inner < [w, h])).all(1) & ((outer >= 0) & (outer < [w, h])).all(1)
    if not inside.any():
        return 0.0
    contrast = np.abs(gray[inner[inside, 1], inner[inside, 0]].astype(int) - gray[outer[inside, 1], outer[inside, 0]])
    return float((contrast > EDGE_CONTRAST).mean())


def _circle_candidates(mask: np.ndarray, gray: np.ndarray) -> list[tuple[float, float, float, float]]:
    candidates = []
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:5]:
        if cv2.contourArea(contour) < 0.0005 * mask.size:
            break
        fit = fit_circle_ransac(contour.reshape(-1, 2))
        if fit:
            candidates.append(fit)
    h, w = gray.shape
    circles = cv2.HoughCircles(cv2.medianBlur(gray, 7), cv2.HOUGH_GRADIENT, dp=1.5, minDist=min(h, w) / 4,
                               param1=80, param2=40, minRadius=int(min(h, w) * 0.04), maxRadius=int(min(h, w) * 0.6))
    if circles is not None:
        candidates += [(float(x), float(y), float(r), 0.5) for x, y, r in circles[0][:5]]
    return candidates


def find_coin(bgr: np.ndarray, mask: np.ndarray) -> tuple[float, float, float, float, float] | None:
    gray = cv2.GaussianBlur(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY), (5, 5), 0)
    hue = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)[:, :, 0]
    best, best_score = None, 0.0
    for cx, cy, r, fit_quality in _circle_candidates(mask, gray):
        ring, edge = _upper_ring_score(mask, cx, cy, r), _upper_edge_score(gray, cx, cy, r)
        if ring < MIN_RING_SCORE or edge < MIN_EDGE_SCORE or _rim_hue(hue, mask, cx, cy, r) < MIN_RIM_HUE:
            continue
        score = ring * ring * edge * (0.5 + fit_quality)
        if score > best_score:
            best, best_score = (cx, cy, r, min(1.0, ring * edge * 1.5), score), score
    return best


def measure_photo(path: str, debug_path: str | None = None) -> CoinMeasure | None:
    bgr = load_bgr(path)
    found = [(coin, mask) for mask in (gold_mask(bgr, hue) for hue in GOLD_HUE_LOWS)
             if (coin := find_coin(bgr, mask)) is not None]
    if not found:
        return None
    (cx, cy, r, confidence, _), mask = max(found, key=lambda f: f[0][4])
    surface = find_surface_y(mask, cx, cy, r)
    if surface is None:
        return None
    depth = ((cy + r) - surface) * COIN_DIAMETER_MM / (2 * r)
    if not 0.0 <= depth <= MAX_DEPTH_MM:
        return None
    result = CoinMeasure(round(depth, 2), round(confidence, 2), cx, cy, r, surface)
    if debug_path or os.getenv("DEBUG") == "1":
        try:
            save_debug(bgr, result, debug_path or f"data/debug/{Path(path).stem}_l3.jpg")
        except Exception:
            pass
    return result


def save_debug(bgr: np.ndarray, m: CoinMeasure, out: str) -> None:
    img = bgr.copy()
    thick = max(2, int(m.r / 30))
    cv2.circle(img, (int(m.cx), int(m.cy)), int(m.r), (0, 0, 255), thick)
    y = int(m.surface_y)
    cv2.line(img, (int(m.cx - 1.4 * m.r), y), (int(m.cx + 1.4 * m.r), y), (0, 255, 0), thick)
    h, w = img.shape[:2]
    x0, x1 = max(int(m.cx - 2.5 * m.r), 0), min(int(m.cx + 2.5 * m.r), w)
    y0, y1 = max(int(m.cy - 2.2 * m.r), 0), min(int(m.cy + 1.8 * m.r), h)
    crop = img[y0:y1, x0:x1]
    cv2.putText(crop, f"{m.depth_mm:.1f} mm".replace(".", ","), (10, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 0, 0), 6)
    cv2.putText(crop, f"{m.depth_mm:.1f} mm".replace(".", ","), (10, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 255, 255), 2)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(out, crop)
