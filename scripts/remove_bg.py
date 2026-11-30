import sys
import os
from rembg import remove, new_session

def main():
    if len(sys.argv) < 3:
        sys.stderr.write("Usage: remove_bg.py <input_path> <output_path> [model] [alpha_matting]\n")
        sys.exit(2)

    input_path = sys.argv[1]
    output_path = sys.argv[2]
    model_name = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else "u2netp"
    alpha_matting = (sys.argv[4].lower() == "true") if len(sys.argv) > 4 else False

    allowed_models = {"u2netp", "u2net", "isnet-general-use", "u2net_human_seg"}
    if model_name not in allowed_models:
        model_name = "u2netp"

    if not os.path.exists(input_path):
        sys.stderr.write("Input file not found.\n")
        sys.exit(1)

    with open(input_path, "rb") as f:
        data = f.read()

    session = new_session(model_name)
    out = remove(
        data,
        session=session,
        alpha_matting=alpha_matting,
        alpha_matting_foreground_threshold=240,
        alpha_matting_background_threshold=10,
        alpha_matting_erode_size=10,
    )

    with open(output_path, "wb") as f:
        f.write(out)

if __name__ == "__main__":
    main()
