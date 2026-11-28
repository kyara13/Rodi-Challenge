"""Photo quality gate: tell the receptionist to retake a bad photo on the spot."""
import cv2
import numpy as np

from rodi.vlm import load_image

MIN_SIDE_PX = 480
BLUR_MIN = 60.0  # variance of the Laplacian on a 1000 px image


def check_image(path_or_img) -> list[str]:
    """Returns a list of problems in Spanish. Empty list = photo is fine."""
    try:
        img = load_image(path_or_img, max_side=1000)
    except Exception:
        return ["No se puede abrir la imagen"]
    issues = []
    if min(img.size) < MIN_SIDE_PX * min(1.0, max(img.size) / 1000):
        issues.append("Resolución demasiado baja")
    gray = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2GRAY)
    if cv2.Laplacian(gray, cv2.CV_64F).var() < BLUR_MIN:
        issues.append("Foto movida o desenfocada: repetir con el móvil quieto")
    mean = gray.mean()
    if mean < 45:
        issues.append("Foto demasiado oscura: acercar luz o usar la linterna")
    if (gray > 250).mean() > 0.15:
        issues.append("Reflejos fuertes: cambiar el ángulo o quitar el flash")
    return issues
