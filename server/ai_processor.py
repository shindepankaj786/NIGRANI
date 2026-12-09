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
import traceback
import os

import cv2
import numpy as np

model = None
running = True

class ThreadedCamera:
    """Zero-latency multithreaded camera reader with atomic frame flushing and auto-reconnect."""
    def __init__(self, src):
        # Configure OpenCV & FFMPEG for zero latency and fast timeouts
        os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = (
            "rtsp_transport;tcp|"
            "analyzeduration;500000|"
            "probesize;500000|"
            "fflags;nobuffer|"
            "flags;low_delay|"
            "max_delay;500000|"
            "stimeout;5000000"
        )
        
        try:
            self.src = int(src)
        except ValueError:
            self.src = src

        self.src_str = str(src)
        self.cap = None
        self.frame = None
        self.grabbed = False
        self.started = False
        self.read_lock = threading.Lock()
        self.last_grab_time = time.time()
        self.reconnecting = False

        self._open_capture()

    def _open_capture(self):
        try:
            if isinstance(self.src, int):
                self.cap = cv2.VideoCapture(self.src)
            else:
                self.cap = cv2.VideoCapture(self.src, cv2.CAP_FFMPEG)
                if not self.cap.isOpened():
                    self.cap = cv2.VideoCapture(self.src, cv2.CAP_ANY)
            
            if self.cap and self.cap.isOpened():
                self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                self.grabbed, self.frame = self.cap.read()
                self.last_grab_time = time.time()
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
                time.sleep(0.5)
                continue

            # Flush queue by grabbing latest frame
            grabbed = self.cap.grab()
            if grabbed:
                consecutive_failures = 0
                ret, frame = self.cap.retrieve()
                if ret and frame is not None:
                    with self.read_lock:
                        self.grabbed = True
                        self.frame = frame
                        self.last_grab_time = time.time()
            else:
                consecutive_failures += 1
                if consecutive_failures > 30 or (time.time() - self.last_grab_time) > 4.0:
                    self._reconnect()

            time.sleep(0.001) # Minimal yield to prevent CPU pin

    def _reconnect(self):
        if self.reconnecting or not running:
            return
        self.reconnecting = True
        try:
            if self.cap:
                self.cap.release()
            time.sleep(0.5)
            self._open_capture()
        except Exception:
            pass
        finally:
            self.reconnecting = False

    def read(self):
        with self.read_lock:
            if not self.grabbed or self.frame is None:
                return False, None
            return True, self.frame.copy()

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
    """Load YOLOv8 small model with fallback to nano."""
    global model
    try:
        from ultralytics import YOLO
        emit("status", {"message": "Loading YOLOv8 AI model...", "state": "loading"})
        try:
            model = YOLO("yolov8s.pt")
        except Exception:
            model = YOLO("yolov8n.pt")
        blank = np.zeros((640, 640, 3), dtype=np.uint8)
        model.predict(blank, verbose=False)
        emit("status", {"message": "YOLOv8 AI Engine ready.", "state": "ready"})
        return True
    except Exception as e:
        emit("error", {"message": f"Failed to load AI model: {str(e)}"})
        traceback.print_exc(file=sys.stderr)
        return False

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

def process_stream(rtsp_url, target_fps, confidence_threshold, enabled_classes):
    global running

    emit("status", {"message": f"Connecting zero-latency stream: {rtsp_url}", "state": "connecting"})

    cam = ThreadedCamera(rtsp_url)
    if not cam.isOpened():
        emit("error", {"message": "Unable to connect to camera stream. Check RTSP URL / index."})
        return

    cam.start()
    time.sleep(0.3)

    ret, first_frame = cam.read()
    if not ret or first_frame is None:
        emit("error", {"message": "Stream connected but waiting for video frames..."})
        cam.stop()
        return

    stream_height, stream_width = first_frame.shape[:2]

    emit("connected", {
        "message": "Camera stream connected (Zero Latency Mode).",
        "state": "connected",
        "width": stream_width,
        "height": stream_height,
        "fps": 30.0
    })

    restricted_zone = [] 
    overcrowd_threshold = 5
    show_heatmap = False
    
    frame_interval = 1.0 / max(1, target_fps)
    last_process_time = 0
    frames_received = 0
    frames_processed = 0

    coco_names = model.names if model else {}

    while running:
        ret, frame = cam.read()
        if not ret or frame is None:
            time.sleep(0.005)
            continue

        frames_received += 1
        now = time.time()

        # Non-blocking stdin check
        try:
            import select
            if sys.platform == "win32":
                import msvcrt
                if msvcrt.kbhit():
                    cmd_line = sys.stdin.readline().strip()
                    if cmd_line:
                        cmd = json.loads(cmd_line)
                        if cmd.get("action") == "stop":
                            running = False
                            break
                        if cmd.get("action") == "update_config":
                            if "confidence" in cmd:
                                confidence_threshold = float(cmd["confidence"])
                            if "fps" in cmd:
                                target_fps = int(cmd["fps"])
                                frame_interval = 1.0 / max(1, target_fps)
                            if "classes" in cmd:
                                enabled_classes = set(cmd["classes"])
                            if "overcrowdThreshold" in cmd:
                                overcrowd_threshold = int(cmd["overcrowdThreshold"])
        except Exception:
            pass

        if (now - last_process_time) < frame_interval:
            continue

        last_process_time = now
        frames_processed += 1

        display_frame = frame.copy()
        inference_frame = frame
        if stream_width > 960:
            scale = 960 / stream_width
            inference_frame = cv2.resize(frame, (960, int(stream_height * scale)))

        inference_start = time.time()
        detections = []
        person_centers = []
        alerts = []

        if model is not None:
            results = model.predict(inference_frame, conf=confidence_threshold, verbose=False)
            inference_time_ms = round((time.time() - inference_start) * 1000, 1)

            for result in results:
                boxes = result.boxes
                if boxes is None:
                    continue

                for i in range(len(boxes)):
                    cls_id = int(boxes.cls[i].item())
                    conf = float(boxes.conf[i].item())
                    raw_class_name = coco_names.get(cls_id, f"class_{cls_id}").lower()
                    
                    WEAPON_CLASSES = {"knife", "scissors", "baseball bat", "handbag", "suitcase"}
                    if raw_class_name in WEAPON_CLASSES or raw_class_name == "possible_weapon":
                        class_name = "possible_weapon"
                    else:
                        class_name = raw_class_name

                    if enabled_classes and class_name not in enabled_classes and raw_class_name not in enabled_classes:
                        continue

                    x1, y1, x2, y2 = boxes.xyxy[i].tolist()
                    if stream_width > 960:
                        scale = stream_width / 960
                        x1, y1, x2, y2 = x1 * scale, y1 * scale, x2 * scale, y2 * scale

                    x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)
                    w, h = x2 - x1, y2 - y1
                    cx, cy = x1 + w // 2, y1 + h // 2

                    if class_name == "person":
                        person_centers.append((cx, cy))

                    detections.append({
                        "class": "possible weapon" if class_name == "possible_weapon" else class_name,
                        "confidence": round(conf, 2),
                        "bbox": {"x": x1, "y": y1, "width": w, "height": h}
                    })

                    # Bounding boxes
                    if class_name == "possible_weapon":
                        color = (0, 165, 255)
                        label = f"POSSIBLE WEAPON {int(conf * 100)}% (HUMAN VERIFY)"
                    elif class_name == "person":
                        color = (0, 255, 0)
                        label = f"PERSON {int(conf * 100)}%"
                    else:
                        color = (255, 180, 0)
                        label = f"{class_name.upper()} {int(conf * 100)}%"

                    cv2.rectangle(display_frame, (x1, y1), (x2, y2), color, 2)
                    (lw, lh), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 2)
                    cv2.rectangle(display_frame, (x1, max(0, y1 - lh - 6)), (x1 + lw + 4, max(lh + 6, y1)), color, -1)
                    cv2.putText(display_frame, label, (x1 + 2, max(lh + 2, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 0, 0), 2)
        else:
            inference_time_ms = 0

        # Fast JPEG encode (quality 55 for instantaneous transport)
        encode_params = [cv2.IMWRITE_JPEG_QUALITY, 55]
        _, buffer = cv2.imencode(".jpg", display_frame, encode_params)
        frame_b64 = base64.b64encode(buffer).decode("utf-8")

        ai_fps = round(1.0 / max(0.001, time.time() - now + (inference_time_ms / 1000)), 1)

        # Overcrowding alert check
        person_count = len(person_centers)
        if person_count >= overcrowd_threshold:
            alerts.append({
                "type": "overcrowding",
                "severity": "critical" if person_count >= overcrowd_threshold * 2 else "warning",
                "message": f"OVERCROWDING: {person_count} persons detected (threshold: {overcrowd_threshold})"
            })

        emit("frame", {
            "image": frame_b64,
            "detections": detections,
            "alerts": alerts,
            "stats": {
                "framesReceived": frames_received,
                "framesProcessed": frames_processed,
                "inferenceTimeMs": inference_time_ms,
                "aiFps": min(ai_fps, target_fps),
                "personCount": person_count,
                "vehicleCount": len(detections) - person_count,
                "detectionCount": len(detections),
                "timestamp": time.strftime("%H:%M:%S")
            }
        })

    cam.stop()
    emit("status", {"message": "Stream processing stopped.", "state": "stopped"})

def main():
    parser = argparse.ArgumentParser(description="NIGRANI Low Latency AI Processor")
    parser.add_argument("rtsp_url", help="RTSP stream URL or webcam index")
    parser.add_argument("--fps", type=int, default=10)
    parser.add_argument("--confidence", type=float, default=0.5)
    parser.add_argument("--classes", type=str, default="person,possible_weapon,dog,cat,car,motorcycle,bicycle")

    args = parser.parse_args()
    enabled_classes = set(args.classes.split(",")) if args.classes else set()

    if not load_model():
        sys.exit(1)

    try:
        process_stream(args.rtsp_url, args.fps, args.confidence, enabled_classes)
    except KeyboardInterrupt:
        emit("status", {"message": "Interrupted.", "state": "stopped"})
    except Exception as e:
        emit("error", {"message": f"Fatal error: {str(e)}"})
        traceback.print_exc(file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
