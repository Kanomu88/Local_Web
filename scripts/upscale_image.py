import os
import sys
import math
import urllib.request
from pathlib import Path
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter

MODELS = {
    "high-fidelity-4x": {
        "filename": "upscayl-high-fidelity-4x.onnx",
        "scale": 4,
        "tile": 256,
        "pad": 32,
        "max_input": 2048,
        "urls": [
            "https://huggingface.co/huggingworld/onnx-image-models/resolve/main/upscayl-high-fidelity-4x.onnx",
        ],
    },
    "nomos-uni-2x": {
        "filename": "2xNomosUni_compact_otf_medium.onnx",
        "scale": 2,
        "tile": 384,
        "pad": 32,
        "max_input": 2560,
        "urls": [
            "https://huggingface.co/huggingworld/onnx-image-models/resolve/main/2xNomosUni_compact_otf_medium.onnx",
        ],
    },
    "ultrasharp-v2": {
        "filename": "4x-UltraSharpV2_Lite_fp32_op17.onnx",
        "scale": 4,
        "tile": 256,
        "pad": 32,
        "max_input": 2048,
        "urls": [
            "https://huggingface.co/Kim2091/UltraSharpV2/resolve/main/4x-UltraSharpV2_Lite_fp32_op17.onnx",
        ],
    },
    "clear-reality-4x": {
        "filename": "4x-ClearRealityV1-fp32-opset17.onnx",
        "scale": 4,
        "tile": 384,
        "pad": 32,
        "max_input": 2560,
        "urls": [
            "https://huggingface.co/huggingworld/onnx-image-models/resolve/main/4x-ClearRealityV1-fp32-opset17.onnx",
        ],
    },
    "realesrgan-x4plus-anime": {
        "filename": "RealESRGAN_x4plus_anime_6B.onnx",
        "scale": 4,
        "tile": 256,
        "pad": 32,
        "max_input": 2048,
        "urls": [
            "https://huggingface.co/deepghs/imgutils-models/resolve/main/real_esrgan/RealESRGAN_x4plus_anime_6B.onnx",
        ],
    },
}

# Backward-compatible aliases from older model IDs to the improved models
MODEL_ALIASES = {
    "realesr-general-x4v3": "nomos-uni-2x",
    "realesrgan-x4plus": "ultrasharp-v2",
}


def resolve_model_key(raw_key: str) -> str:
    key = MODEL_ALIASES.get(raw_key, raw_key)
    return key if key in MODELS else "high-fidelity-4x"


def get_model_path(model_key: str) -> Path:
    info = MODELS[model_key]
    cache_dir = Path(
        os.environ.get(
            "PDFTION_MODEL_DIR",
            os.path.join(Path.home(), ".cache", "pdftion-upscale"),
        )
    )
    cache_dir.mkdir(parents=True, exist_ok=True)
    target = cache_dir / info["filename"]
    if target.exists() and target.stat().st_size > 500_000:
        return target

    tmp = target.with_suffix(".onnx.part")
    last_err = None
    for url in info["urls"]:
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "PDFtion-Local-Upscaler/2.0"},
            )
            with urllib.request.urlopen(req, timeout=240) as resp, open(tmp, "wb") as out:
                while True:
                    chunk = resp.read(1024 * 512)
                    if not chunk:
                        break
                    out.write(chunk)
            if tmp.stat().st_size > 500_000:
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
    cpu_cnt = os.cpu_count() or 4
    opts.intra_op_num_threads = max(1, min(cpu_cnt, 8))
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(str(model_path), sess_options=opts, providers=providers)


def infer_tile(
    sess: ort.InferenceSession,
    input_name: str,
    output_name: str,
    tile_rgb: np.ndarray,
    model_scale: int,
    fixed_h: int | None,
    fixed_w: int | None,
) -> np.ndarray:
    th, tw, _ = tile_rgb.shape
    if fixed_h and fixed_w:
        pad_b = max(0, fixed_h - th)
        pad_r = max(0, fixed_w - tw)
    else:
        # Align to multiple of 16 using reflection padding to prevent edge streaks
        pad_b = (16 - th % 16) % 16
        pad_r = (16 - tw % 16) % 16

    if pad_b > 0 or pad_r > 0:
        pad_mode = "reflect" if (th > pad_b and tw > pad_r) else "edge"
        work = np.pad(tile_rgb, ((0, pad_b), (0, pad_r), (0, 0)), mode=pad_mode)
    else:
        work = tile_rgb

    arr = work.astype(np.float32) / 255.0
    nchw = np.transpose(arr, (2, 0, 1))[None, ...]
    out = sess.run([output_name], {input_name: nchw})[0][0]
    hwc = np.transpose(out, (1, 2, 0))
    out_u8 = np.clip(hwc * 255.0 + 0.5, 0.0, 255.0).astype(np.uint8)
    return out_u8[: th * model_scale, : tw * model_scale, :]


def upscale_rgb_tiled(
    sess: ort.InferenceSession,
    rgb: np.ndarray,
    model_scale: int = 4,
    tile_size: int = 256,
    pad: int = 32,
) -> np.ndarray:
    inp = sess.get_inputs()[0]
    out_meta = sess.get_outputs()[0]
    input_name = inp.name
    output_name = out_meta.name
    shape = inp.shape

    fixed_h = shape[2] if len(shape) >= 4 and isinstance(shape[2], int) and shape[2] > 0 else None
    fixed_w = shape[3] if len(shape) >= 4 and isinstance(shape[3], int) and shape[3] > 0 else None

    h, w, _ = rgb.shape

    if fixed_h and fixed_w:
        tile_h, tile_w = fixed_h, fixed_w
        pad = min(pad, tile_h // 8, tile_w // 8)
    else:
        tile_h = tile_size
        tile_w = tile_size

    # Fast single-pass path when whole image fits in one tile (zero seam risk)
    if not fixed_h and not fixed_w and h <= tile_h and w <= tile_w:
        return infer_tile(sess, input_name, output_name, rgb, model_scale, None, None)

    out_h = h * model_scale
    out_w = w * model_scale
    output = np.zeros((out_h, out_w, 3), dtype=np.uint8)

    step_h = max(32, tile_h - pad * 2) if (fixed_h and fixed_w) else tile_h
    step_w = max(32, tile_w - pad * 2) if (fixed_h and fixed_w) else tile_w

    tiles_y = math.ceil(h / step_h)
    tiles_x = math.ceil(w / step_w)

    for y in range(tiles_y):
        for x in range(tiles_x):
            input_start_x = x * step_w
            input_end_x = min(input_start_x + step_w, w)
            input_start_y = y * step_h
            input_end_y = min(input_start_y + step_h, h)

            pad_start_x = max(input_start_x - pad, 0)
            pad_end_x = min(input_end_x + pad, w)
            pad_start_y = max(input_start_y - pad, 0)
            pad_end_y = min(input_end_y + pad, h)

            tile = rgb[pad_start_y:pad_end_y, pad_start_x:pad_end_x, :]
            out_tile = infer_tile(
                sess,
                input_name,
                output_name,
                tile,
                model_scale,
                fixed_h,
                fixed_w,
            )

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


def apply_luminance_text_clarity(img: Image.Image, target_scale: int) -> Image.Image:
    """Crisp up text strokes in YCbCr luminance only so chroma/colors never shift or fringe."""
    ycbcr = img.convert("YCbCr")
    y_ch, cb_ch, cr_ch = ycbcr.split()
    radius = 0.85 if target_scale <= 2 else 1.1
    percent = 85 if target_scale <= 2 else 95
    y_sharp = y_ch.filter(ImageFilter.UnsharpMask(radius=radius, percent=percent, threshold=2))
    return Image.merge("YCbCr", (y_sharp, cb_ch, cr_ch)).convert("RGB")


def main():
    if len(sys.argv) < 3:
        sys.stderr.write(
            "Usage: upscale_image.py <input> <output> [model] [target_scale] [text_mode]\n"
        )
        sys.exit(2)

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    raw_model = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else "high-fidelity-4x"
    target_scale = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[4].isdigit() else 2
    target_scale = target_scale if target_scale in (1, 2, 4) else 2
    text_mode = (len(sys.argv) > 5 and sys.argv[5].lower() == "true")

    model_key = resolve_model_key(raw_model)
    info = MODELS[model_key]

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

    # Generous input guard so Full HD / QHD screenshots & documents are NOT pre-blurred
    max_input_side = info["max_input"]
    work_rgb = rgb_img
    if max(orig_w, orig_h) > max_input_side:
        ratio = max_input_side / float(max(orig_w, orig_h))
        work_rgb = rgb_img.resize(
            (max(1, int(round(orig_w * ratio))), max(1, int(round(orig_h * ratio)))),
            Image.Resampling.LANCZOS,
        )

    model_path = get_model_path(model_key)
    sess = create_session(model_path)
    model_scale = info["scale"]

    up_arr = upscale_rgb_tiled(
        sess,
        np.asarray(work_rgb),
        model_scale=model_scale,
        tile_size=info["tile"],
        pad=info["pad"],
    )
    out_rgb = Image.fromarray(up_arr, mode="RGB")

    # Compute final target dimensions (supersampled 2x from 4x High-Fidelity is ultra-clean!)
    max_out_side = 8192
    final_w = orig_w * target_scale
    final_h = orig_h * target_scale
    if max(final_w, final_h) > max_out_side:
        cap_ratio = float(max_out_side) / float(max(final_w, final_h))
        final_w = max(1, int(round(final_w * cap_ratio)))
        final_h = max(1, int(round(final_h * cap_ratio)))

    if out_rgb.size != (final_w, final_h):
        out_rgb = out_rgb.resize((final_w, final_h), Image.Resampling.LANCZOS)

    if text_mode:
        out_rgb = apply_luminance_text_clarity(out_rgb, target_scale)

    if alpha_img is not None:
        out_alpha = alpha_img.resize((final_w, final_h), Image.Resampling.LANCZOS)
        out_final = Image.merge("RGBA", (*out_rgb.split(), out_alpha))
    else:
        out_final = out_rgb

    out_final.save(output_path, format="PNG", compress_level=6)


if __name__ == "__main__":
    main()
