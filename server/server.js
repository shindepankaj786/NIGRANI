import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Python to run the AI with, on Windows, macOS and Linux: NIGRANI_PYTHON if set, else the
// project's own .venv, else "python" on Windows and "python3" elsewhere.
const PYTHON = (() => {
  if (process.env.NIGRANI_PYTHON) return process.env.NIGRANI_PYTHON;
  const venv = process.platform === 'win32'
    ? path.resolve(__dirname, '..', '.venv', 'Scripts', 'python.exe')
    : path.resolve(__dirname, '..', '.venv', 'bin', 'python');
  if (fs.existsSync(venv)) return venv;
  return process.platform === 'win32' ? 'python' : 'python3';
})();
console.log(`[NIGRANI] Python: ${PYTHON}`);

// Run server/face_watch.py with a command and a JSON payload; resolves to its JSON answer.
function runFaceWatch(command, payload = {}) {
  return new Promise((resolve) => {
    const proc = spawn(PYTHON, [path.join(__dirname, 'face_watch.py'), command], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    proc.stdout.on('data', (d) => { out += d.toString(); });
    proc.stderr.on('data', (d) => { err += d.toString(); });
    proc.on('error', (e) => resolve({ ok: false, error: `Could not start Python: ${e.message}` }));
    proc.on('close', () => {
      try { resolve(JSON.parse(out.trim() || '{}')); }
      catch { resolve({ ok: false, error: err.trim().split('\n').pop() || 'Face tool failed.' }); }
    });
    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });
}

const app = express();
// macOS uses port 5000 for AirPlay Receiver, so NIGRANI uses 5050 there.
const PORT = process.env.PORT || (process.platform === 'darwin' ? 5050 : 5000);

app.use(cors());
app.use(express.json({ limit: '15mb' })); // watchlist photos are sent as base64

// ==========================================
// MULTI-CAMERA & SERVER STATE
// ==========================================
let activeCameras = {
  // cam_id -> { process, config, stats }
};

let sseClients = [];
let globalAlerts = [];
let emailLogs = [];
const lastAlertTime = {};
const lastEmailTime = {};
const emailInFlight = new Set();

let emailConfig = {
  enabled: process.env.NIGRANI_EMAIL_ENABLED === 'true',
  senderEmail: process.env.NIGRANI_SENDER_EMAIL || '',
  senderPassword: process.env.NIGRANI_EMAIL_PASSWORD || '',
  recipientEmail: process.env.NIGRANI_RECIPIENT_EMAIL || '',
  smtpHost: process.env.NIGRANI_SMTP_HOST || '',
  smtpPort: Number(process.env.NIGRANI_SMTP_PORT) || 587,
  cooldownSec: 30
};

// Email settings are saved in server/email_config.json (this computer only, not in git),
// so a restart does not silently switch alert emails off.
const EMAIL_CONFIG_FILE = path.join(__dirname, 'email_config.json');
try {
  if (fs.existsSync(EMAIL_CONFIG_FILE)) {
    emailConfig = { ...emailConfig, ...JSON.parse(fs.readFileSync(EMAIL_CONFIG_FILE, 'utf8')) };
    console.log(`[NIGRANI Email] Loaded saved settings (alerts ${emailConfig.enabled ? 'ON' : 'OFF'})`);
  }
} catch (e) { console.error(`[NIGRANI Email] Could not read saved settings: ${e.message}`); }
function saveEmailConfig() {
  try { fs.writeFileSync(EMAIL_CONFIG_FILE, JSON.stringify(emailConfig, null, 1), { mode: 0o600 }); }
  catch (e) { console.error(`[NIGRANI Email] Could not save settings: ${e.message}`); }
}

function getSafeEmailConfig() {
  return {
    enabled: emailConfig.enabled,
    senderEmail: emailConfig.senderEmail,
    recipientEmail: emailConfig.recipientEmail,
    smtpHost: emailConfig.smtpHost,
    smtpPort: emailConfig.smtpPort,
    cooldownSec: emailConfig.cooldownSec,
    hasPassword: Boolean(emailConfig.senderPassword)
  };
}

function sendEmailViaPython(payload) {
  return new Promise((resolve) => {
    const scriptPath = path.join(__dirname, 'email_notifier.py');
    const proc = spawn(PYTHON, [scriptPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });

    proc.on('close', (code) => {
      try {
        const parsed = JSON.parse(stdout.trim() || '{}');
        if (parsed.ok) return resolve({ ok: true });
        return resolve({ ok: false, error: parsed.error || stderr.trim() || `Exit code ${code}` });
      } catch {
        return resolve({ ok: false, error: stderr.trim() || stdout.trim() || `Exit code ${code}` });
      }
    });

    proc.on('error', (err) => {
      resolve({ ok: false, error: err.message });
    });

    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });
}

async function dispatchAlertEmail(alert, imageBase64 = '') {
  if (!emailConfig.enabled || !emailConfig.senderEmail) return;

  // one email per camera + alert type (+ person, so two wanted people both get emailed) per cooldown
  const key = `${alert.cameraId || 'cam'}:${alert.type || 'alert'}:${alert.personName || ''}`;
  const nowMs = Date.now();
  const cooldownMs = Math.max(5, Number(emailConfig.cooldownSec) || 30) * 1000;

  if (emailInFlight.has(key)) return;
  if (lastEmailTime[key] && (nowMs - lastEmailTime[key]) < cooldownMs) return;

  emailInFlight.add(key);
  lastEmailTime[key] = nowMs;

  const target = emailConfig.recipientEmail || emailConfig.senderEmail;
  const result = await sendEmailViaPython({
    senderEmail: emailConfig.senderEmail,
    senderPassword: emailConfig.senderPassword,
    recipientEmail: target,
    smtpHost: emailConfig.smtpHost,
    smtpPort: emailConfig.smtpPort,
    alert,
    imageBase64
  });

  emailInFlight.delete(key);

  const entry = {
    id: Date.now() + Math.random(),
    timestamp: new Date().toLocaleTimeString(),
    to: target,
    from: emailConfig.senderEmail,
    alertType: alert.type,
    cameraName: alert.cameraName,
    ok: result.ok,
    error: result.error || null
  };

  emailLogs.unshift(entry);
  if (emailLogs.length > 20) emailLogs.pop();
  broadcast('email_status', entry);

  if (!result.ok) {
    console.error(`[NIGRANI Email] Failed to send alert email: ${result.error}`);
  } else {
    console.log(`[NIGRANI Email] Alert email sent from ${emailConfig.senderEmail} to ${target}`);
  }
}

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

  console.log(`[NIGRANI] Starting camera [${id}]: ${PYTHON} ${args.join(' ')}`);

  broadcast('status', { id, state: 'connecting', message: `Connecting ${cameraConfig.name}...` });

  try {
    const proc = spawn(PYTHON, args, { stdio: ['pipe', 'pipe', 'pipe'] });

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
                const key = `${id}:${a.type}:${a.personName || ''}`;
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
                  dispatchAlertEmail(newAlert, msg.image || '');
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
// ---- Watchlist (wanted persons). Photos and faceprints stay in server/watchlist/ on this computer.
app.get('/api/watchlist', async (req, res) => {
  res.json(await runFaceWatch('list'));
});

app.post('/api/watchlist', async (req, res) => {
  const { name, imageBase64 } = req.body || {};
  const result = await runFaceWatch('enroll', { name, imageBase64 });
  res.status(result.ok ? 200 : 400).json(result);
});

app.delete('/api/watchlist/:id', async (req, res) => {
  res.json(await runFaceWatch('remove', { id: req.params.id }));
});

app.get('/api/alerts', (req, res) => {
  res.json(globalAlerts);
});

// Email Alert Pipeline Endpoints
app.get('/api/email-config', (req, res) => {
  res.json(getSafeEmailConfig());
});

app.post('/api/email-config', (req, res) => {
  const { enabled, senderEmail, senderPassword, recipientEmail, smtpHost, smtpPort, cooldownSec } = req.body || {};

  if (senderEmail !== undefined) emailConfig.senderEmail = String(senderEmail).trim();
  if (recipientEmail !== undefined) emailConfig.recipientEmail = String(recipientEmail).trim();
  if (smtpHost !== undefined) emailConfig.smtpHost = String(smtpHost).trim();
  if (smtpPort !== undefined && smtpPort !== '') emailConfig.smtpPort = Number(smtpPort) || 587;
  if (cooldownSec !== undefined && cooldownSec !== '') emailConfig.cooldownSec = Math.max(5, Number(cooldownSec) || 30);
  if (typeof senderPassword === 'string' && senderPassword.length > 0) {
    emailConfig.senderPassword = senderPassword;
  }
  if (enabled !== undefined) emailConfig.enabled = Boolean(enabled);

  if (emailConfig.enabled && !emailConfig.senderEmail) {
    emailConfig.enabled = false;
    return res.status(400).json({ error: 'Sender email address is required to enable email alerts.', config: getSafeEmailConfig() });
  }

  saveEmailConfig();
  res.json({ success: true, config: getSafeEmailConfig() });
});

app.post('/api/email-test', async (req, res) => {
  const body = req.body || {};
  const senderEmail = (body.senderEmail !== undefined ? String(body.senderEmail) : emailConfig.senderEmail).trim();
  const senderPassword = (typeof body.senderPassword === 'string' && body.senderPassword.length > 0)
    ? body.senderPassword
    : emailConfig.senderPassword;
  const recipientEmail = (body.recipientEmail !== undefined ? String(body.recipientEmail) : emailConfig.recipientEmail).trim() || senderEmail;
  const smtpHost = (body.smtpHost !== undefined ? String(body.smtpHost) : emailConfig.smtpHost).trim();
  const smtpPort = Number(body.smtpPort || emailConfig.smtpPort) || 587;

  if (!senderEmail) {
    return res.status(400).json({ error: 'Enter a sender email address first.' });
  }

  const result = await sendEmailViaPython({
    senderEmail,
    senderPassword,
    recipientEmail,
    smtpHost,
    smtpPort,
    alert: {
      cameraName: 'NIGRANI System Test',
      type: 'test_alert',
      severity: 'warning',
      timestamp: new Date().toLocaleTimeString(),
      message: 'Test alert from NIGRANI email notification pipeline.'
    }
  });

  if (!result.ok) {
    return res.status(400).json({ ok: false, error: result.error });
  }

  // A working test means these are the right settings: keep them and switch alert emails on.
  Object.assign(emailConfig, { senderEmail, senderPassword, recipientEmail, smtpHost, smtpPort, enabled: true });
  saveEmailConfig();
  res.json({
    ok: true,
    message: `Test email sent from ${senderEmail} to ${recipientEmail}. Alert emails are now ON (max one per alert type every ${emailConfig.cooldownSec}s).`,
    config: getSafeEmailConfig()
  });
});

app.get('/api/email-logs', (req, res) => {
  res.json(emailLogs);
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
