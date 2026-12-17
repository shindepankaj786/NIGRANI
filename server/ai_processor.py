"""
NIGRANI AI Processor — Zero-Latency & Auto-Healing Stream Engine
"""

import sys
import json
import time
import base64
import argparse
import signal
import threading
import queue
import traceback
import os

import errno
import ipaddress
import re
import socket
from urllib.parse import urlsplit

# Low-latency FFmpeg options for network cameras: TCP (survives lossy Wi-Fi), no buffering,
# and a 5 s timeout so a wrong address fails quickly instead of hanging. Set before cv2 loads.
os.environ.setdefault(
    "OPENCV_FFMPEG_CAPTURE_OPTIONS",
    "rtsp_transport;tcp|fflags;nobuffer|flags;low_delay|max_delay;500000|timeout;5000000|stimeout;5000000",
)

import cv2
import numpy as np

# Wanted-person detection (server/face_watch.py). Optional: the app runs without it.
try:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from face_watch import FaceWatch
except Exception as _e:  # noqa: BLE001
    FaceWatch = None
    sys.stderr.write(f"[NIGRANI] Face matching unavailable: {_e}\n")
FACE_INTERVAL = 0.4  # seconds between face checks

model = None
model_device = "cpu"
use_half = False
model_name_loaded = "yolov8s.pt"
running = True
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CUSTOM_MODEL_PATH = os.path.join(BASE_DIR, "models", "nigrani_best.pt")

class ThreadedCamera:
    """Zero-latency multithreaded camera reader with atomic frame flushing and auto-reconnect."""
    def __init__(self, src):
        # Configure OpenCV & FFMPEG for zero latency and fast timeouts
        os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = (
            "rtsp_transport;tcp|"
            "analyzeduration;250000|"
            "probesize;250000|"
            "fflags;nobuffer|"
            "flags;low_delay|"
            "reorder_queue_size;0|"
            "max_delay;200000|"
            "stimeout;5000000"
        )

        try:
            self.src = int(src)
        except ValueError:
            self.src = src

        self.src_str = str(src)
        self.cap = None
        self.frame = None
        self.frame_seq = 0
        self.grabbed = False
        self.started = False
        self.read_lock = threading.Lock()
        self.last_grab_time = time.time()
        self.reconnecting = False

        self._open_capture()

    def _open_capture(self):
        try:
            if isinstance(self.src, int):
                if sys.platform == "win32":
                    self.cap = cv2.VideoCapture(self.src, cv2.CAP_DSHOW)
                    if not self.cap.isOpened():
                        self.cap = cv2.VideoCapture(self.src)
                else:
                    self.cap = cv2.VideoCapture(self.src)
                if self.cap and self.cap.isOpened():
                    self.cap.set(cv2.CAP_PROP_FPS, 30)
            else:
                self.cap = cv2.VideoCapture(self.src, cv2.CAP_FFMPEG)
                if not self.cap.isOpened():
                    self.cap = cv2.VideoCapture(self.src, cv2.CAP_ANY)

            if self.cap and self.cap.isOpened():
                self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                ret, frm = self.cap.read()
                if ret and frm is not None:
                    with self.read_lock:
                        self.grabbed = True
                        self.frame = frm
                        self.frame_seq += 1
                        self.last_grab_time = time.time()
                    return True
                return True
        except Exception:
            pass
        return False

    def start(self):
        if self.started:
            return self
        self.started = True
        self.thread = threading.Thread(target=self.update, args=(), daemon=True)
        self.thread.start()
        return self

    def update(self):
        consecutive_failures = 0
        while self.started and running:
            if self.cap is None or not self.cap.isOpened():
                self._reconnect()
                time.sleep(0.3)
                continue

            grabbed = self.cap.grab()
            if grabbed:
                consecutive_failures = 0
                ret, frame = self.cap.retrieve()
                if ret and frame is not None:
                    with self.read_lock:
                        self.grabbed = True
                        self.frame = frame
                        self.frame_seq += 1
                        self.last_grab_time = time.time()
            else:
                consecutive_failures += 1
                if consecutive_failures > 30 or (time.time() - self.last_grab_time) > 4.0:
                    self._reconnect()

            time.sleep(0.001)

    def _reconnect(self):
        if self.reconnecting or not running:
            return
        self.reconnecting = True
        try:
            if self.cap:
                self.cap.release()
            time.sleep(0.3)
            self._open_capture()
        except Exception:
            pass
        finally:
            self.reconnecting = False

    def read(self):
        with self.read_lock:
            if not self.grabbed or self.frame is None:
                return False, None
            return True, self.frame

    def read_latest(self):
        with self.read_lock:
            if not self.grabbed or self.frame is None:
                return False, None, self.frame_seq
            return True, self.frame, self.frame_seq

    def isOpened(self):
        return self.cap is not None and self.cap.isOpened()

    def stop(self):
        self.started = False
        if hasattr(self, 'thread') and self.thread.is_alive():
            self.thread.join(timeout=0.5)
        if self.cap:
            self.cap.release()

def signal_handler(sig, frame):
    global running
    running = False

signal.signal(signal.SIGINT, signal_handler)
signal.signal(signal.SIGTERM, signal_handler)

def emit(msg_type, data):
    """Print a JSON line to stdout for the Node.js parent process."""
    line = json.dumps({"type": msg_type, **data}, separators=(",", ":"))
    sys.stdout.write(line + "\n")
    sys.stdout.flush()

def load_model():
    """Load custom trained model if present, else YOLOv8s with YOLOv8n fallback."""
    global model, model_device, use_half, model_name_loaded
    try:
        import torch
        from ultralytics import YOLO

        if torch.cuda.is_available():          # NVIDIA GPU (Windows / Linux)
            model_device = 0
            use_half = True
        elif getattr(torch.backends, "mps", None) and torch.backends.mps.is_available() \
                and os.environ.get("NIGRANI_DEVICE", "") != "cpu":   # Apple Silicon GPU (macOS)
            model_device = "mps"
            use_half = False
        else:
            model_device = "cpu"
            use_half = False

        env_model = os.environ.get("NIGRANI_MODEL", "").strip()
        candidates = []
        if env_model:
            candidates.append(env_model)
        if os.path.isfile(CUSTOM_MODEL_PATH):
            candidates.append(CUSTOM_MODEL_PATH)
        candidates.extend([
            os.path.join(BASE_DIR, "yolov8s.pt"),
            "yolov8s.pt",
            os.path.join(BASE_DIR, "yolov8n.pt"),
            "yolov8n.pt",
        ])

        emit("status", {"message": "Loading YOLOv8 AI model...", "state": "loading"})
        last_err = None
        for cand in candidates:
            try:
                model = YOLO(cand)
                model_name_loaded = os.path.basename(cand)
                break
            except Exception as err:
                last_err = err
                model = None

        if model is None:
            raise last_err or RuntimeError("No YOLO model weights found.")

        blank = np.zeros((640, 640, 3), dtype=np.uint8)
        try:
            model.predict(blank, imgsz=640, device=model_device, half=use_half, verbose=False)
        except Exception as err:  # e.g. an Apple GPU the installed torch cannot use: fall back to CPU
            if model_device == "cpu":
                raise
            sys.stderr.write(f"[NIGRANI] {model_device} failed ({err}); using CPU\n")
            model_device, use_half = "cpu", False
            model.predict(blank, imgsz=640, device=model_device, half=use_half, verbose=False)
        emit("status", {"message": f"AI Engine ready ({model_name_loaded} on {model_device}).", "state": "ready"})
        return True
    except Exception as e:
        emit("error", {"message": f"Failed to load AI model: {str(e)}"})
        traceback.print_exc(file=sys.stderr)
        return False


def _enhance_cctv_frame(frame):
    """Apply mild CLAHE luminance normalization on dark/low-contrast CCTV frames."""
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    mean_luma = float(gray.mean())
    std_luma = float(gray.std())
    if mean_luma < 95.0 or std_luma < 38.0:
        lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
        l, a, b = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
        l = clahe.apply(l)
        return cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)
    return frame

def point_in_polygon(point, polygon):
    x, y = point
    n = len(polygon)
    inside = False
    if n < 3:
        return False
    p1x, p1y = polygon[0]
    for i in range(n + 1):
        p2x, p2y = polygon[i % n]
        if y > min(p1y, p2y):
            if y <= max(p1y, p2y):
                if x <= max(p1x, p2x):
                    if p1y != p2y:
                        xinters = (y - p1y) * (p2x - p1x) / (p2y - p1y) + p1x
                    if p1x == p2x or x <= xinters:
                        inside = not inside
        p1x, p1y = p2x, p2y
    return inside

WEAPON_CLASSES = {"knife", "scissors", "baseball bat", "gun", "pistol", "rifle", "firearm", "weapon", "machete"}
BAG_CLASSES = {"backpack", "handbag", "suitcase", "bag", "luggage", "duffel", "briefcase", "sack"}
VEHICLE_CLASSES = {
    "car", "sedan", "suv", "taxi", "cab",
    "motorcycle", "bike", "motorbike", "scooter",
    "bus", "truck", "tempo", "van", "pickup",
    "auto", "autorickshaw", "rickshaw", "tractor",
    "bicycle", "train"
}
BIKE_RAW_CLASSES = {"motorcycle", "motorbike", "scooter"}


def _stdin_reader(cmd_queue):
    """Read newline-delimited JSON commands from piped stdin (works reliably on Windows & POSIX)."""
    while running:
        try:
            line = sys.stdin.readline()
            if not line:
                break
            line = line.strip()
            if line:
                cmd_queue.put(json.loads(line))
        except Exception:
            break


def normalize_source(src):
    """Fix the usual address mistakes, e.g. for the phone app "IP Webcam":
    192.168.1.20:8080 / http://192.168.1.20:8080 / .../ -> http://192.168.1.20:8080/video"""
    s = str(src).strip().strip('"').strip("'")
    if s.isdigit() or os.path.exists(s):
        return s                                   # webcam index or a video file
    if re.match(r"^\d{1,3}(\.\d{1,3}){3}(:\d+)?(/.*)?$", s):
        s = "http://" + s                          # bare IP address: assume the phone app
    try:
        u = urlsplit(s)
    except ValueError:
        return s
    if u.scheme in ("http", "https") and u.path in ("", "/"):
        s = s.rstrip("/") + "/video"               # IP Webcam serves its video at /video
    return s


def _is_private(host):
    try:
        return ipaddress.ip_address(host).is_private
    except ValueError:
        return host.endswith(".local")


def diagnose_network(source, timeout=3.0):
    """Explain why a stream could not be opened, in words a person can act on."""
    if str(source).isdigit():
        return ("Could not open the webcam. On macOS, allow camera access for the app you started NIGRANI from "
                "(System Settings > Privacy & Security > Camera), then restart it.")
    if os.path.exists(str(source)):
        return "Could not read that video file."
    try:
        url = urlsplit(source)
        host = url.hostname
        port = url.port or {"rtsp": 554, "rtsps": 322, "https": 443}.get(url.scheme, 80)
    except ValueError:
        host = None
    if not host:
        return ("That address is not valid. Phone (IP Webcam app): http://192.168.1.20:8080/video  "
                "CCTV: rtsp://user:pass@192.168.1.64:554/...")
    try:
        with socket.create_connection((host, port), timeout=timeout):
            pass
    except socket.gaierror:
        return f"Cannot find '{host}'. Check the spelling, or use the device's IP address."
    except socket.timeout:
        return (f"No reply from {host}:{port}. Is the phone/camera on and on the SAME Wi-Fi? "
                "Guest, college or office Wi-Fi often blocks devices from seeing each other - use a phone hotspot instead.")
    except OSError as e:
        if e.errno == errno.ECONNREFUSED:
            return (f"Reached {host}, but nothing is listening on port {port}. "
                    "Is 'Start server' pressed in the IP Webcam app, and is the port right (usually 8080)?")
        if e.errno in (errno.EHOSTUNREACH, errno.ENETUNREACH) and sys.platform == "darwin" and _is_private(host):
            return ("macOS is blocking local network access. System Settings > Privacy & Security > Local Network: "
                    "switch on Terminal (or the app you started NIGRANI from), quit it fully, and start NIGRANI again.")
        if e.errno in (errno.EHOSTUNREACH, errno.ENETUNREACH):
            return f"No route to {host}. This computer and the camera are not on the same network."
        return f"Cannot connect to {host}:{port} ({e.strerror or e})."
    return (f"Connected to {host}:{port}, but it sent no video. Check the path after the port "
            "(/video for IP Webcam) and the username and password.")


def process_stream(rtsp_url, target_fps, confidence_threshold, enabled_classes, overcrowd_threshold=5, bag_alert_seconds=10):
    global running

    rtsp_url = normalize_source(rtsp_url)
    emit("status", {"message": f"Connecting to {rtsp_url}", "state": "connecting"})

    cam = ThreadedCamera(rtsp_url)
    if not cam.isOpened():
        emit("error", {"message": diagnose_network(rtsp_url)})
        return

    cam.start()

    # Wait briefly for first frame only if _open_capture hasn't already grabbed one
    first_frame = None
    for _ in range(30):
        ret, first_frame, _ = cam.read_latest()
        if ret and first_frame is not None:
            break
        time.sleep(0.05)

    if first_frame is None:
        emit("error", {"message": "Stream connected but waiting for video frames..."})
        cam.stop()
        return

    stream_height, stream_width = first_frame.shape[:2]
    display_scale = (960.0 / stream_width) if stream_width > 960 else 1.0
    display_width = int(round(stream_width * display_scale))
    display_height = int(round(stream_height * display_scale))

    emit("connected", {
        "message": "Camera stream connected (Smooth Async Mode).",
        "state": "connected",
        "width": stream_width,
        "height": stream_height,
        "fps": 25.0
    })

    cmd_queue = queue.Queue()
    stdin_thread = threading.Thread(target=_stdin_reader, args=(cmd_queue,), daemon=True)
    stdin_thread.start()

    config_lock = threading.Lock()
    config = {
        "confidence": confidence_threshold,
        "target_fps": max(1, target_fps),
        "enabled_classes": set(enabled_classes),
        "overcrowd": overcrowd_threshold,
        "bag_timer": max(0, bag_alert_seconds),
    }

    state_lock = threading.Lock()
    ai_state = {
        "detections": [],
        "draw_items": [],
        "alerts": [],
        "framesProcessed": 0,
        "inferenceTimeMs": 0,
        "aiFps": 0.0,
        "personCount": 0,
        "vehicleCount": 0,
        "bagCount": 0,
        "maxBagDurationSec": 0.0,
        "bagAlertActive": False,
    }

    coco_names = model.names if model else {}
    bag_match_dist = max(70, int(stream_width * 0.1))

    def _inference_worker():
        face_watch = None
        if FaceWatch is not None:
            try:
                face_watch = FaceWatch()
            except Exception as e:  # noqa: BLE001
                sys.stderr.write(f"[NIGRANI] Face matching failed to start: {e}\n")
        last_face_time = 0.0
        face_boxes = []
        tracked_bags = []
        next_bag_id = 1
        last_ai_seq = -1
        last_ai_time = 0.0
        frames_processed = 0

        while running:
            with config_lock:
                conf_thresh = config["confidence"]
                ai_fps_limit = config["target_fps"]
                cls_set = set(config["enabled_classes"])
                ov_thresh = config["overcrowd"]
                bag_limit_sec = config["bag_timer"]

            ai_interval = 1.0 / max(1, ai_fps_limit)
            now = time.time()
            wait_sec = ai_interval - (now - last_ai_time)
            if wait_sec > 0:
                time.sleep(min(0.015, wait_sec))
                continue

            ret, raw_frame, seq = cam.read_latest()
            if not ret or raw_frame is None or seq == last_ai_seq:
                time.sleep(0.005)
                continue

            last_ai_seq = seq
            last_ai_time = now
            frames_processed += 1

            # Resize for inference and enhance dim CCTV footage
            if stream_width > 960:
                inf_frame = cv2.resize(raw_frame, (960, int(stream_height * (960.0 / stream_width))), interpolation=cv2.INTER_AREA)
            else:
                inf_frame = raw_frame

            inf_frame = _enhance_cctv_frame(inf_frame)
            # Use 960 on GPU for max HD detail; 640 on CPU so inference stays responsive
            infer_imgsz = 960 if (model_device != "cpu" and inf_frame.shape[1] >= 800) else 640

            inf_start = time.time()
            detections = []
            draw_items = []
            person_centers = []
            vehicle_count = 0
            bag_count = 0
            weapon_count = 0
            max_bag_duration = 0.0
            matched_bag_ids = set()
            alerts = []

            bag_enabled = (not cls_set) or ("bag" in cls_set)

            if model is not None:
                results = model.predict(
                    inf_frame,
                    conf=conf_thresh,
                    iou=0.55,
                    agnostic_nms=False,
                    max_det=300,
                    imgsz=infer_imgsz,
                    device=model_device,
                    half=use_half,
                    verbose=False
                )
                inf_ms = round((time.time() - inf_start) * 1000, 1)

                for result in results:
                    boxes = result.boxes
                    if boxes is None:
                        continue

                    for i in range(len(boxes)):
                        cls_id = int(boxes.cls[i].item())
                        conf = float(boxes.conf[i].item())
                        raw_class_name = coco_names.get(cls_id, f"class_{cls_id}").lower()

                        if raw_class_name in WEAPON_CLASSES or raw_class_name == "possible_weapon":
                            class_name = "possible_weapon"
                        elif raw_class_name in BAG_CLASSES or raw_class_name == "bag":
                            class_name = "bag"
                        elif raw_class_name in BIKE_RAW_CLASSES:
                            class_name = "bike"
                        else:
                            class_name = raw_class_name

                        is_vehicle = class_name in VEHICLE_CLASSES or raw_class_name in VEHICLE_CLASSES
                        if cls_set:
                            class_allowed = (
                                class_name in cls_set
                                or raw_class_name in cls_set
                                or (is_vehicle and "vehicle" in cls_set)
                            )
                            if not class_allowed:
                                continue

                        x1, y1, x2, y2 = boxes.xyxy[i].tolist()
                        if stream_width > 960:
                            up_scale = stream_width / 960.0
                            x1, y1, x2, y2 = x1 * up_scale, y1 * up_scale, x2 * up_scale, y2 * up_scale

                        x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)
                        w, h = x2 - x1, y2 - y1
                        if (w * h) < 80:
                            continue
                        cx, cy = x1 + w // 2, y1 + h // 2

                        bag_duration = 0.0
                        bag_over_limit = False

                        if class_name == "person":
                            person_centers.append((cx, cy))
                        elif class_name == "possible_weapon":
                            weapon_count += 1
                        elif class_name in VEHICLE_CLASSES:
                            vehicle_count += 1
                        elif class_name == "bag":
                            bag_count += 1
                            best_bag = None
                            best_dist = bag_match_dist
                            for tb in tracked_bags:
                                if tb["id"] in matched_bag_ids:
                                    continue
                                dist = ((tb["cx"] - cx) ** 2 + (tb["cy"] - cy) ** 2) ** 0.5
                                if dist <= best_dist:
                                    best_dist = dist
                                    best_bag = tb

                            if best_bag is not None:
                                best_bag["cx"] = cx
                                best_bag["cy"] = cy
                                best_bag["last_seen"] = now
                                matched_bag_ids.add(best_bag["id"])
                                bag_duration = now - best_bag["first_seen"]
                            else:
                                new_bag = {
                                    "id": next_bag_id,
                                    "cx": cx,
                                    "cy": cy,
                                    "first_seen": now,
                                    "last_seen": now
                                }
                                next_bag_id += 1
                                tracked_bags.append(new_bag)
                                matched_bag_ids.add(new_bag["id"])
                                bag_duration = 0.0

                            if bag_duration > max_bag_duration:
                                max_bag_duration = bag_duration
                            if bag_limit_sec > 0 and bag_duration >= bag_limit_sec:
                                bag_over_limit = True

                        det_entry = {
                            "class": "possible weapon" if class_name == "possible_weapon" else ("bag" if class_name == "bag" else class_name),
                            "confidence": round(conf, 2),
                            "bbox": {"x": x1, "y": y1, "width": w, "height": h}
                        }
                        if class_name == "bag":
                            det_entry["rawClass"] = raw_class_name
                            det_entry["durationSec"] = round(bag_duration, 1)
                            det_entry["alertTriggered"] = bag_over_limit
                        detections.append(det_entry)

                        if class_name == "possible_weapon":
                            color = (0, 165, 255)
                            label = f"POSSIBLE WEAPON {int(conf * 100)}% (HUMAN VERIFY)"
                        elif class_name == "bag":
                            if bag_over_limit:
                                color = (0, 0, 255)
                                label = f"BAG ALERT {int(conf * 100)}% ({int(bag_duration)}s)"
                            else:
                                color = (255, 200, 0)
                                label = f"BAG ({raw_class_name.upper()}) {int(conf * 100)}% ({int(bag_duration)}s)"
                        elif class_name == "person":
                            color = (0, 255, 0)
                            label = f"PERSON {int(conf * 100)}%"
                        else:
                            color = (255, 180, 0)
                            label = f"{class_name.upper()} {int(conf * 100)}%"

                        draw_items.append((
                            int(x1 * display_scale),
                            int(y1 * display_scale),
                            int(x2 * display_scale),
                            int(y2 * display_scale),
                            color,
                            label
                        ))
            else:
                inf_ms = 0

            if not bag_enabled:
                tracked_bags = []
            else:
                tracked_bags = [tb for tb in tracked_bags if (now - tb["last_seen"]) <= 2.0]

            person_count = len(person_centers)
            if person_count >= ov_thresh:
                alerts.append({
                    "type": "overcrowding",
                    "severity": "critical" if person_count >= ov_thresh * 2 else "warning",
                    "message": f"OVERCROWDING: {person_count} persons detected (threshold: {ov_thresh})"
                })

            bag_alert_active = bag_enabled and bag_limit_sec > 0 and max_bag_duration >= bag_limit_sec
            if bag_alert_active:
                alerts.append({
                    "type": "unattended_bag",
                    "severity": "critical",
                    "durationSec": round(max_bag_duration, 1),
                    "thresholdSec": bag_limit_sec,
                    "message": f"BAG ALERT: Bag in frame for {int(max_bag_duration)}s (limit: {bag_limit_sec}s)"
                })

            if weapon_count > 0:
                alerts.append({
                    "type": "possible_weapon",
                    "severity": "warning",
                    "message": f"POSSIBLE WEAPON: {weapon_count} item(s) detected - human verification required"
                })

            if face_watch is not None and now - last_face_time >= FACE_INTERVAL:
                last_face_time = now
                try:
                    face_boxes, new_alerts = face_watch.check(raw_frame)
                    alerts.extend(new_alerts)
                except Exception as e:  # noqa: BLE001 - never stop the camera over a face check
                    sys.stderr.write(f"[NIGRANI] Face check failed: {e}\n")
                    face_boxes = []
            for fx1, fy1, fx2, fy2, fname, fscore in face_boxes:
                draw_items.append((int(fx1 * display_scale), int(fy1 * display_scale),
                                   int(fx2 * display_scale), int(fy2 * display_scale),
                                   (0, 0, 255), f"WANTED? {fname} {int(fscore * 100)}% - VERIFY"))
                detections.append({"class": "wanted person", "name": fname, "confidence": round(fscore, 2),
                                   "bbox": {"x": fx1, "y": fy1, "width": fx2 - fx1, "height": fy2 - fy1}})

            ai_elapsed = max(0.001, time.time() - now)
            ai_fps = min(round(1.0 / ai_elapsed, 1), float(ai_fps_limit))

            with state_lock:
                ai_state["detections"] = detections
                ai_state["draw_items"] = draw_items
                ai_state["alerts"] = alerts
                ai_state["framesProcessed"] = frames_processed
                ai_state["inferenceTimeMs"] = inf_ms
                ai_state["aiFps"] = ai_fps
                ai_state["personCount"] = person_count
                ai_state["vehicleCount"] = vehicle_count
                ai_state["bagCount"] = bag_count
                ai_state["maxBagDurationSec"] = round(max_bag_duration, 1)
                ai_state["bagAlertActive"] = bag_alert_active

    ai_thread = threading.Thread(target=_inference_worker, daemon=True)
    ai_thread.start()

    stream_interval = 1.0 / 25.0
    last_emit_time = 0.0
    last_sent_seq = -1
    encode_params = [cv2.IMWRITE_JPEG_QUALITY, 60]
    fps_window_start = time.time()
    fps_window_count = 0
    measured_video_fps = 25.0

    while running:
        while True:
            try:
                cmd = cmd_queue.get_nowait()
            except queue.Empty:
                break
            if cmd.get("action") == "stop":
                running = False
                break
            if cmd.get("action") == "update_config":
                with config_lock:
                    if "confidence" in cmd:
                        config["confidence"] = float(cmd["confidence"])
                    if "fps" in cmd:
                        config["target_fps"] = max(1, int(cmd["fps"]))
                    if "classes" in cmd:
                        config["enabled_classes"] = set(cmd["classes"])
                    if "overcrowdThreshold" in cmd:
                        config["overcrowd"] = int(cmd["overcrowdThreshold"])
                    if "bagAlertSeconds" in cmd:
                        config["bag_timer"] = max(0, int(cmd["bagAlertSeconds"]))

        if not running:
            break

        now = time.time()
        wait_emit = stream_interval - (now - last_emit_time)
        if wait_emit > 0:
            time.sleep(min(0.008, wait_emit))
            continue

        ret, raw_frame, seq = cam.read_latest()
        if not ret or raw_frame is None:
            time.sleep(0.005)
            continue

        # Skip redundant re-encode if camera hasn't produced a newer frame yet (unless 0.5s heartbeat elapsed)
        if seq == last_sent_seq and (now - last_emit_time) < 0.5:
            time.sleep(0.004)
            continue

        last_sent_seq = seq
        last_emit_time = now

        if display_scale < 1.0:
            display_frame = cv2.resize(raw_frame, (display_width, display_height), interpolation=cv2.INTER_LINEAR)
        else:
            display_frame = raw_frame.copy()

        with state_lock:
            draw_items = list(ai_state["draw_items"])
            detections = list(ai_state["detections"])
            alerts = list(ai_state["alerts"])
            stats_snapshot = {
                "framesReceived": seq,
                "framesProcessed": ai_state["framesProcessed"],
                "inferenceTimeMs": ai_state["inferenceTimeMs"],
                "aiFps": ai_state["aiFps"],
                "personCount": ai_state["personCount"],
                "vehicleCount": ai_state["vehicleCount"],
                "bagCount": ai_state["bagCount"],
                "maxBagDurationSec": ai_state["maxBagDurationSec"],
                "bagAlertActive": ai_state["bagAlertActive"],
                "detectionCount": len(detections),
            }

        for x1, y1, x2, y2, color, label in draw_items:
            cv2.rectangle(display_frame, (x1, y1), (x2, y2), color, 2)
            (lw, lh), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 2)
            cv2.rectangle(display_frame, (x1, max(0, y1 - lh - 6)), (x1 + lw + 4, max(lh + 6, y1)), color, -1)
            cv2.putText(display_frame, label, (x1 + 2, max(lh + 2, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 0, 0), 2)

        _, buffer = cv2.imencode(".jpg", display_frame, encode_params)
        frame_b64 = base64.b64encode(buffer).decode("utf-8")

        fps_window_count += 1
        win_elapsed = now - fps_window_start
        if win_elapsed >= 1.0:
            measured_video_fps = round(fps_window_count / win_elapsed, 1)
            fps_window_count = 0
            fps_window_start = now

        stats_snapshot["videoFps"] = measured_video_fps
        stats_snapshot["modelName"] = model_name_loaded
        stats_snapshot["device"] = str(model_device)
        stats_snapshot["timestamp"] = time.strftime("%H:%M:%S")

        emit("frame", {
            "image": frame_b64,
            "detections": detections,
            "alerts": alerts,
            "stats": stats_snapshot
        })

    ai_thread.join(timeout=1.0)
    cam.stop()
    emit("status", {"message": "Stream processing stopped.", "state": "stopped"})

def main():
    parser = argparse.ArgumentParser(description="NIGRANI Low Latency AI Processor")
    parser.add_argument("rtsp_url", help="RTSP stream URL or webcam index")
    parser.add_argument("--fps", type=int, default=10)
    parser.add_argument("--confidence", type=float, default=0.5)
    parser.add_argument("--classes", type=str, default="person,vehicle,bag,possible_weapon,dog,cat")
    parser.add_argument("--overcrowd", type=int, default=5)
    parser.add_argument("--bag-timer", type=int, default=10)

    args = parser.parse_args()
    enabled_classes = set(args.classes.split(",")) if args.classes else set()

    if not load_model():
        sys.exit(1)

    try:
        process_stream(args.rtsp_url, args.fps, args.confidence, enabled_classes, args.overcrowd, args.bag_timer)
    except KeyboardInterrupt:
        emit("status", {"message": "Interrupted.", "state": "stopped"})
    except Exception as e:
        emit("error", {"message": f"Fatal error: {str(e)}"})
        traceback.print_exc(file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
