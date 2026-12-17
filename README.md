# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.

## Run it (Windows, macOS, Linux)

Needs Python 3.10+ and Node 18+. The first run installs everything.

- **Windows:** double-click `start.bat`, then open http://localhost:5000
- **macOS / Linux:** run `./start.sh`, then open http://localhost:5050 (macOS keeps port 5000 for AirPlay)

The AI uses an NVIDIA GPU on Windows or Linux, the Apple GPU on a Mac, and the CPU otherwise.

### Phone as a camera

Install **IP Webcam** (Android) and start the server. Add a camera with the address the app shows, plus `/video`, for example `http://192.168.1.20:8080/video`.
A video file path also works as a camera, which is useful for a dependable demo.

## Wanted persons (face watchlist)

In **05 · Wanted Persons**, enter a name and upload a clear, front-on face photo. When that face is seen, NIGRANI:

- draws a red box `WANTED? <name> 91% - VERIFY` on the video;
- raises a **critical** alert with the face photo;
- emails it, if email alerts are on.

**Built to avoid false matches:**
- Only faces looking at the camera are compared. Turned faces of lookalikes score as high as the real person.
- A match needs 3 sightings within 6 s whose average similarity is at least 0.55. To change the bar, set the `NIGRANI_FACE_THRESHOLD` environment variable.
- Every alert says "possible match - verify in person"; a human makes the final call.

**Tips:**
- Add 2–3 photos of each person, under the same name.
- Sharp, well-lit photos work far better than blurry CCTV crops.

The photos and faceprints stay on this computer, in `server/watchlist/`. Face models: OpenCV YuNet and SFace (`server/models/`).
