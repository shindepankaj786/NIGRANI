"""
NIGRANI Custom YOLOv8 Fine-Tuning Script
Trains on labeled CCTV footage (YOLO format) and installs best weights to:
  D:/Nigrani/models/nigrani_best.pt
which server/ai_processor.py automatically loads on startup.
"""

import argparse
import glob
import os
import shutil
import sys


BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DATA = os.path.join(BASE_DIR, "dataset", "data.yaml")
DEFAULT_BASE_MODEL = os.path.join(BASE_DIR, "yolov8s.pt")
OUTPUT_DIR = os.path.join(BASE_DIR, "models")
OUTPUT_WEIGHTS = os.path.join(OUTPUT_DIR, "nigrani_best.pt")

IMAGE_EXTS = ("*.jpg", "*.jpeg", "*.png", "*.bmp", "*.webp")


def count_images(folder):
    total = 0
    for ext in IMAGE_EXTS:
        total += len(glob.glob(os.path.join(folder, "**", ext), recursive=True))
    return total


def main():
    parser = argparse.ArgumentParser(description="Fine-tune YOLOv8 for NIGRANI CCTV detection")
    parser.add_argument("--data", default=DEFAULT_DATA, help="Path to YOLO data.yaml")
    parser.add_argument("--base-model", default=DEFAULT_BASE_MODEL, help="Base YOLO weights (e.g. yolov8s.pt or yolov8m.pt)")
    parser.add_argument("--epochs", type=int, default=50, help="Training epochs")
    parser.add_argument("--imgsz", type=int, default=640, help="Training image size (640 or 960)")
    parser.add_argument("--batch", type=int, default=8, help="Batch size (-1 for auto)")
    parser.add_argument("--device", default="auto", help="Training device: auto, cpu, or 0 for GPU")
    args = parser.parse_args()

    if not os.path.isfile(args.data):
        print(f"[ERROR] Dataset config not found: {args.data}", file=sys.stderr)
        sys.exit(1)

    train_dir = os.path.join(BASE_DIR, "dataset", "images", "train")
    val_dir = os.path.join(BASE_DIR, "dataset", "images", "val")
    os.makedirs(train_dir, exist_ok=True)
    os.makedirs(val_dir, exist_ok=True)
    os.makedirs(os.path.join(BASE_DIR, "dataset", "labels", "train"), exist_ok=True)
    os.makedirs(os.path.join(BASE_DIR, "dataset", "labels", "val"), exist_ok=True)

    if args.data == DEFAULT_DATA:
        train_count = count_images(train_dir)
        val_count = count_images(val_dir)
        if train_count == 0 or val_count == 0:
            print(
                "[ERROR] Cannot start training: dataset folders are empty.\n"
                f"  Found {train_count} image(s) in {train_dir}\n"
                f"  Found {val_count} image(s) in {val_dir}\n"
                "Add labeled YOLO images (.jpg/.png) and labels (.txt) matching dataset/data.yaml, then re-run.",
                file=sys.stderr,
            )
            sys.exit(1)

    import torch
    from ultralytics import YOLO

    device = (0 if torch.cuda.is_available() else "cpu") if args.device == "auto" else args.device
    print(f"[NIGRANI Train] Base: {args.base_model} | Data: {args.data} | Device: {device}")

    model = YOLO(args.base_model)
    results = model.train(
        data=args.data,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=device,
        project=os.path.join(BASE_DIR, "runs"),
        name="nigrani_cctv",
        exist_ok=True,
        patience=15,
        # CCTV-oriented augmentations (lighting/contrast/scale/horizontal flip)
        hsv_h=0.015,
        hsv_s=0.5,
        hsv_v=0.4,
        scale=0.5,
        fliplr=0.5,
        mosaic=1.0,
        close_mosaic=10,
    )

    best_pt = os.path.join(str(results.save_dir), "weights", "best.pt")
    if not os.path.isfile(best_pt):
        print(f"[ERROR] Training finished but best.pt not found at {best_pt}", file=sys.stderr)
        sys.exit(1)

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    shutil.copy2(best_pt, OUTPUT_WEIGHTS)
    print(f"[NIGRANI Train] Installed trained weights -> {OUTPUT_WEIGHTS}")


if __name__ == "__main__":
    main()
