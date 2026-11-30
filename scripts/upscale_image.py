import os
import sys
import math
import urllib.request
from pathlib import Path
import numpy as np
import onnxruntime as ort
from PIL import Image

MODELS = {
    "realesr-general-x4v3": {
        "filename": "realesr-general-x4v3.onnx",
        "scale": 4,
        "urls": [
            "https://huggingface.co/momoapps/optimix-models/resolve/main/realesr-general-x4v3.onnx",
            "https://huggingface.co/CoderViking/realesr-general-x4v3-onnx/resolve/main/realesr-general-x4v3.onnx",
        ],
    },
    "realesrgan-x4plus": {
        "filename": "RealESRGAN_x4plus.onnx",
        "scale": 4,
        "urls": [
            "https://huggingface.co/fernandotonon/QtMeshEditor-realesrgan-onnx/resolve/main/RealESRGAN_x4plus.onnx",
            "https://huggingface.co/qualcomm/Real-ESRGAN-x4plus/resolve/main/Real-ESRGAN-x4plus.onnx",
        ],
    },
    "realesrgan-x4plus-anime": {
        "filename": "RealESRGAN_x4plus_anime_6B.onnx",
        "scale": 4,
        "urls": [
            "https://huggingface.co/deepghs/imgutils-models/resolve/main/real_esrgan/RealESRGAN_x4plus_anime_6B.onnx",
        ],
    },
}


def get_model_path(model_key: str) -> Path:
    info = MODELS.get(model_key, MODELS["realesr-general-x4v3"])
    cache_dir = Path(
        os.environ.get(
            "PDFTION_MODEL_DIR",
            os.path.join(Path.home(), ".cache", "pdftion-upscale"),
        )
    )
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / info["filename"]
    if target.exists() and target.stat().st_size > 1_000_000:
        return target

    tmp = target.with_suffix(".onnx.part")
    last_err = None
    for url in info["urls"]:
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "PDFtion-Local-Upscaler/1.0"},
            )
            with urllib.request.urlopen(req, timeout=180) as resp, open(tmp, "wb") as out:
                while True:
                    chunk = resp.read(1024 * 256)
                    if not chunk:
                        break
                    out.write(chunk)
            if tmp.stat().st_size > 1_000_000:
                tmp.replace(target)
                return target
        except Exception as e:
            last_err = e
            if tmp.exists():
                try:
                    tmp.unlink()
                except OSError:
                    pass
    raise RuntimeError(f"Failed to download model {model_key}: {last_err}")


def create_session(model_path: Path) -> ort.InferenceSession:
    available = ort.get_available_providers()
    providers = []
    for p in ("CUDAExecutionProvider", "DmlExecutionProvider", "CPUExecutionProvider"):
        if p in available:
            providers.append(p)
    if not providers:
        providers = ["CPUExecutionProvider"]

    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(str(model_path), sess_options=opts, providers=providers)


def infer_tile(sess: ort.InferenceSession, input_name: str, output_name: str, tile_rgb: np.ndarray) -> np.ndarray:
    arr = tile_rgb.astype(np.float32) / 255.0
    nchw = np.transpose(arr, (2, 0, 1))[None, ...]
    out = sess.run([output_name], {input_name: nchw})[0][0]
    hwc = np.transpose(out, (1, 2, 0))
    return np.clip(hwc * 255.0, 0.0, 255.0).astype(np.uint8)


def upscale_rgb_tiled(sess: ort.InferenceSession, rgb: np.ndarray, model_scale: int = 4) -> np.ndarray:
    inp = sess.get_inputs()[0]
    out_meta = sess.get_outputs()[0]
    input_name = inp.name
    output_name = out_meta.name
    shape = inp.shape  # e.g. [1, 3, 'H', 'W'] or [1, 3, 128, 128]

    fixed_h = shape[2] if len(shape) >= 4 and isinstance(shape[2], int) and shape[2] > 0 else None
    fixed_w = shape[3] if len(shape) >= 4 and isinstance(shape[3], int) and shape[3] > 0 else None

    h, w, _ = rgb.shape

    if fixed_h and fixed_w:
        tile_h, tile_w = fixed_h, fixed_w
        pad = min(16, tile_h // 8, tile_w // 8)
    else:
        tile_h = 192
        tile_w = 192
        pad = 16

    # Fast path for small dynamic images
    if not fixed_h and not fixed_w and h <= tile_h and w <= tile_w:
        return infer_tile(sess, input_name, output_name, rgb)

    out_h = h * model_scale
    out_w = w * model_scale
    output = np.zeros((out_h, out_w, 3), dtype=np.uint8)

    step_h = max(16, tile_h - pad * 2) if (fixed_h and fixed_w) else tile_h
    step_w = max(16, tile_w - pad * 2) if (fixed_h and fixed_w) else tile_w

    tiles_y = math.ceil(h / step_h)
    tiles_x = math.ceil(w / step_w)

    for y in range(tiles_y):
        for x in range(tiles_x):
            ofs_x = x * step_w
            ofs_y = y * step_h

            input_start_x = ofs_x
            input_end_x = min(ofs_x + step_w, w)
            input_start_y = ofs_y
            input_end_y = min(ofs_y + step_h, h)

            pad_start_x = max(input_start_x - pad, 0)
            pad_end_x = min(input_end_x + pad, w)
            pad_start_y = max(input_start_y - pad, 0)
            pad_end_y = min(input_end_y + pad, h)

            tile = rgb[pad_start_y:pad_end_y, pad_start_x:pad_end_x, :]
            th, tw, _ = tile.shape

            # If fixed-size model, pad right/bottom with edge pixels to exact (fixed_h, fixed_w)
            if fixed_h and fixed_w and (th < fixed_h or tw < fixed_w):
                tile_padded = np.pad(
                    tile,
                    ((0, fixed_h - th), (0, fixed_w - tw), (0, 0)),
                    mode="edge",
                )
                out_tile = infer_tile(sess, input_name, output_name, tile_padded)
                out_tile = out_tile[: th * model_scale, : tw * model_scale, :]
            else:
                out_tile = infer_tile(sess, input_name, output_name, tile)

            crop_start_x = (input_start_x - pad_start_x) * model_scale
            crop_end_x = (input_end_x - pad_start_x) * model_scale
            crop_start_y = (input_start_y - pad_start_y) * model_scale
            crop_end_y = (input_end_y - pad_start_y) * model_scale

            output[
                input_start_y * model_scale : input_end_y * model_scale,
                input_start_x * model_scale : input_end_x * model_scale,
                :,
            ] = out_tile[crop_start_y:crop_end_y, crop_start_x:crop_end_x, :]

    return output


def main():
    if len(sys.argv) < 3:
        sys.stderr.write("Usage: upscale_image.py <input> <output> [model] [target_scale]\n")
        sys.exit(2)

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    model_key = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else "realesr-general-x4v3"
    target_scale = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4].isdigit() else 2
    target_scale = target_scale if target_scale in (1, 2, 4) else 2

    if model_key not in MODELS:
        model_key = "realesr-general-x4v3"

    img = Image.open(input_path)
    has_alpha = img.mode in ("RGBA", "LA") or ("transparency" in img.info)
    if has_alpha:
        rgba = img.convert("RGBA")
        rgb_img = rgba.convert("RGB")
        alpha_img = rgba.getchannel("A")
    else:
        rgb_img = img.convert("RGB")
        alpha_img = None

    orig_w, orig_h = rgb_img.size

    # Guard very large inputs so CPU VPS stays responsive (max ~1400px side before 4x AI)
    max_input_side = 1400
    work_rgb = rgb_img
    if max(orig_w, orig_h) > max_input_side:
        ratio = max_input_side / float(max(orig_w, orig_h))
        work_rgb = rgb_img.resize(
            (max(1, int(round(orig_w * ratio))), max(1, int(round(orig_h * ratio)))),
            Image.Resampling.LANCZOS,
        )

    model_path = get_model_path(model_key)
    sess = create_session(model_path)
    model_scale = MODELS[model_key]["scale"]

    up_arr = upscale_rgb_tiled(sess, np.asarray(work_rgb), model_scale=model_scale)
    out_rgb = Image.fromarray(up_arr, mode="RGB")

    # Compute final target dimensions (supersampled 2x from 4x AI is ultra-sharp!)
    final_w = min(6000, orig_w * target_scale)
    final_h = min(6000, orig_h * target_scale)
    if max(orig_w * target_scale, orig_h * target_scale) > 6000:
        cap_ratio = 6000.0 / float(max(orig_w * target_scale, orig_h * target_scale))
        final_w = max(1, int(round(orig_w * target_scale * cap_ratio)))
        final_h = max(1, int(round(orig_h * target_scale * cap_ratio)))

    if out_rgb.size != (final_w, final_h):
        out_rgb = out_rgb.resize((final_w, final_h), Image.Resampling.LANCZOS)

    if alpha_img is not None:
        out_alpha = alpha_img.resize((final_w, final_h), Image.Resampling.LANCZOS)
        out_final = Image.merge("RGBA", (*out_rgb.split(), out_alpha))
    else:
        out_final = out_rgb

    out_final.save(output_path, format="PNG", compress_level=6)


if __name__ == "__main__":
    main()
