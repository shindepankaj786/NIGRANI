"""
NIGRANI wanted-person detection: face matching against a local watchlist.

* YuNet (230 KB) finds faces and five landmarks; SFace (37 MB) turns a face into a
  128-number "faceprint". Both run through OpenCV, on CPU, on Windows, macOS and Linux.
* Built to avoid false matches (a friend seen from below once matched the enrolled person):
  - only faces looking roughly at the camera are compared (judged from the landmarks);
  - a match needs 3 agreeing sightings within 6 s whose average similarity is >= 0.55;
  - every alert says "possible match - verify in person". A human makes the final call.
* Everything stays on this computer: photos and faceprints live in server/watchlist/.

Also a small command-line tool the Node server uses to manage the watchlist:
    python face_watch.py enroll   (stdin: {"name": "...", "imageBase64": "..."})
    python face_watch.py remove   (stdin: {"id": "..."})
    python face_watch.py list
Each prints one JSON object.
"""
import base64
import json
import os
import sys
import time
import uuid

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, "models")
WATCHLIST_DIR = os.path.join(HERE, "watchlist")
INDEX = os.path.join(WATCHLIST_DIR, "index.json")

MATCH_THRESHOLD = float(os.environ.get("NIGRANI_FACE_THRESHOLD", "0.55"))
SIGHTINGS = 3          # agreeing sightings needed before an alert
WINDOW = 6.0           # ... within this many seconds
MIN_FACE = 56          # pixels; smaller faces are too blurry to identify anyone
REPEAT_ALERT = 30.0    # seconds: a wanted person still in view is reported again this often


def frontal(row) -> bool:
    """True when a YuNet face looks roughly at the camera (eyes level, nose centred)."""
    rex, rey, lex, ley, nx, ny, rmx, rmy, lmx, lmy = (float(v) for v in row[4:14])
    eye_dx = abs(lex - rex)
    if eye_dx < 1:
        return False
    eye_y, mouth_y = (rey + ley) / 2, (rmy + lmy) / 2
    yaw = abs(nx - (rex + lex) / 2) / eye_dx
    roll = abs(ley - rey) / eye_dx
    span = mouth_y - eye_y
    pitch = (ny - eye_y) / span if span > 1 else 0.0
    return yaw <= 0.25 and roll <= 0.25 and 0.3 <= pitch <= 0.75


class FaceEngine:
    def __init__(self):
        self.detector = cv2.FaceDetectorYN.create(
            os.path.join(MODELS, "face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.8, 0.3, 5000)
        self.recognizer = cv2.FaceRecognizerSF.create(
            os.path.join(MODELS, "face_recognition_sface_2021dec.onnx"), "")

    def detect(self, img):
        h, w = img.shape[:2]
        self.detector.setInputSize((w, h))
        _, faces = self.detector.detect(img)
        if faces is None:
            return []
        return [f for f in faces if min(f[2], f[3]) >= MIN_FACE]

    def embed(self, img, face):
        aligned = self.recognizer.alignCrop(img, face)
        vec = self.recognizer.feature(aligned).flatten().astype(np.float32)
        return vec / (np.linalg.norm(vec) + 1e-9)


# ------------------------------------------------------------------ watchlist storage
def _load_index():
    try:
        with open(INDEX, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return []


def _save_index(items):
    os.makedirs(WATCHLIST_DIR, exist_ok=True)
    tmp = INDEX + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(items, fh, indent=1)
    os.replace(tmp, INDEX)


def _decode(b64):
    if "," in b64[:100]:
        b64 = b64.split(",", 1)[1]
    data = np.frombuffer(base64.b64decode(b64), np.uint8)
    return cv2.imdecode(data, cv2.IMREAD_COLOR)


def enroll(name, image_b64):
    name = " ".join(str(name or "").split())[:60]
    if not name:
        return {"ok": False, "error": "Enter a name."}
    img = _decode(image_b64 or "")
    if img is None:
        return {"ok": False, "error": "That file is not a picture."}
    if max(img.shape[:2]) > 1600:
        s = 1600 / max(img.shape[:2])
        img = cv2.resize(img, None, fx=s, fy=s)
    engine = FaceEngine()
    faces = engine.detect(img)
    if not faces:
        return {"ok": False, "error": "No clear face found. Use a sharp, front-on photo."}
    face = max(faces, key=lambda f: f[2] * f[3])  # the biggest face in the photo
    vec = engine.embed(img, face)
    pid = uuid.uuid4().hex[:10]
    x, y, w, h = (int(v) for v in face[:4])
    pad = int(0.35 * w)
    crop = img[max(0, y - pad):y + h + pad, max(0, x - pad):x + w + pad]
    os.makedirs(WATCHLIST_DIR, exist_ok=True)
    cv2.imwrite(os.path.join(WATCHLIST_DIR, f"{pid}.jpg"), crop)
    np.save(os.path.join(WATCHLIST_DIR, f"{pid}.npy"), vec)
    items = _load_index()
    items.append({"id": pid, "name": name, "added": time.strftime("%Y-%m-%d %H:%M"),
                  "frontal": bool(frontal(face))})
    _save_index(items)
    note = "" if frontal(face) else " The face is turned: a front-on photo matches better."
    return {"ok": True, "id": pid, "message": f"{name} added to the watchlist.{note}"}


def remove(pid):
    items = [i for i in _load_index() if i["id"] != pid]
    _save_index(items)
    for ext in (".jpg", ".npy"):
        try:
            os.remove(os.path.join(WATCHLIST_DIR, f"{pid}{ext}"))
        except OSError:
            pass
    return {"ok": True}


def listing():
    out = []
    for i in _load_index():
        try:
            with open(os.path.join(WATCHLIST_DIR, f"{i['id']}.jpg"), "rb") as fh:
                photo = "data:image/jpeg;base64," + base64.b64encode(fh.read()).decode()
        except OSError:
            photo = ""
        out.append({**i, "photo": photo})
    return {"ok": True, "items": out}


# ------------------------------------------------------------------ live matching
class FaceWatch:
    """Used by ai_processor.py. Re-reads the watchlist when it changes."""

    def __init__(self):
        self.engine = FaceEngine()
        self._mtime = None
        self._checked = 0.0
        self.people = []          # [{id, name}]
        self.matrix = np.zeros((0, 128), np.float32)
        self.votes = {}           # person id -> [(time, score)]
        self.last_alert = {}      # person id -> time of last alert
        self._reload()

    def _reload(self):
        now = time.time()
        if now - self._checked < 2.0:
            return
        self._checked = now
        try:
            mtime = os.path.getmtime(INDEX)
        except OSError:
            mtime = None
        if mtime == self._mtime:
            return
        self._mtime = mtime
        people, vecs = [], []
        for i in _load_index():
            try:
                vecs.append(np.load(os.path.join(WATCHLIST_DIR, f"{i['id']}.npy")))
                people.append(i)
            except OSError:
                continue
        self.people = people
        self.matrix = np.stack(vecs) if vecs else np.zeros((0, 128), np.float32)

    def check(self, frame):
        """Returns (draw boxes, alerts). Boxes: (x1, y1, x2, y2, name, score) in frame pixels."""
        self._reload()
        if not self.people:
            return [], []
        now = time.time()
        boxes, alerts = [], []
        for face in self.engine.detect(frame):
            if not frontal(face):
                continue  # turned faces: lookalikes score as high as the real person
            vec = self.engine.embed(frame, face)
            sims = self.matrix @ vec
            best = int(np.argmax(sims))
            score = float(sims[best])
            if score < MATCH_THRESHOLD - 0.05:
                continue
            person = self.people[best]
            pid = person["name"].lower()  # several photos of one person all count as that person
            votes = [v for v in self.votes.get(pid, []) if now - v[0] < WINDOW] + [(now, score)]
            self.votes[pid] = votes
            avg = sum(s for _, s in votes) / len(votes)
            if len(votes) < SIGHTINGS or avg < MATCH_THRESHOLD:
                continue
            x, y, w, h = (int(v) for v in face[:4])
            boxes.append((x, y, x + w, y + h, person["name"], avg))
            if now - self.last_alert.get(pid, 0) >= REPEAT_ALERT:  # still there: alert (and email) again
                self.last_alert[pid] = now
                pad = int(0.35 * w)
                crop = frame[max(0, y - pad):y + h + pad, max(0, x - pad):x + w + pad]
                ok, buf = cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 85])
                alerts.append({
                    "type": "wanted_person",
                    "severity": "critical",
                    "personName": person["name"],
                    "score": round(avg, 3),
                    "faceImage": ("data:image/jpeg;base64," + base64.b64encode(buf).decode()) if ok else "",
                    "message": f"WANTED PERSON: possible match {person['name']} ({avg:.0%} similar) "
                               "- verify identity in person before acting",
                })
        return boxes, alerts


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "list"
    try:
        payload = json.loads(sys.stdin.read() or "{}") if cmd in ("enroll", "remove") else {}
        if cmd == "enroll":
            result = enroll(payload.get("name"), payload.get("imageBase64"))
        elif cmd == "remove":
            result = remove(str(payload.get("id", "")))
        else:
            result = listing()
    except Exception as e:  # noqa: BLE001 - report to the server instead of crashing
        result = {"ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(result))
