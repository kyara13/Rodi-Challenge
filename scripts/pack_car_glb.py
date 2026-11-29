"""Prepara el coche 3D para la app: presentation/web/public/models/car.glb.

Toma el .glb exportado de Blender y:
  · pasa las texturas PNG a WebP SIN PÉRDIDA (se comprueba píxel a píxel) → ~40 % menos de peso, misma calidad
  · deja una sola escena con nombre neutro ("Car") y la convención de ejes en asset.extras
No toca geometría, materiales ni interior.

Uso:  python -m scripts.pack_car_glb ruta/al/export.glb presentation/web/public/models/car.glb
Requisitos: pillow, numpy (ya están en requirements.txt)
"""
import io
import json
import struct
import sys

import numpy as np
from PIL import Image

GLB_MAGIC, CHUNK_JSON, CHUNK_BIN = 0x46546C67, 0x4E4F534A, 0x004E4942


def read_glb(path):
    data = open(path, "rb").read()
    _, _, length = struct.unpack("<III", data[:12])
    off, chunks = 12, []
    while off < length:
        size, kind = struct.unpack("<II", data[off:off + 8])
        chunks.append(data[off + 8:off + 8 + size])
        off += 8 + size
    return json.loads(chunks[0]), (chunks[1] if len(chunks) > 1 else b"")


def pad4(b, fill=b"\x00"):
    return b + fill * ((4 - len(b) % 4) % 4)


def to_lossless_webp(png_bytes):
    img = Image.open(io.BytesIO(png_bytes))
    img.load()
    img = img.convert("RGBA" if img.mode in ("RGBA", "LA") else "RGB")
    out = io.BytesIO()
    img.save(out, "WEBP", lossless=True, quality=100, method=6, exact=True)
    webp = out.getvalue()
    back = Image.open(io.BytesIO(webp)).convert(img.mode)
    if not np.array_equal(np.asarray(back), np.asarray(img)):
        raise ValueError("la conversión a WebP no ha sido exacta")
    return webp


def main(src, dst):
    gltf, binary = read_glb(src)
    views = [binary[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]] for v in gltf["bufferViews"]]

    webp_images, before, after = set(), 0, 0
    for i, image in enumerate(gltf.get("images", [])):
        data = views[image["bufferView"]]
        before += len(data)
        if image.get("mimeType") == "image/png":
            webp = to_lossless_webp(data)
            if len(webp) < len(data):
                views[image["bufferView"]] = webp
                image["mimeType"] = "image/webp"
                webp_images.add(i)
        after += len(views[image["bufferView"]])

    for tex in gltf.get("textures", []):
        if tex.get("source") in webp_images:
            tex.setdefault("extensions", {})["EXT_texture_webp"] = {"source": tex.pop("source")}
    if webp_images:
        for key in ("extensionsUsed", "extensionsRequired"):
            gltf.setdefault(key, [])
            if "EXT_texture_webp" not in gltf[key]:
                gltf[key].append("EXT_texture_webp")

    scene = gltf["scenes"][gltf.get("scene", 0)]
    scene["name"] = "Car"
    gltf["scenes"], gltf["scene"] = [scene], 0
    gltf["asset"]["extras"] = {"title": "Pickup doble cabina generica - Rodi Vision", "units": "metres",
                               "front": "+Z", "left": "+X", "origin": "rear axle, ground"}

    new_bin = b""
    for view, data in zip(gltf["bufferViews"], views):
        new_bin = pad4(new_bin)
        view["byteOffset"], view["byteLength"] = len(new_bin), len(data)
        new_bin += data
    new_bin = pad4(new_bin)
    gltf["buffers"] = [{"byteLength": len(new_bin)}]

    js = pad4(json.dumps(gltf, separators=(",", ":")).encode(), b" ")
    total = 12 + 8 + len(js) + 8 + len(new_bin)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", GLB_MAGIC, 2, total))
        f.write(struct.pack("<II", len(js), CHUNK_JSON) + js)
        f.write(struct.pack("<II", len(new_bin), CHUNK_BIN) + new_bin)
    print(f"texturas {before / 1e6:.2f} MB -> {after / 1e6:.2f} MB (sin pérdida) · archivo {total / 1e6:.2f} MB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
