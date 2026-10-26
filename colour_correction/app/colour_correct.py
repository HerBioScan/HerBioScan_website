"""
Colour correction using a 24-patch reference card.

Supports multiple physical card models via CARD_PROFILES (see below) --
currently the X-Rite ColorChecker Classic 24 (seen on the Kew test image),
with a placeholder for the QPcard once its reference sheet is available.
Which profile applies to a given photo is NOT auto-detected (the YOLO
model only recognises a generic "colorcard" class) -- pass it explicitly.

Pipeline:
  1. Detect the card in the photo (YOLOv5 'colorcard' class) and refine
     its bounding box.
  2. Sample the 24 patches on a grid within that box.
  3. Automatically resolve the card's physical rotation/orientation in
     the photo by testing all valid grid transforms against the chosen
     profile's reference values and keeping the best-fitting one -- NOT
     a fixed formula, so this works regardless of how the card happened
     to be placed in frame.
  4. Fit a polynomial colour-correction matrix (Cheung et al. 2004) mapping
     sampled -> reference.
  5. Apply it to the whole image.
  6. Validate with CIEDE2000 (delta E 2000) between corrected patches and
     reference, before vs after.

This is the library module only (detection/fit/apply functions) -- the
one-off visualization/report generation from the original development
script lives in the source thesis repo, not here.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import torch
import colour

CARD_CLASS_NAME = "colorcard"

DETECT_CONF_THRESHOLD = float(os.getenv("CC_DETECT_CONF_THRESHOLD", "0.6"))
DETECTION_PAD_FRAC = float(os.getenv("CC_DETECTION_PAD_FRAC", "0.15"))
BORDER_INSET_FRAC = (
    float(os.getenv("CC_BORDER_INSET_FRAC_X", "0.06")),
    float(os.getenv("CC_BORDER_INSET_FRAC_Y", "0.04")),
)
# Cheung 2004 term counts: 3=[R,G,B]  4=+offset  7=+RG,RB,GB  10=+R^2,G^2,B^2.
# 4 is deliberately the default -- terms=7/10 score better on the card's own
# patches but fail badly (dE 10-21) on colours the card doesn't cover, per
# compare_terms.py on the Kew + phone photo set. Don't raise this without
# re-running that script.
SAMPLE_INSET_FRAC = float(os.getenv("CC_SAMPLE_INSET_FRAC", "0.35"))
CCM_TERMS = int(os.getenv("CC_CCM_TERMS", "4"))


@dataclass
class CardProfile:
    name: str
    patch_names: list[str]
    reference_srgb: np.ndarray  # (n_patches, 3), 0-255
    rows: int
    cols: int


def _load_colorchecker_classic_srgb() -> tuple[list[str], np.ndarray]:
    """Pull the authoritative X-Rite ColorChecker Classic 24 reference
    values from colour-science's built-in dataset (converted from its
    native xyY, under its documented illuminant, to sRGB) rather than
    hand-typed numbers -- citeable and versioned."""
    cc = colour.CCS_COLOURCHECKERS["ColorChecker24 - After November 2014"]
    names = list(cc.data.keys())
    xyY = np.array(list(cc.data.values()))
    XYZ = colour.xyY_to_XYZ(xyY)
    rgb_linear = colour.XYZ_to_RGB(XYZ, "sRGB", cc.illuminant)
    srgb_255 = np.clip(colour.cctf_encoding(rgb_linear), 0, 1) * 255
    return names, srgb_255


_CC_NAMES, _CC_SRGB = _load_colorchecker_classic_srgb()

CARD_PROFILES = {
    "colorchecker_classic": CardProfile(
        name="X-Rite ColorChecker Classic 24",
        patch_names=_CC_NAMES,
        reference_srgb=_CC_SRGB,
        rows=4,
        cols=6,
    ),
    # Fill in once the QPcard reference sheet is available: patch_names,
    # reference_srgb (from the manufacturer spec, NOT guessed), and its
    # actual rows/cols. Orientation resolution below needs no other changes.
    "qpcard": None,
}

ACTIVE_PROFILE = CARD_PROFILES["colorchecker_classic"]


def load_detector(weights_path: Path):
    """Load the YOLOv5 herbarium-layout detector. Class names come from the
    checkpoint itself -- no data.yaml needed."""
    # YOLOv5 checkpoints are pickled model objects, so weights_only isn't an
    # option. Weights are our own trusted file.
    model = torch.hub.load(  # nosec B614
        "ultralytics/yolov5", "custom", path=str(weights_path), trust_repo=True
    )
    model.conf = DETECT_CONF_THRESHOLD
    return model


def detect_card_bbox(img_rgb: np.ndarray, model) -> tuple[int, int, int, int]:
    """Run the detector and return the highest-confidence colorcard box as
    (x, y, w, h) in full-image pixel coordinates."""
    results = model(img_rgb)
    df = results.pandas().xyxy[0]
    cards = df[df["name"] == CARD_CLASS_NAME]
    if cards.empty:
        raise RuntimeError(
            f"No '{CARD_CLASS_NAME}' detected above confidence {DETECT_CONF_THRESHOLD}"
        )
    best = cards.loc[cards["confidence"].idxmax()]
    x, y = int(best.xmin), int(best.ymin)
    w, h = int(best.xmax - best.xmin), int(best.ymax - best.ymin)
    return x, y, w, h


def refine_card_bbox(img_rgb: np.ndarray, rough_bbox: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    """YOLO gives an approximate box; tighten it to the card's actual dark
    frame using a threshold+contour approach, so patch sampling isn't
    thrown off by a loose detection box."""
    rx, ry, rw, rh = rough_bbox
    px, py = int(rw * DETECTION_PAD_FRAC), int(rh * DETECTION_PAD_FRAC)
    h_img, w_img = img_rgb.shape[:2]
    x0, y0 = max(0, rx - px), max(0, ry - py)
    x1, y1 = min(w_img, rx + rw + px), min(h_img, ry + rh + py)

    crop = cv2.cvtColor(img_rgb[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY)
    _, mask = cv2.threshold(crop, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return rough_bbox
    largest = max(contours, key=cv2.contourArea)
    cx, cy, cw, ch = cv2.boundingRect(largest)
    return x0 + cx, y0 + cy, cw, ch


def grid_shape_for_bbox(card_bbox: tuple[int, int, int, int], profile: CardProfile) -> tuple[int, int]:
    """The card's photographed aspect ratio tells us whether it landed in
    frame as (rows, cols) or transposed (cols, rows) relative to the
    profile's canonical layout -- resolved fully (incl. 180-degree flips
    and mirroring) by resolve_orientation() afterwards."""
    _, _, w, h = card_bbox
    photographed_landscape = w >= h
    profile_landscape = profile.cols >= profile.rows
    if photographed_landscape == profile_landscape:
        return profile.rows, profile.cols
    return profile.cols, profile.rows


def sample_patches(
    img_rgb: np.ndarray,
    card_bbox: tuple[int, int, int, int],
    rows: int,
    cols: int,
    inset_frac: tuple[float, float] = BORDER_INSET_FRAC,
) -> np.ndarray:
    """Return a (rows, cols, 3) array of mean sRGB per patch, in on-card
    reading order (row 0 = top row, col 0 = left column)."""
    x, y, w, h = card_bbox
    fx, fy = int(w * inset_frac[0]), int(h * inset_frac[1])
    x, y, w, h = x + fx, y + fy, w - 2 * fx, h - 2 * fy
    cell_w, cell_h = w / cols, h / rows

    means = np.zeros((rows, cols, 3))
    for r in range(rows):
        for c in range(cols):
            cx0 = x + c * cell_w
            cy0 = y + r * cell_h
            m = SAMPLE_INSET_FRAC / 2
            ix0, iy0 = int(cx0 + cell_w * m), int(cy0 + cell_h * m)
            ix1, iy1 = int(cx0 + cell_w * (1 - m)), int(cy0 + cell_h * (1 - m))
            means[r, c] = img_rgb[iy0:iy1, ix0:ix1].reshape(-1, 3).mean(axis=0)
    return means


def rectify_card(img_rgb: np.ndarray, rough_bbox: tuple[int, int, int, int]):
    """Find the card's dark frame as a *rotated* rectangle and warp it upright.

    refine_card_bbox() returns an axis-aligned box, which misplaces the
    sampling grid whenever the card is tilted (a few degrees is enough to
    shift the bottom row by a whole patch). Here we take the largest dark
    region in the padded detection crop, fit a minimum-area rotated
    rectangle to it, and perspective-warp that rectangle to an upright
    image. Returns (warped_rgb, quad) where quad is the 4 corner points
    (tl, tr, br, bl) in full-image coordinates, or (None, None) if the
    frame can't be found.
    """
    rx, ry, rw, rh = rough_bbox
    px, py = int(rw * DETECTION_PAD_FRAC), int(rh * DETECTION_PAD_FRAC)
    h_img, w_img = img_rgb.shape[:2]
    x0, y0 = max(0, rx - px), max(0, ry - py)
    x1, y1 = min(w_img, rx + rw + px), min(h_img, ry + rh + py)

    gray = cv2.cvtColor(img_rgb[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY)
    _, mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None, None
    frame = max(contours, key=cv2.contourArea)
    pts = cv2.boxPoints(cv2.minAreaRect(frame)).astype(np.float32)

    s, d = pts.sum(axis=1), np.diff(pts, axis=1).ravel()
    tl, br = pts[np.argmin(s)], pts[np.argmax(s)]
    tr, bl = pts[np.argmin(d)], pts[np.argmax(d)]
    quad = np.array([tl, tr, br, bl], dtype=np.float32)

    W = int(round(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl))))
    H = int(round(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr))))
    dst = np.array([[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], dtype=np.float32)
    M = cv2.getPerspectiveTransform(quad, dst)
    warped = cv2.warpPerspective(
        img_rgb[y0:y1, x0:x1], M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )
    quad_full = quad + np.array([x0, y0], dtype=np.float32)
    return warped, quad_full


def find_patch_extents(card_img: np.ndarray, min_patches: int = 12):
    """Locate the patch area inside an upright card image from the patches
    themselves (bright/coloured blobs on the dark frame), instead of trusting
    the frame outline -- the frame estimate can be inflated by a neighbouring
    shadow or slip. Returns (x, y, w, h) or None if too few patch-like blobs
    are found (very dark patches may be missed; that's fine, the lit ones
    still bound the grid)."""
    v = card_img.max(axis=2)
    _, m = cv2.threshold(v, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, _, stats, _ = cv2.connectedComponentsWithStats(m)
    H_img, W_img = card_img.shape[:2]
    img_area = H_img * W_img
    # patches never touch the crop border; blobs that do are frame texture or
    # the light background showing at the card's rounded corners
    edge = 3
    cand = [s for s in stats[1:]
            if 0.003 * img_area < s[cv2.CC_STAT_AREA] < 0.08 * img_area
            and 0.6 < s[cv2.CC_STAT_WIDTH] / max(s[cv2.CC_STAT_HEIGHT], 1) < 1.7
            and s[cv2.CC_STAT_LEFT] > edge and s[cv2.CC_STAT_TOP] > edge
            and s[cv2.CC_STAT_LEFT] + s[cv2.CC_STAT_WIDTH] < W_img - edge
            and s[cv2.CC_STAT_TOP] + s[cv2.CC_STAT_HEIGHT] < H_img - edge]
    if len(cand) < min_patches:
        return None
    med = np.median([s[cv2.CC_STAT_AREA] for s in cand])
    keep = [s for s in cand if 0.5 * med < s[cv2.CC_STAT_AREA] < 1.6 * med]
    if len(keep) < min_patches:
        return None
    x0 = min(s[cv2.CC_STAT_LEFT] for s in keep)
    y0 = min(s[cv2.CC_STAT_TOP] for s in keep)
    x1 = max(s[cv2.CC_STAT_LEFT] + s[cv2.CC_STAT_WIDTH] for s in keep)
    y1 = max(s[cv2.CC_STAT_TOP] + s[cv2.CC_STAT_HEIGHT] for s in keep)
    return x0, y0, x1 - x0, y1 - y0


def sample_card(img_rgb: np.ndarray, rough_bbox: tuple[int, int, int, int], profile: CardProfile) -> np.ndarray:
    """Rectify the card (handles tilt), locate its patch area, and sample the
    grid. Falls back to frame-inset sampling if patches can't be located, and
    to the axis-aligned refined box if no rotated frame can be found."""
    warped, _ = rectify_card(img_rgb, rough_bbox)
    if warped is not None and warped.shape[0] > 8 and warped.shape[1] > 8:
        card_img = warped
        extents = find_patch_extents(warped)
        if extents is not None:
            bbox, inset = extents, (0.0, 0.0)
        else:
            bbox, inset = (0, 0, warped.shape[1], warped.shape[0]), BORDER_INSET_FRAC
    else:
        card_img = img_rgb
        bbox, inset = refine_card_bbox(img_rgb, rough_bbox), BORDER_INSET_FRAC
    rows, cols = grid_shape_for_bbox(bbox, profile)
    return sample_patches(card_img, bbox, rows, cols, inset)


def resolve_orientation(patch_grid: np.ndarray, profile: CardProfile) -> tuple[np.ndarray, str, float]:
    """The card can land in the photo at any of 8 dihedral orientations
    (4 rotations x mirrored or not) relative to the profile's canonical
    layout. Try every orientation whose shape matches the profile, fit a
    crude per-channel gain to the unknown capture illuminant, and keep
    the one with lowest error against the reference values -- this is
    what makes the pipeline independent of how the card was physically
    placed in frame, instead of assuming one fixed rotation.
    Returns (flat_24x3_in_profile_order, transform_name, mse)."""
    best = None
    for k in range(4):
        rotated = np.rot90(patch_grid, k)
        for flip, g in ((False, rotated), (True, np.fliplr(rotated))):
            if g.shape[:2] != (profile.rows, profile.cols):
                continue
            flat = g.reshape(-1, 3)
            gain = profile.reference_srgb.max(axis=0) / (flat.max(axis=0) + 1e-6)
            mse = float(np.mean((flat * gain - profile.reference_srgb) ** 2))
            name = f"rot{k * 90}{'_mirrored' if flip else ''}"
            if best is None or mse < best[2]:
                best = (flat, name, mse)
    if best is None:
        raise ValueError(
            f"Sampled grid shape {patch_grid.shape[:2]} has no orientation "
            f"matching profile shape ({profile.rows},{profile.cols})"
        )
    return best


def delta_e_batch(srgb_a: np.ndarray, srgb_b: np.ndarray) -> np.ndarray:
    lab_a = colour.XYZ_to_Lab(colour.sRGB_to_XYZ(srgb_a / 255))
    lab_b = colour.XYZ_to_Lab(colour.sRGB_to_XYZ(srgb_b / 255))
    return colour.difference.delta_E_CIE2000(lab_a, lab_b)


def correct_image(
    img_rgb: np.ndarray,
    detector,
    profile: CardProfile = ACTIVE_PROFILE,
    terms: int = CCM_TERMS,
) -> tuple[np.ndarray, dict]:
    """Detect the card, derive a colour-correction matrix from it, and
    apply that matrix to the WHOLE image. This is the single entry point
    meant to be called as a preprocessing step before other inference
    (OCR, specimen detection, etc.) -- pass in an already-loaded detector
    (see load_detector()) so the model is loaded once per session/batch,
    not once per image.

    Returns (corrected_image_uint8, diagnostics) where diagnostics holds
    the detected bbox, resolved orientation, and before/after delta E so
    callers can log or skip low-confidence corrections.
    """
    rough_bbox = detect_card_bbox(img_rgb, detector)
    patch_grid = sample_card(img_rgb, rough_bbox, profile)
    sampled_ref_order, orientation_name, orientation_mse = resolve_orientation(patch_grid, profile)

    de_before = delta_e_batch(sampled_ref_order, profile.reference_srgb)

    M_T = sampled_ref_order / 255
    M_R = profile.reference_srgb / 255
    ccm = colour.characterisation.matrix_colour_correction_Cheung2004(M_T, M_R, terms=terms)

    corrected_patches = colour.characterisation.apply_matrix_colour_correction_Cheung2004(M_T, ccm, terms=terms) * 255
    de_after = delta_e_batch(np.clip(corrected_patches, 0, 255), profile.reference_srgb)

    img_norm = img_rgb.astype(float) / 255
    corrected = colour.characterisation.apply_matrix_colour_correction_Cheung2004(
        img_norm.reshape(-1, 3), ccm, terms=terms
    ).reshape(img_norm.shape)
    corrected_uint8 = np.clip(corrected * 255, 0, 255).astype(np.uint8)

    diagnostics = {
        "card_bbox": list(rough_bbox),
        "orientation": orientation_name,
        "orientation_mse": orientation_mse,
        "delta_e_before_mean": float(de_before.mean()),
        "delta_e_after_mean": float(de_after.mean()),
        "delta_e_after_max": float(de_after.max()),
    }
    return corrected_uint8, diagnostics
