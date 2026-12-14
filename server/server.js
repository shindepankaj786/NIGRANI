import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// ==========================================
// MULTI-CAMERA & SERVER STATE
// ==========================================
let activeCameras = {
  // cam_id -> { process, config, stats }
};

let sseClients = [];
let globalAlerts = [];
const lastAlertTime = {};

function broadcast(eventName, data) {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  sseClients = sseClients.filter(client => {
    try {
      client.write(payload);
      return true;
    } catch {
      return false;
    }
  });
}

// SSE Stream
app.get('/api/stream', (req, res) => {
  if (req.socket && typeof req.socket.setNoDelay === 'function') {
    req.socket.setNoDelay(true);
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*'
  });

  res.write(`event: status\ndata: ${JSON.stringify({ state: 'connected', message: 'Connected to NIGRANI Stream Hub' })}\n\n`);
  sseClients.push(res);

  req.on('close', () => {
    sseClients = sseClients.filter(c => c !== res);
  });
});

// Start Camera Stream
app.post('/api/connect', (req, res) => {
  const { id = 'cam_default', name, rtspUrl, username, password, fps, confidence, classes, overcrowdThreshold, bagAlertSeconds, showHeatmap, restrictedZone } = req.body;

  if (!rtspUrl) {
    return res.status(400).json({ error: 'RTSP URL or Camera index is required.' });
  }

  let fullUrl = rtspUrl;
  if (username && password && rtspUrl.startsWith('rtsp://')) {
    try {
      const urlObj = new URL(rtspUrl);
      urlObj.username = username;
      urlObj.password = password;
      fullUrl = urlObj.toString();
    } catch {
      fullUrl = rtspUrl.replace('rtsp://', `rtsp://${username}:${password}@`);
    }
  }

  // Kill existing camera process if running for this camera ID
  if (activeCameras[id] && activeCameras[id].process) {
    try { activeCameras[id].process.kill('SIGTERM'); } catch { /* ignore */ }
  }

  const cameraConfig = {
    id,
    name: name || 'CCTV Stream',
    rtspUrl: fullUrl,
    fps: fps || 15,
    confidence: confidence || 0.45,
    classes: classes || 'person,vehicle,bag,possible_weapon,dog,cat',
    overcrowdThreshold: overcrowdThreshold ?? 5,
    bagAlertSeconds: bagAlertSeconds ?? 10,
    showHeatmap: showHeatmap || false,
    restrictedZone: restrictedZone || []
  };

  const args = [
    path.join(__dirname, 'ai_processor.py'),
    fullUrl,
    '--fps', String(cameraConfig.fps),
    '--confidence', String(cameraConfig.confidence),
    '--classes', cameraConfig.classes,
    '--overcrowd', String(cameraConfig.overcrowdThreshold),
    '--bag-timer', String(cameraConfig.bagAlertSeconds)
  ];

  console.log(`[NIGRANI] Starting camera [${id}]: python ${args.join(' ')}`);

  broadcast('status', { id, state: 'connecting', message: `Connecting ${cameraConfig.name}...` });

  try {
    const proc = spawn('python', args, { stdio: ['pipe', 'pipe', 'pipe'] });

    activeCameras[id] = {
      process: proc,
      config: cameraConfig,
      stats: { state: 'connecting', message: 'Initializing process...' }
    };

    let buffer = '';
    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);

          if (msg.type === 'frame') {
            // Push alerts to global alerts list if present (throttled per camera+type)
            if (msg.alerts && msg.alerts.length > 0) {
              const nowMs = Date.now();
              msg.alerts.forEach(a => {
                const key = `${id}:${a.type}`;
                if (!lastAlertTime[key] || nowMs - lastAlertTime[key] >= 4000) {
                  lastAlertTime[key] = nowMs;
                  const newAlert = {
                    id: nowMs + Math.random(),
                    cameraId: id,
                    cameraName: cameraConfig.name,
                    timestamp: new Date().toLocaleTimeString(),
                    ...a
                  };
                  globalAlerts.unshift(newAlert);
                  if (globalAlerts.length > 100) globalAlerts.pop();
                  broadcast('security_alert', newAlert);
                }
              });
            }

            broadcast('frame', {
              cameraId: id,
              image: msg.image,
              detections: msg.detections,
              alerts: msg.alerts || [],
              stats: msg.stats
            });

            activeCameras[id].stats = { state: 'running', ...msg.stats };
          } else if (msg.type === 'status' || msg.type === 'connected') {
            activeCameras[id].stats = { state: msg.state, message: msg.message };
            broadcast('status', { id, ...msg });
          } else if (msg.type === 'error') {
            activeCameras[id].stats = { state: 'error', message: msg.message };
            broadcast('status', { id, state: 'error', message: msg.message });
          }
        } catch { /* parse ignore */ }
      }
    });

    proc.stderr.on('data', (chunk) => {
      console.error(`[AI stderr ${id}] ${chunk.toString().trim()}`);
    });

    proc.on('close', (code) => {
      console.log(`[RakshaNet] Camera [${id}] exited with code ${code}`);
      if (activeCameras[id]) {
        activeCameras[id].stats = { state: 'stopped', message: 'Stream stopped.' };
        broadcast('status', { id, state: 'stopped', message: 'Stream stopped.' });
      }
    });

    res.json({ success: true, camera: cameraConfig });
  } catch (err) {
    res.status(500).json({ error: `Failed to spawn camera process: ${err.message}` });
  }
});

// Update Live Controls (Intrusion zones, Heatmap, Thresholds)
app.post('/api/config', (req, res) => {
  const { id = 'cam_default', confidence, fps, classes, restrictedZone, overcrowdThreshold, bagAlertSeconds, showHeatmap } = req.body;

  const cam = activeCameras[id];
  if (cam && cam.process && cam.process.stdin.writable) {
    const cmd = { action: 'update_config' };
    if (confidence !== undefined) cmd.confidence = confidence;
    if (fps !== undefined) cmd.fps = fps;
    if (classes !== undefined) cmd.classes = classes;
    if (restrictedZone !== undefined) cmd.restrictedZone = restrictedZone;
    if (overcrowdThreshold !== undefined) cmd.overcrowdThreshold = overcrowdThreshold;
    if (bagAlertSeconds !== undefined) cmd.bagAlertSeconds = bagAlertSeconds;
    if (showHeatmap !== undefined) cmd.showHeatmap = showHeatmap;

    cam.process.stdin.write(JSON.stringify(cmd) + '\n');
    res.json({ success: true, message: 'Settings updated.' });
  } else {
    res.status(400).json({ error: 'Camera stream not active.' });
  }
});

// Stop Camera
app.post('/api/stop', (req, res) => {
  const { id = 'cam_default' } = req.body;
  const cam = activeCameras[id];

  if (cam && cam.process) {
    try {
      cam.process.stdin.write(JSON.stringify({ action: 'stop' }) + '\n');
      setTimeout(() => {
        if (cam.process) {
          try { cam.process.kill('SIGTERM'); } catch { /* ignore */ }
        }
      }, 1000);
    } catch {
      try { cam.process.kill('SIGTERM'); } catch { /* ignore */ }
    }
    delete activeCameras[id];
    broadcast('status', { id, state: 'stopped', message: 'Camera stopped.' });
    res.json({ success: true });
  } else {
    res.json({ success: true, message: 'No camera process running.' });
  }
});

// Get Alerts Endpoint
app.get('/api/alerts', (req, res) => {
  res.json(globalAlerts);
});

// Static Production Files
const distPath = path.resolve(__dirname, '../dist');
app.use(express.static(distPath));

app.get('*', (req, res) => {
  if (!req.url.startsWith('/api')) {
    res.sendFile(path.join(distPath, 'index.html'), err => {
      if (err) res.status(404).send('RakshaNet server running. Build with npm run build');
    });
  } else {
    res.status(404).json({ error: 'Endpoint not found' });
  }
});

app.listen(PORT, () => {
  console.log(`\n🛡️  RakshaNet Multi-Camera Intelligence Server running on http://localhost:${PORT}`);
});
