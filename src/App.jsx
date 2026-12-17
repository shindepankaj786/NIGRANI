import { useState, useEffect, useRef, useCallback } from 'react';
import Watchlist from './Watchlist';

const Icons = {
  Eye: () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  Camera: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m16 3 3.324 4.317A2 2 0 0 0 20.875 8H22a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1h1.125a2 2 0 0 0 1.551-.683L7 3" />
      <circle cx="12" cy="14" r="4" />
    </svg>
  ),
  Grid: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  ),
  Plus: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  ),
  Play: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="5,3 19,12 5,21" />
    </svg>
  ),
  Square: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
      <rect x="4" y="4" width="16" height="16" rx="2" />
    </svg>
  ),
  Refresh: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 21h5v-5" />
    </svg>
  ),
  Download: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  )
};

const DETECTION_CLASSES = [
  { name: 'person', label: 'Person', initial: true },
  { name: 'vehicle', label: 'Vehicle (All)', initial: true },
  { name: 'bag', label: 'Bag (Any)', initial: true },
  { name: 'possible_weapon', label: 'Possible Weapon*', initial: true },
  { name: 'dog', label: 'Dog', initial: false },
  { name: 'cat', label: 'Cat', initial: false },
];

const VEHICLE_CLASSES = new Set([
  'car', 'sedan', 'suv', 'taxi', 'cab',
  'motorcycle', 'bike', 'motorbike', 'scooter',
  'bus', 'truck', 'tempo', 'van', 'pickup',
  'auto', 'autorickshaw', 'rickshaw', 'tractor',
  'bicycle', 'train'
]);

export default function App() {
  const [cameras, setCameras] = useState([
    { id: 'cam_1', name: 'Main Entrance', url: '0' },
    { id: 'cam_2', name: 'RTSP Sample', url: 'rtsp://wowzaec2demo.streamlock.net/vod/mp4:BigBuckBunny_115k.mp4' },
  ]);
  const [activeCamId, setActiveCamId] = useState('cam_1');
  const [viewMode, setViewMode] = useState('single');

  const [cameraName, setCameraName] = useState('Main Entrance');
  const [rtspUrl, setRtspUrl] = useState('0');

  const [showAddModal, setShowAddModal] = useState(false);
  const [newCamName, setNewCamName] = useState('');
  const [newCamUrl, setNewCamUrl] = useState('');

  const [confidence, setConfidence] = useState(0.5);
  const [targetFps, setTargetFps] = useState(10);
  const [overcrowdThreshold, setOvercrowdThreshold] = useState(5);
  const [bagAlertSeconds, setBagAlertSeconds] = useState(10);
  const [enabledClasses, setEnabledClasses] = useState(
    () => new Set(DETECTION_CLASSES.filter(c => c.initial).map(c => c.name))
  );

  const [cameraFeeds, setCameraFeeds] = useState({});
  const [detectionLog, setDetectionLog] = useState([]);
  const [alertLog, setAlertLog] = useState([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [snapshotData, setSnapshotData] = useState(null);
  const [showDebug, setShowDebug] = useState(false);

  // Email Alert Pipeline State
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [senderEmail, setSenderEmail] = useState('');
  const [senderPassword, setSenderPassword] = useState('');
  const [hasSavedPassword, setHasSavedPassword] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState(587);
  const [emailCooldownSec, setEmailCooldownSec] = useState(30);
  const [emailNotice, setEmailNotice] = useState(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [lastEmailStatus, setLastEmailStatus] = useState(null);

  const eventSourceRef = useRef(null);
  const activeCamIdRef = useRef(activeCamId);
  activeCamIdRef.current = activeCamId;

  useEffect(() => {
    const found = cameras.find(c => c.id === activeCamId);
    if (found) {
      setCameraName(found.name);
      setRtspUrl(found.url);
    }
  }, [activeCamId, cameras]);

  const connectSSE = useCallback(() => {
    if (eventSourceRef.current) eventSourceRef.current.close();
    const es = new EventSource('/api/stream');

    es.addEventListener('status', (e) => {
      try {
        const data = JSON.parse(e.data);
        if (!data.id) return;
        setCameraFeeds(prev => ({
          ...prev,
          [data.id]: {
            ...(prev[data.id] || {}),
            state: data.state || 'connecting',
            message: data.message || '',
            width: data.width || prev[data.id]?.width,
            height: data.height || prev[data.id]?.height,
            videoFps: data.fps || prev[data.id]?.videoFps,
          }
        }));
      } catch { /* ignore */ }
    });

    es.addEventListener('frame', (e) => {
      try {
        const data = JSON.parse(e.data);
        const camId = data.cameraId || activeCamIdRef.current;

        setCameraFeeds(prev => ({
          ...prev,
          [camId]: {
            ...(prev[camId] || {}),
            image: `data:image/jpeg;base64,${data.image}`,
            detections: data.detections || [],
            alerts: data.alerts || [],
            stats: data.stats || {},
            state: 'running'
          }
        }));

        if (camId === activeCamIdRef.current && data.detections?.length > 0) {
          setDetectionLog(prev => {
            const entries = data.detections.map(d => ({
              id: `${Date.now()}-${Math.random()}`,
              class: d.rawClass ? `${d.class} (${d.rawClass})` : d.class,
              confidence: d.confidence,
              durationSec: d.durationSec,
              timestamp: data.stats?.timestamp || new Date().toLocaleTimeString()
            }));
            return [...entries, ...prev].slice(0, 25);
          });
        }
      } catch { /* ignore */ }
    });

    es.addEventListener('security_alert', (e) => {
      try {
        const alert = JSON.parse(e.data);
        setAlertLog(prev => [alert, ...prev].slice(0, 10));
      } catch { /* ignore */ }
    });

    es.addEventListener('email_status', (e) => {
      try {
        const status = JSON.parse(e.data);
        setLastEmailStatus(status);
      } catch { /* ignore */ }
    });

    eventSourceRef.current = es;
  }, []);

  useEffect(() => {
    connectSSE();
    fetch('/api/email-config')
      .then(r => r.ok ? r.json() : null)
      .then(cfg => {
        if (!cfg) return;
        setEmailEnabled(Boolean(cfg.enabled));
        setSenderEmail(cfg.senderEmail || '');
        setRecipientEmail(cfg.recipientEmail || '');
        setSmtpHost(cfg.smtpHost || '');
        setSmtpPort(cfg.smtpPort || 587);
        setEmailCooldownSec(cfg.cooldownSec || 30);
        setHasSavedPassword(Boolean(cfg.hasPassword));
      })
      .catch(() => {});
    return () => {
      if (eventSourceRef.current) eventSourceRef.current.close();
    };
  }, [connectSSE]);

  const sendConfigUpdate = useCallback(async (camId) => {
    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: camId,
          confidence,
          fps: targetFps,
          classes: Array.from(enabledClasses),
          overcrowdThreshold,
          bagAlertSeconds
        })
      });
    } catch { /* ignore */ }
  }, [confidence, targetFps, enabledClasses, overcrowdThreshold, bagAlertSeconds]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (cameraFeeds[activeCamId]?.state === 'running') {
        sendConfigUpdate(activeCamId);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [activeCamId, cameraFeeds, sendConfigUpdate]);

  const handleConnectCamera = async (camId = activeCamId, name = cameraName, url = rtspUrl) => {
    if (!url.trim()) {
      setErrorMessage('Enter an RTSP URL or webcam index (e.g. 0).');
      return;
    }
    setErrorMessage('');
    setCameraFeeds(prev => ({
      ...prev,
      [camId]: { ...(prev[camId] || {}), state: 'connecting', message: 'Connecting...' }
    }));

    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: camId,
          name,
          rtspUrl: url.trim(),
          fps: targetFps,
          confidence,
          classes: Array.from(enabledClasses).join(','),
          overcrowdThreshold,
          bagAlertSeconds
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Unable to connect to camera stream.');
      } else {
        setTimeout(() => sendConfigUpdate(camId), 1200);
      }
    } catch (err) {
      setErrorMessage(`Unable to connect to camera stream (${err.message}).`);
    }
  };

  const handleStopCamera = async (camId = activeCamId) => {
    try {
      await fetch('/api/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: camId })
      });
      setCameraFeeds(prev => {
        const next = { ...prev };
        delete next[camId];
        return next;
      });
    } catch { /* ignore */ }
  };

  const handleAddCamera = (e) => {
    e.preventDefault();
    if (!newCamName.trim() || !newCamUrl.trim()) return;
    const id = `cam_${Date.now()}`;
    const cam = { id, name: newCamName.trim(), url: newCamUrl.trim() };
    setCameras(prev => [...prev, cam]);
    setActiveCamId(id);
    setShowAddModal(false);
    setNewCamName('');
    setNewCamUrl('');
    handleConnectCamera(id, cam.name, cam.url);
  };

  const handleRemoveCamera = (e, camId) => {
    e.stopPropagation();
    if (cameras.length <= 1) return;
    handleStopCamera(camId);
    setCameras(prev => {
      const remaining = prev.filter(c => c.id !== camId);
      if (activeCamId === camId && remaining[0]) {
        setActiveCamId(remaining[0].id);
      }
      return remaining;
    });
  };

  const toggleClass = (name) => {
    setEnabledClasses(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const handleSaveEmailConfig = async (nextEnabled = emailEnabled) => {
    setEmailBusy(true);
    setEmailNotice(null);
    try {
      const res = await fetch('/api/email-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: nextEnabled,
          senderEmail: senderEmail.trim(),
          senderPassword,
          recipientEmail: recipientEmail.trim(),
          smtpHost: smtpHost.trim(),
          smtpPort: Number(smtpPort) || 587,
          cooldownSec: Number(emailCooldownSec) || 30
        })
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.config) setEmailEnabled(Boolean(data.config.enabled));
        setEmailNotice({ ok: false, text: data.error || 'Failed to save email settings.' });
      } else {
        setEmailEnabled(Boolean(data.config.enabled));
        setHasSavedPassword(Boolean(data.config.hasPassword));
        setSenderPassword('');
        setEmailNotice({
          ok: true,
          text: data.config.enabled
            ? `Active: alerts email from ${data.config.senderEmail}`
            : 'Email settings saved (currently paused).'
        });
      }
    } catch (err) {
      setEmailNotice({ ok: false, text: err.message });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleSendTestEmail = async () => {
    setEmailBusy(true);
    setEmailNotice(null);
    try {
      const res = await fetch('/api/email-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderEmail: senderEmail.trim(),
          senderPassword,
          recipientEmail: recipientEmail.trim(),
          smtpHost: smtpHost.trim(),
          smtpPort: Number(smtpPort) || 587
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setEmailNotice({ ok: false, text: data.error || 'Test email failed.' });
      } else {
        setEmailNotice({ ok: true, text: data.message || 'Test email sent.' });
        if (data.config) { setEmailEnabled(Boolean(data.config.enabled)); setHasSavedPassword(Boolean(data.config.hasPassword)); }
      }
    } catch (err) {
      setEmailNotice({ ok: false, text: err.message });
    } finally {
      setEmailBusy(false);
    }
  };

  const activeFeed = cameraFeeds[activeCamId] || {};
  const isRunning = activeFeed.state === 'running' && Boolean(activeFeed.image);
  const isConnecting = activeFeed.state === 'connecting';
  const activeDetections = activeFeed.detections || [];
  const activeStats = activeFeed.stats || {};

  const personCount = activeDetections.filter(d => d.class.toLowerCase() === 'person').length;
  const vehicleCount = activeDetections.filter(d => VEHICLE_CLASSES.has(d.class.toLowerCase())).length;
  const bagCount = activeDetections.filter(d => d.class.toLowerCase() === 'bag').length;
  const weaponCount = activeDetections.filter(d => d.class.toLowerCase().includes('weapon')).length;
  const totalCount = activeDetections.length;
  const latestDetection = activeDetections[0] || null;
  const maxBagDurationSec = activeStats.maxBagDurationSec || 0;
  const isOvercrowded = isRunning && personCount >= overcrowdThreshold;
  const isBagAlert = isRunning && enabledClasses.has('bag') && bagAlertSeconds > 0 && (activeStats.bagAlertActive || maxBagDurationSec >= bagAlertSeconds);

  const statusText = isRunning ? 'Detection Running' : isConnecting ? 'Connecting...' : 'Standby';
  const statusClass = isRunning ? 'status-pill--live' : isConnecting ? 'status-pill--connecting' : '';

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="brand">
          <div className="brand__mark"><Icons.Eye /></div>
          <div className="brand__text">
            <span className="brand__name">NIGRANI</span>
            <span className="brand__sub">AI-Powered CCTV Intelligence &amp; Real-Time Detection</span>
          </div>
        </div>

        <div className="view-tabs" role="tablist" aria-label="View mode">
          <button
            type="button"
            className={`view-tab ${viewMode === 'single' ? 'view-tab--active' : ''}`}
            onClick={() => setViewMode('single')}
          >
            <Icons.Camera /> Single View
          </button>
          <button
            type="button"
            className={`view-tab ${viewMode === 'grid' ? 'view-tab--active' : ''}`}
            onClick={() => setViewMode('grid')}
          >
            <Icons.Grid /> Multi-Camera ({cameras.length})
          </button>
        </div>

        <div className="header__right">
          <div className={`status-pill ${statusClass}`}>
            <span className="status-pill__dot" />
            <span>{statusText}</span>
          </div>
        </div>
      </header>

      {/* Main 3-Pane Workspace */}
      <div className="workspace">
        {/* Left Controls */}
        <aside className="panel panel--left">
          <div className="section">
            <div className="section__header">
              <span className="section__title">01 · Camera Feeds</span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setShowAddModal(true)}>
                <Icons.Plus /> Add
              </button>
            </div>

            <div className="cam-list">
              {cameras.map(cam => {
                const live = Boolean(cameraFeeds[cam.id]?.image);
                const active = cam.id === activeCamId;
                return (
                  <div
                    key={cam.id}
                    className={`cam-item ${active ? 'cam-item--active' : ''}`}
                    onClick={() => setActiveCamId(cam.id)}
                  >
                    <span className="cam-item__name">{cam.name}</span>
                    <span className="cam-item__right">
                      <span className={`cam-badge ${live ? 'cam-badge--live' : ''}`}>
                        {live ? 'LIVE' : 'OFF'}
                      </span>
                      {cameras.length > 1 && (
                        <button
                          type="button"
                          className="icon-btn"
                          title="Remove camera"
                          onClick={(e) => handleRemoveCamera(e, cam.id)}
                        >
                          ×
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="cam-config-box">
              <div className="field">
                <label className="field__label" htmlFor="cam-name">Camera Name</label>
                <input
                  id="cam-name"
                  className="input"
                  type="text"
                  value={cameraName}
                  onChange={e => {
                    const val = e.target.value;
                    setCameraName(val);
                    setCameras(prev => prev.map(c => c.id === activeCamId ? { ...c, name: val } : c));
                  }}
                />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="rtsp-url">RTSP URL / Index</label>
                <input
                  id="rtsp-url"
                  className="input input--mono"
                  type="text"
                  placeholder="Phone: 192.168.1.20:8080  ·  CCTV: rtsp://...  ·  Webcam: 0"
                  value={rtspUrl}
                  onChange={e => {
                    const val = e.target.value;
                    setRtspUrl(val);
                    setCameras(prev => prev.map(c => c.id === activeCamId ? { ...c, url: val } : c));
                  }}
                />
              </div>

              <div className="btn-row">
                {!isRunning ? (
                  <button type="button" className="btn btn--primary" onClick={() => handleConnectCamera()}>
                    <Icons.Play /> Connect
                  </button>
                ) : (
                  <button type="button" className="btn btn--danger" onClick={() => handleStopCamera()}>
                    <Icons.Square /> Stop
                  </button>
                )}
                <button type="button" className="btn btn--secondary" onClick={() => handleConnectCamera()}>
                  <Icons.Refresh /> Reconnect
                </button>
              </div>
            </div>

            {errorMessage && <div className="error-banner">{errorMessage}</div>}
          </div>

          <div className="section">
            <div className="section__header">
              <span className="section__title">02 · Detection Rules</span>
            </div>

            <div className="field">
              <div className="field__label">
                <span>Confidence</span>
                <span className="field__value">{Math.round(confidence * 100)}%</span>
              </div>
              <input
                className="range"
                type="range"
                min="0.5"
                max="1.0"
                step="0.05"
                value={confidence}
                onChange={e => setConfidence(parseFloat(e.target.value))}
              />
            </div>

            <div className="field">
              <div className="field__label">
                <span>Overcrowding Limit</span>
                <span className="field__value">{overcrowdThreshold} people</span>
              </div>
              <input
                className="range"
                type="range"
                min="1"
                max="100"
                step="1"
                value={overcrowdThreshold}
                onChange={e => setOvercrowdThreshold(parseInt(e.target.value, 10))}
              />
              <div className={`field__hint ${isOvercrowded ? 'field__hint--alert' : ''}`}>
                {isOvercrowded
                  ? `ALERT: ${personCount} people in frame (limit ${overcrowdThreshold})`
                  : `Alerts at ${overcrowdThreshold}+ people`}
              </div>
            </div>

            <div className="field">
              <div className="field__label">
                <span>Bag Timer Alert</span>
                <span className="field__value">{bagAlertSeconds}s</span>
              </div>
              <input
                className="range"
                type="range"
                min="1"
                max="120"
                step="1"
                value={bagAlertSeconds}
                onChange={e => setBagAlertSeconds(parseInt(e.target.value, 10))}
              />
              <div className={`field__hint ${isBagAlert ? 'field__hint--alert' : ''}`}>
                {isBagAlert
                  ? `ALERT: Bag in frame ${Math.floor(maxBagDurationSec)}s (limit ${bagAlertSeconds}s)`
                  : bagCount > 0 && isRunning
                    ? `Tracking bag: ${Math.floor(maxBagDurationSec)}s / ${bagAlertSeconds}s`
                    : `Alerts if bag stays ${bagAlertSeconds}s+`}
              </div>
            </div>

            <div className="field">
              <div className="field__label">
                <span>AI Rate</span>
                <span className="field__value">{targetFps} FPS</span>
              </div>
              <div className="fps-group" role="group" aria-label="AI Processing Rate">
                {[5, 10, 15, 20].map(fpsVal => (
                  <button
                    key={fpsVal}
                    type="button"
                    className={`fps-btn ${targetFps === fpsVal ? 'fps-btn--active' : ''}`}
                    onClick={() => setTargetFps(fpsVal)}
                  >
                    {fpsVal}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="btn btn--secondary btn--full"
              disabled={!activeFeed.image}
              onClick={() => setSnapshotData({
                image: activeFeed.image,
                detections: activeDetections,
                timestamp: new Date().toLocaleTimeString(),
                camera: cameraName
              })}
            >
              <Icons.Download /> Capture Snapshot
            </button>
          </div>

          <div className="section">
            <div className="section__header">
              <span className="section__title">03 · Target Classes</span>
            </div>
            <div className="class-grid">
              {DETECTION_CLASSES.map(cls => {
                const checked = enabledClasses.has(cls.name);
                return (
                  <label key={cls.name} className={`class-item ${checked ? 'class-item--active' : ''}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggleClass(cls.name)} />
                    <span className="class-item__box" aria-hidden="true" />
                    <span>{cls.label}</span>
                  </label>
                );
              })}
            </div>
            <div className="field__hint" style={{ marginTop: 8 }}>
              Vehicle (All): car, bike, truck, bus, bicycle, tempo*.<br />
              * Possible weapons require verification; custom-train for dedicated tempo labels.
            </div>
          </div>

          <div className="section">
            <div className="section__header">
              <span className="section__title">04 · Email Alerts</span>
              <button
                type="button"
                className={`btn btn--sm ${emailEnabled ? 'btn--primary' : 'btn--secondary'}`}
                onClick={() => {
                  const next = !emailEnabled;
                  setEmailEnabled(next);
                  handleSaveEmailConfig(next);
                }}
              >
                {emailEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="cam-config-box">
              <div className="field">
                <label className="field__label" htmlFor="sender-email">Sender Email Address</label>
                <input
                  id="sender-email"
                  className="input input--mono"
                  type="email"
                  placeholder="sender@gmail.com"
                  value={senderEmail}
                  onChange={e => setSenderEmail(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="sender-pass">
                  <span>SMTP / App Password</span>
                  {hasSavedPassword && <span style={{ color: 'var(--green)', fontSize: 10 }}>Saved</span>}
                </label>
                <input
                  id="sender-pass"
                  className="input input--mono"
                  type="password"
                  placeholder={hasSavedPassword ? 'Leave blank to keep saved' : 'Gmail 16-char App Password'}
                  value={senderPassword}
                  onChange={e => setSenderPassword(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field__label" htmlFor="recipient-email">Recipient Email (optional)</label>
                <input
                  id="recipient-email"
                  className="input input--mono"
                  type="email"
                  placeholder="Defaults to sender email"
                  value={recipientEmail}
                  onChange={e => setRecipientEmail(e.target.value)}
                />
              </div>

              <div className="btn-row" style={{ marginBottom: 10 }}>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label className="field__label" htmlFor="smtp-host">SMTP Host</label>
                  <input
                    id="smtp-host"
                    className="input input--mono"
                    type="text"
                    placeholder="auto (gmail)"
                    value={smtpHost}
                    onChange={e => setSmtpHost(e.target.value)}
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label className="field__label" htmlFor="smtp-port">Port / Cooldown</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                    <input
                      id="smtp-port"
                      className="input input--mono"
                      type="number"
                      value={smtpPort}
                      onChange={e => setSmtpPort(e.target.value)}
                      title="SMTP Port (587 STARTTLS or 465 SSL)"
                    />
                    <input
                      id="email-cooldown"
                      className="input input--mono"
                      type="number"
                      min="5"
                      value={emailCooldownSec}
                      onChange={e => setEmailCooldownSec(e.target.value)}
                      title="Cooldown seconds per alert type"
                    />
                  </div>
                </div>
              </div>

              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={emailBusy}
                  onClick={() => handleSaveEmailConfig(emailEnabled)}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={emailBusy}
                  onClick={handleSendTestEmail}
                >
                  Test Email
                </button>
              </div>
            </div>

            {emailNotice && (
              <div
                className={emailNotice.ok ? 'latest-box' : 'error-banner'}
                style={{
                  marginTop: 8,
                  padding: '6px 8px',
                  fontSize: 11,
                  color: emailNotice.ok ? 'var(--green)' : undefined,
                  borderColor: emailNotice.ok ? 'rgba(34, 255, 102, 0.4)' : undefined
                }}
              >
                {emailNotice.text}
              </div>
            )}
          </div>

          <Watchlist />
        </aside>

        {/* Center Video Workspace */}
        <main className="stage">
          {isOvercrowded && (
            <div className="alert-bar alert-bar--danger">
              <span>Overcrowding Alert: {personCount} people detected on {cameraName} (threshold: {overcrowdThreshold})</span>
            </div>
          )}

          {isBagAlert && (
            <div className="alert-bar alert-bar--danger">
              <span>Bag Alert: Bag present in frame for {Math.floor(maxBagDurationSec)}s on {cameraName} (timer: {bagAlertSeconds}s)</span>
            </div>
          )}

          {isRunning && weaponCount > 0 && (
            <div className="alert-bar alert-bar--warning">
              <span>Possible Weapon Detected ({weaponCount}) — Human verification required</span>
            </div>
          )}

          {viewMode === 'single' ? (
            <div className="video-wrap">
              <div className="video-frame">
                {activeFeed.image ? (
                  <>
                    <img className="video-img" src={activeFeed.image} alt={`${cameraName} live feed`} />
                    <div className="live-badge">
                      <span className="live-badge__dot" />
                      <span>REC · {cameraName}{activeStats.timestamp ? ` · ${activeStats.timestamp}` : ''}</span>
                    </div>
                  </>
                ) : (
                  <div className="empty-state">
                    <div className="empty-state__icon"><Icons.Camera /></div>
                    <div className="empty-state__title">
                      {isConnecting ? 'Connecting to Camera...' : activeFeed.state === 'error' ? 'Could not connect' : 'No Active Stream'}
                    </div>
                    <div className="empty-state__desc" style={activeFeed.state === 'error' ? { color: 'var(--red)' } : undefined}>
                      {isConnecting
                        ? activeFeed.message || 'Opening video stream and loading YOLOv8...'
                        : activeFeed.state === 'error' && activeFeed.message
                          ? activeFeed.message
                          : 'Select a camera on the left and click Connect to start real-time detection.'}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="cam-grid">
              {cameras.map(cam => {
                const feed = cameraFeeds[cam.id] || {};
                const camLive = feed.state === 'running' && Boolean(feed.image);
                return (
                  <div
                    key={cam.id}
                    className={`grid-card ${cam.id === activeCamId ? 'grid-card--active' : ''}`}
                    onClick={() => setActiveCamId(cam.id)}
                  >
                    <div className="grid-card__head">
                      <span>{cam.name}</span>
                      {camLive ? (
                        <button
                          type="button"
                          className="btn btn--danger btn--sm"
                          onClick={(e) => { e.stopPropagation(); handleStopCamera(cam.id); }}
                        >
                          Stop
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          onClick={(e) => { e.stopPropagation(); handleConnectCamera(cam.id, cam.name, cam.url); }}
                        >
                          Connect
                        </button>
                      )}
                    </div>
                    <div className="grid-card__body">
                      {feed.image ? (
                        <img src={feed.image} alt={cam.name} />
                      ) : (
                        <span className="empty-state__desc">
                          {feed.state === 'connecting' ? 'Connecting...' : 'Offline'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="stage-footer">
            <div className="metrics-inline">
              <span className="metric-chip">
                Camera: <strong>{isRunning ? 'Connected' : isConnecting ? 'Connecting' : 'Disconnected'}</strong>
              </span>
              <span className="metric-chip">
                Video FPS: <strong>{isRunning ? (activeStats.videoFps ?? '—') : '—'}</strong>
              </span>
              <span className="metric-chip">
                AI FPS: <strong>{isRunning ? (activeStats.aiFps ?? targetFps) : '—'}</strong>
              </span>
              <span className="metric-chip">
                Latency: <strong>{isRunning ? `${activeStats.inferenceTimeMs ?? 0} ms` : '—'}</strong>
              </span>
              {activeFeed.width && activeFeed.height && (
                <span className="metric-chip">
                  Resolution: <strong>{activeFeed.width}×{activeFeed.height}</strong>
                </span>
              )}
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => setShowDebug(v => !v)}>
              {showDebug ? 'Hide Debug' : 'Debug'}
            </button>
          </div>

          {showDebug && (
            <div className="debug-box">
              <span>Model: {activeStats.modelName || 'yolov8s.pt'} ({activeStats.device || 'auto'})</span>
              <span>Source: {rtspUrl}</span>
              <span>State: {activeFeed.state || 'idle'}</span>
              <span>Frames Recv: {activeStats.framesReceived || 0}</span>
              <span>Processed: {activeStats.framesProcessed || 0}</span>
            </div>
          )}
        </main>

        {/* Right Detection Summary */}
        <aside className="panel panel--right">
          <div className="section">
            <div className="section__header">
              <span className="section__title">Detection Summary</span>
            </div>

            <div className="stats-grid">
              <div className="stat-box">
                <div className="stat-box__val" style={{ color: personCount > 0 ? 'var(--green)' : 'var(--text-primary)' }}>{personCount}</div>
                <div className="stat-box__label">People</div>
              </div>
              <div className="stat-box">
                <div className="stat-box__val" style={{ color: 'var(--olive-bright)' }}>{vehicleCount}</div>
                <div className="stat-box__label">Vehicles</div>
              </div>
              <div className="stat-box">
                <div className="stat-box__val" style={{ color: isBagAlert ? 'var(--red)' : (bagCount > 0 ? 'var(--yellow)' : 'var(--text-primary)') }}>{bagCount}</div>
                <div className="stat-box__label">Bags</div>
              </div>
              <div className="stat-box">
                <div className="stat-box__val" style={{ color: weaponCount > 0 ? 'var(--red)' : 'var(--text-muted)' }}>{weaponCount}</div>
                <div className="stat-box__label">Weapons*</div>
              </div>
            </div>

            <div className="latest-box">
              <div className="latest-box__label">Latest Detection · Total: {totalCount}</div>
              <div className="latest-box__val" style={{ color: latestDetection ? 'var(--yellow)' : 'var(--text-muted)' }}>
                {latestDetection
                  ? `${latestDetection.class.toUpperCase()} · ${Math.round(latestDetection.confidence * 100)}%`
                  : 'No detections'}
              </div>
            </div>
          </div>

          {(alertLog.length > 0 || lastEmailStatus) && (
            <div className="section">
              <div className="section__header">
                <span className="section__title">Alerts ({alertLog.length})</span>
                {alertLog.length > 0 && (
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAlertLog([])}>
                    Clear
                  </button>
                )}
              </div>
              {lastEmailStatus && (
                <div
                  className="field__hint"
                  style={{
                    marginTop: 0,
                    marginBottom: 8,
                    color: lastEmailStatus.ok ? 'var(--green)' : 'var(--red)',
                    fontFamily: 'JetBrains Mono, monospace'
                  }}
                >
                  {lastEmailStatus.ok
                    ? `Email sent → ${lastEmailStatus.to} (${lastEmailStatus.timestamp})`
                    : `Email failed: ${lastEmailStatus.error}`}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
                {alertLog.map(a => (
                  <div key={a.id} className="error-banner" style={{ marginTop: 0 }}>
                    <div style={{ fontWeight: 600 }}>{a.cameraName || 'Camera'} · {a.timestamp}</div>
                    {a.faceImage && (
                      <img src={a.faceImage} alt={a.personName || 'face'}
                        style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6, margin: '4px 0' }} />
                    )}
                    <div>{a.message}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="section" style={{ paddingBottom: 10 }}>
            <div className="section__header" style={{ marginBottom: 0 }}>
              <span className="section__title">Recent Activity</span>
            </div>
          </div>

          <div className="feed-list">
            {detectionLog.length === 0 ? (
              <div className="empty-state__desc" style={{ textAlign: 'center', paddingTop: 16 }}>
                {isRunning ? 'No objects detected yet.' : 'Connect a camera to see detections.'}
              </div>
            ) : (
              detectionLog.map(entry => (
                <div key={entry.id} className="feed-row">
                  <span className="feed-row__time">{entry.timestamp}</span>
                  <span
                    className="feed-row__name"
                    style={{ color: entry.class.toLowerCase().includes('weapon') ? 'var(--yellow)' : 'inherit' }}
                  >
                    {entry.class}
                  </span>
                  <span className="feed-row__conf">{Math.round(entry.confidence * 100)}%</span>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Add Camera Modal */}
      {showAddModal && (
        <div className="modal-backdrop" onClick={() => setShowAddModal(false)}>
          <form className="modal" onSubmit={handleAddCamera} onClick={e => e.stopPropagation()}>
            <div className="modal__head">
              <span className="modal__title">Add Camera</span>
              <button type="button" className="icon-btn" onClick={() => setShowAddModal(false)}>×</button>
            </div>
            <div className="field">
              <label className="field__label" htmlFor="new-cam-name">Camera Name</label>
              <input
                id="new-cam-name"
                className="input"
                required
                placeholder="e.g. Back Gate"
                value={newCamName}
                onChange={e => setNewCamName(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor="new-cam-url">RTSP URL or Webcam Index</label>
              <input
                id="new-cam-url"
                className="input input--mono"
                required
                placeholder="Phone: 192.168.1.20:8080  ·  CCTV: rtsp://...  ·  Webcam: 0"
                value={newCamUrl}
                onChange={e => setNewCamUrl(e.target.value)}
              />
            </div>
            <div className="btn-row" style={{ marginTop: 16 }}>
              <button type="button" className="btn btn--secondary" onClick={() => setShowAddModal(false)}>Cancel</button>
              <button type="submit" className="btn btn--primary">Add &amp; Connect</button>
            </div>
          </form>
        </div>
      )}

      {/* Snapshot Modal */}
      {snapshotData && snapshotData.image && (
        <div className="modal-backdrop" onClick={() => setSnapshotData(null)}>
          <div className="modal modal--wide" onClick={e => e.stopPropagation()}>
            <div className="modal__head">
              <span className="modal__title">Snapshot · {snapshotData.camera} ({snapshotData.timestamp})</span>
              <button type="button" className="icon-btn" onClick={() => setSnapshotData(null)}>×</button>
            </div>
            <img className="snapshot-img" src={snapshotData.image} alt="Detection snapshot" />
            {snapshotData.detections.length === 0 ? (
              <div className="empty-state__desc">No objects detected in this frame.</div>
            ) : (
              <div className="feed-list" style={{ padding: 0, maxHeight: 180 }}>
                {snapshotData.detections.map((d, idx) => (
                  <div key={idx} className="feed-row">
                    <span className="feed-row__name">{d.class}</span>
                    <span className="feed-row__conf">{Math.round(d.confidence * 100)}%</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
