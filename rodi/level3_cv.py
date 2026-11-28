"""Classical CV for tread depth with a 1 euro coin as the scale reference.

Protocol (see PROTOCOL.md): a euro coin (1 EUR by default, set COIN=50c etc. in .env) is pushed edge-first into a groove, face to the camera,
and the photo is taken from the side at tread level. The rib in front of the coin hides the
part of the coin that is inside the groove, so:

    visible height = coin diameter - groove depth
    depth_mm = D * (1 - visible_px / (2 * r_px))

r_px comes from fitting a circle to the visible top arc, so the scale is measured in every photo.
"""
import os
from dataclasses import dataclass

import cv2
import numpy as np

# Euro coin diameters in mm. Choose with COIN in .env (default 1eur).
COIN_DIAMETERS_MM = {"2eur": 25.75, "1eur": 23.25, "50c": 24.25, "20c": 22.25, "10c": 19.75}
COIN = os.getenv("COIN", "1eur").lower()
COIN_D_MM = COIN_DIAMETERS_MM.get(COIN, 23.25)
MIN_R_PX = 15


@dataclass
class CoinReading:
    cx: float
    cy: float
    r: float
    surface_y: float
    depth_mm: float
    fit_error: float  # mean px distance of the arc points to the fitted circle, relative to r

    @property
    def confidence(self) -> float:
        return float(max(0.0, min(1.0, 1.0 - self.fit_error * 10)))


def fit_circle(xs: np.ndarray, ys: np.ndarray) -> tuple[float, float, float, float]:
    """Kasa least-squares circle fit. Returns cx, cy, r, mean relative residual."""
    a = np.column_stack([xs, ys, np.ones_like(xs)])
    b = xs**2 + ys**2
    c, *_ = np.linalg.lstsq(a, b, rcond=None)
    cx, cy = c[0] / 2, c[1] / 2
    r = float(np.sqrt(max(c[2] + cx**2 + cy**2, 1e-9)))
    resid = float(np.mean(np.abs(np.hypot(xs - cx, ys - cy) - r)) / r)
    return float(cx), float(cy), r, resid


def metal_mask(bgr: np.ndarray) -> np.ndarray:
    """Gold ring (yellow, saturated) + silver centre (bright, low saturation)."""
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    gold = cv2.inRange(hsv, (10, 50, 80), (40, 255, 255))
    silver = cv2.inRange(hsv, (0, 0, 120), (180, 60, 255))
    mask = cv2.bitwise_or(gold, silver)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, k)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k, iterations=2)
    return mask, gold


def _boundaries(blob: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    cols = np.where(blob.any(axis=0))[0]
    # pixel edges, not pixel centres: the coin outline sits half a pixel outside the first/last mask pixel
    tops = np.array([np.argmax(blob[:, x]) for x in cols], dtype=float) - 0.5
    bottoms = np.array([blob.shape[0] - 1 - np.argmax(blob[::-1, x]) for x in cols], dtype=float) + 0.5
    return cols.astype(float), tops, bottoms


def find_coins(bgr: np.ndarray, max_coins: int = 3, coin_d_mm: float | None = None) -> list[CoinReading]:
    coin_d_mm = coin_d_mm or COIN_D_MM
    mask, gold = metal_mask(bgr)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
    h, w = mask.shape
    readings = []
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if bw < 2 * MIN_R_PX or area < 300 or bw > 0.9 * w:
            continue
        blob = labels == i
        if (gold[blob] > 0).mean() < 0.1:  # must contain some gold ring
            continue
        cols, tops, bottoms = _boundaries(blob)
        mid = (cols > x + 0.3 * bw) & (cols < x + 0.7 * bw)
        if mid.sum() < 5:
            continue
        surface_y = float(np.median(bottoms[mid]))
        # Fit the circle on the whole visible outline above the rubber line (top + both sides):
        # a longer arc pins the radius far better than the top alone
        contours, _ = cv2.findContours(blob.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        pts = max(contours, key=len)[:, 0, :].astype(float)
        pts = pts[pts[:, 1] < surface_y - 3]
        if len(pts) < 20:
            continue
        cx, cy, r, err = fit_circle(pts[:, 0], pts[:, 1])
        r += 0.5  # contour runs through boundary pixel centres, half a pixel inside the edge
        if r < MIN_R_PX or err > 0.08 or abs(2 * r - bw) > 0.6 * bw:
            continue
        # If the bottom also follows the circle, the coin is fully visible (not inserted)
        bottom_on_circle = np.mean(np.abs(np.hypot(cols[mid] - cx, bottoms[mid] - cy) - r)) / r < 0.03
        visible = surface_y - (cy - r)
        depth = 0.0 if bottom_on_circle else coin_d_mm * (1 - visible / (2 * r))
        readings.append(CoinReading(cx, cy, r, surface_y, float(np.clip(depth, 0, coin_d_mm)), err))
    readings.sort(key=lambda c: -c.r)
    readings = readings[:max_coins]
    readings.sort(key=lambda c: c.cx)  # left to right = inner, centre, outer (protocol)
    return readings


def _refine_circle(gx, gy, cx, cy, r, w, h):
    """Snap to the coin outline: strongest radial gradient along the upper half and the sides."""
    for _ in range(2):
        xs, ys = [], []
        for a in np.radians(np.arange(-175, -4, 2)):
            ca, sa = np.cos(a), np.sin(a)
            best, bv = None, 0.0
            for rr in np.arange(0.85 * r, 1.15 * r, 0.5):
                x, y = int(round(cx + rr * ca)), int(round(cy + rr * sa))
                if 0 <= x < w and 0 <= y < h:
                    v = abs(gx[y, x] * ca + gy[y, x] * sa)
                    if v > bv:
                        bv, best = v, (cx + rr * ca, cy + rr * sa)
            if best and bv > 20:
                xs.append(best[0])
                ys.append(best[1])
        if len(xs) < 20:
            return None
        cx, cy, r, err = fit_circle(np.array(xs), np.array(ys))
    return cx, cy, r, err


def _rubber_line(bgr, cx, cy, r):
    """Where the coin disappears behind the rubber: per column, the first run of rubber-coloured pixels."""
    h, w = bgr.shape[:2]
    lab = cv2.cvtColor(cv2.GaussianBlur(bgr, (0, 0), 1.5), cv2.COLOR_BGR2LAB).astype(np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot(xx - cx, yy - cy)
    upper = yy < cy
    coin_means = [lab[m].mean(0) for m in ((d > 0.8 * r) & (d < 0.93 * r) & upper, (d < 0.55 * r) & upper) if m.any()]
    rub = (yy > cy + 1.1 * r) & (yy < cy + 1.35 * r) & (abs(xx - cx) < 0.5 * r)
    if not rub.any() or not coin_means:
        return None, None
    rubber = lab[rub].mean(0)

    def is_rubber(p):
        return np.linalg.norm(p - rubber) < min(np.linalg.norm(p - m) for m in coin_means)

    surf = []
    y0, y1 = int(cy + 0.2 * r), min(h - 1, int(cy + 1.1 * r))
    for x in range(max(0, int(cx - 0.45 * r)), min(w, int(cx + 0.45 * r)), 3):
        col = lab[:, x]
        found = y1
        for y in range(y0, y1):
            if is_rubber(col[y]) and all(is_rubber(col[k]) for k in range(y, min(y + 6, y1))):
                found = y
                break
        surf.append(found)
    return float(np.median(surf)), float(np.std(surf))


def find_coin_shape(bgr: np.ndarray, coin_d_mm: float | None = None) -> list[CoinReading]:
    """Real photos: find the coin by its round outline (Hough + gradient refinement), not its colour."""
    coin_d_mm = coin_d_mm or COIN_D_MM
    h, w = bgr.shape[:2]
    gray = cv2.GaussianBlur(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY), (0, 0), 2)
    circles = None
    for p2 in (60, 45, 35, 28):
        circles = cv2.HoughCircles(gray, cv2.HOUGH_GRADIENT, 1.2, minDist=w // 4, param1=100, param2=p2,
                                   minRadius=int(0.05 * w), maxRadius=int(0.35 * w))
        if circles is not None:
            break
    if circles is None:
        return []
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    out = []
    for cx0, cy0, r0 in circles[0][:3]:
        fit = _refine_circle(gx, gy, float(cx0), float(cy0), float(r0), w, h)
        if fit is None:
            continue
        cx, cy, r, err = fit
        surface_y, spread = _rubber_line(bgr, cx, cy, r)
        if surface_y is None or err > 0.05:
            continue
        visible = surface_y - (cy - r)
        depth = float(np.clip(coin_d_mm * (1 - visible / (2 * r)), 0, coin_d_mm))
        # blend fit quality and how straight the rubber line is into the error term
        out.append(CoinReading(cx, cy, r, surface_y, depth, err + 0.1 * (spread or 0) / r))
    out.sort(key=lambda c: c.cx)
    return out


def draw_debug(bgr: np.ndarray, coins: list[CoinReading], path: str) -> None:
    out = bgr.copy()
    for c in coins:
        cv2.circle(out, (int(c.cx), int(c.cy)), int(c.r), (0, 0, 255), 2)
        cv2.line(out, (int(c.cx - c.r), int(c.surface_y)), (int(c.cx + c.r), int(c.surface_y)), (255, 0, 0), 2)
        cv2.putText(out, f"{c.depth_mm:.1f}mm", (int(c.cx - c.r), int(c.cy - c.r) - 8),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    cv2.imwrite(path, out)


def read_image(path: str, max_side: int = 1600) -> np.ndarray:
    from rodi.vlm import load_image

    rgb = np.array(load_image(path, max_side=max_side))
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
