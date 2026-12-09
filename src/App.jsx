import { useState, useEffect, useRef, useCallback } from 'react';

const Icons = {
  Eye: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" />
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
      <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" />
    </svg>
  ),
  Plus: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  ),
  Zap: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  ),
  Play: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>
  ),
  Square: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="18" height="18" rx="2" /></svg>
  ),
  Refresh: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 21h5v-5" />
    </svg>
  ),
  CameraSnapshot: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  ),
  AlertTriangle: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
  Bug: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m8 2 1.88 1.88M14.12 3.88 16 2M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" /><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" /><path d="M12 20v-9" />
    </svg>
  )
};

const EXPANDED_CLASSES = [
  { name: 'person', label: 'Person', icon: '👤', initial: true },
  { name: 'possible_weapon', label: 'Possible Weapon*', icon: '⚠️', initial: true },
  { name: 'dog', label: 'Dog', icon: '🐕', initial: true },
  { name: 'cat', label: 'Cat', icon: '🐈', initial: true },
  { name: 'car', label: 'Car', icon: '🚗', initial: true },
  { name: 'motorcycle', label: 'Motorcycle', icon: '🏍️', initial: true },
  { name: 'bicycle', label: 'Bicycle', icon: '🚲', initial: true },
];

export default function App() {
  // Multi-Camera List State
  const [cameras, setCameras] = useState([
    { id: 'cam_1', name: 'Main Entrance Camera', url: '0' },
    { id: 'cam_2', name: 'Parking Lot Camera', url: 'rtsp://wowzaec2demo.streamlock.net/vod/mp4:BigBuckBunny_115k.mp4' },
    { id: 'cam_3', name: 'Corridor CCTV', url: '0' },
    { id: 'cam_4', name: 'Perimeter Checkpoint', url: '0' },
  ]);

  const [activeCamId, setActiveCamId] = useState('cam_1');
  const [viewMode, setViewMode] = useState('single'); // 'single' | 'grid'

  // Active Camera Input State
  const [cameraName, setCameraName] = useState('Main Entrance Camera');
  const [rtspUrl, setRtspUrl] = useState('0');

  // New Camera Form Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCamName, setNewCamName] = useState('');
  const [newCamUrl, setNewCamUrl] = useState('');

  // AI Config State
  const [confidence, setConfidence] = useState(0.5);
  const [targetFps, setTargetFps] = useState(10);
  const [overcrowdThreshold, setOvercrowdThreshold] = useState(5);
  const [enabledClasses, setEnabledClasses] = useState(
    new Set(EXPANDED_CLASSES.filter(c => c.initial).map(c => c.name))
  );

  // Live Camera Streams State map (camId -> { image, detections, stats, state })
  const [cameraFeeds, setCameraFeeds] = useState({});
  const [detectionLog, setDetectionLog] = useState([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [snapshotData, setSnapshotData] = useState(null);
  const [showDebug, setShowDebug] = useState(false);

  const eventSourceRef = useRef(null);

  // Sync active camera selection
  useEffect(() => {
    const found = cameras.find(c => c.id === activeCamId);
    if (found) {
      setCameraName(found.name);
      setRtspUrl(found.url);
    }
  }, [activeCamId, cameras]);

  // ---- SSE Stream Listener ----
  const connectSSE = useCallback(() => {
    if (eventSourceRef.current) eventSourceRef.current.close();

    const es = new EventSource('/api/stream');

    es.addEventListener('status', (e) => {
      try {
        const data = JSON.parse(e.data);
        const camId = data.id || activeCamId;
        setCameraFeeds(prev => ({
          ...prev,
          [camId]: {
            ...(prev[camId] || {}),
            state: data.state || 'connecting',
            message: data.message || ''
          }
        }));
      } catch { /* ignore */ }
    });

    es.addEventListener('frame', (e) => {
      try {
        const data = JSON.parse(e.data);
        const camId = data.cameraId || activeCamId;

        setCameraFeeds(prev => ({
          ...prev,
          [camId]: {
            image: `data:image/jpeg;base64,${data.image}`,
            detections: data.detections || [],
            stats: data.stats || {},
            state: 'running'
          }
        }));

        if (camId === activeCamId && data.detections && data.detections.length > 0) {
          setDetectionLog(prev => {
            const newEntries = data.detections.map(d => ({
              id: Date.now() + Math.random(),
              ...d,
              timestamp: data.stats?.timestamp || new Date().toLocaleTimeString()
            }));
            return [...newEntries, ...prev].slice(0, 30);
          });
        }
      } catch { /* ignore */ }
    });

    eventSourceRef.current = es;
  }, [activeCamId]);

  useEffect(() => {
    connectSSE();
    return () => {
      if (eventSourceRef.current) eventSourceRef.current.close();
    };
  }, [connectSSE]);

  // ---- Camera Control API Calls ----
  const handleConnectCamera = async (camId = activeCamId, name = cameraName, url = rtspUrl) => {
    if (!url.trim()) {
      setErrorMessage('Invalid RTSP configuration. Specify RTSP URL or camera index 0.');
      return;
    }
    setErrorMessage('');

    setCameraFeeds(prev => ({
      ...prev,
      [camId]: { ...(prev[camId] || {}), state: 'connecting' }
    }));

    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: camId,
          name: name,
          rtspUrl: url.trim(),
          fps: targetFps,
          confidence,
          classes: Array.from(enabledClasses).join(',')
        })
      });
      const data = await res.json();
      if (!res.ok) setErrorMessage(data.error || 'Unable to connect to camera stream.');
    } catch (err) {
      setErrorMessage(`Unable to connect to camera stream. ${err.message}`);
    }
  };

  const handleStopDetection = async (camId = activeCamId) => {
    try {
      await fetch('/api/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: camId })
      });
      setCameraFeeds(prev => {
        const copy = { ...prev };
        delete copy[camId];
        return copy;
      });
    } catch { /* ignore */ }
  };

  const handleAddCamera = (e) => {
    e.preventDefault();
    if (!newCamName.trim() || !newCamUrl.trim()) return;
    const newId = `cam_${Date.now()}`;
    const newCam = { id: newId, name: newCamName.trim(), url: newCamUrl.trim() };
    setCameras(prev => [...prev, newCam]);
    setActiveCamId(newId);
    setShowAddModal(false);
    setNewCamName('');
    setNewCamUrl('');
    handleConnectCamera(newId, newCam.name, newCam.url);
  };

  const handleUpdateConfig = async () => {
    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeCamId,
          confidence,
          fps: targetFps,
          classes: Array.from(enabledClasses),
          overcrowdThreshold
        })
      });
    } catch { /* ignore */ }
  };

  useEffect(() => {
    const timeout = setTimeout(handleUpdateConfig, 300);
    return () => clearTimeout(timeout);
  }, [confidence, targetFps, enabledClasses, overcrowdThreshold]);

  const toggleClass = (name) => {
    setEnabledClasses(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  };

  const activeFeed = cameraFeeds[activeCamId] || {};
  const isRunning = activeFeed.state === 'running' && Boolean(activeFeed.image);
  const activeDetections = activeFeed.detections || [];
  const activeStats = activeFeed.stats || {};

  const personCount = activeDetections.filter(d => d.class.toLowerCase() === 'person').length;
  const vehicleCount = activeDetections.filter(d => ['car', 'motorcycle', 'bus', 'truck', 'bicycle'].includes(d.class.toLowerCase())).length;
  const weaponCount = activeDetections.filter(d => d.class.toLowerCase().includes('weapon')).length;
  const totalCount = activeDetections.length;
  const latestDetection = activeDetections[0] || null;

  return (
    <div className="app-container">
      {/* ---- TOP HEADER BAR ---- */}
      <header className="top-bar">
        <div className="top-bar__brand">
          <div className="top-bar__logo-icon"><Icons.Eye /></div>
          <div>
            <span className="top-bar__title">NIGRANI</span>
            <span className="top-bar__subtitle">AI-Powered CCTV Intelligence & Real-Time Detection</span>
          </div>
        </div>

        {/* Multi-Camera View Switcher */}
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className={`btn ${viewMode === 'single' ? 'btn--primary' : 'btn--ghost'}`}
            style={{ width: 'auto', padding: '4px 10px', fontSize: 11 }}
            onClick={() => setViewMode('single')}
          >
            <Icons.Camera /> Focused Camera View
          </button>
          <button
            className={`btn ${viewMode === 'grid' ? 'btn--primary' : 'btn--ghost'}`}
            style={{ width: 'auto', padding: '4px 10px', fontSize: 11 }}
            onClick={() => setViewMode('grid')}
          >
            <Icons.Grid /> Multi-Camera Grid
          </button>
        </div>

        <div className="top-bar__status">
          <div className={`status-chip ${isRunning ? 'status-chip--running' : 'status-chip--idle'}`}>
            <span className="status-dot" />
            {isRunning ? '🟢 AI Detection Running' : 'Camera Standby'}
          </div>
        </div>
      </header>

      {/* ---- MAIN WORKSPACE ---- */}
      <div className="main-content">

        {/* ---- LEFT SIDEBAR CONTROLS ---- */}
        <aside className="sidebar">
          {/* Multiple Cameras Selector */}
          <div className="sidebar__section">
            <div className="sidebar__title" style={{ justifyContent: 'space-between' }}>
              <span><Icons.Camera /> Camera Feeds</span>
              <button
                className="btn btn--ghost"
                style={{ width: 'auto', padding: '2px 6px', fontSize: 10 }}
                onClick={() => setShowAddModal(true)}
              >
                <Icons.Plus /> Add Cam
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
              {cameras.map(cam => {
                const feed = cameraFeeds[cam.id] || {};
                const active = activeCamId === cam.id;
                return (
                  <div
                    key={cam.id}
                    style={{
                      padding: '6px 10px',
                      background: active ? 'rgba(37,99,235,0.15)' : 'var(--bg-input)',
                      border: `1px solid ${active ? 'var(--accent-blue)' : 'var(--border-subtle)'}`,
                      borderRadius: 3,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 11
                    }}
                    onClick={() => setActiveCamId(cam.id)}
                  >
                    <span style={{ fontWeight: active ? 700 : 500 }}>{cam.name}</span>
                    <span style={{ fontSize: 9, color: feed.image ? '#4ade80' : '#8092b0', fontFamily: 'JetBrains Mono' }}>
                      {feed.image ? '● LIVE' : 'OFFLINE'}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Active Camera Config */}
            <div className="form-group">
              <label className="form-label">Camera Name</label>
              <input
                className="form-input"
                type="text"
                value={cameraName}
                onChange={e => {
                  setCameraName(e.target.value);
                  setCameras(prev => prev.map(c => c.id === activeCamId ? { ...c, name: e.target.value } : c));
                }}
              />
            </div>

            <div className="form-group">
              <label className="form-label">RTSP URL / Stream Source *</label>
              <input
                className="form-input"
                type="text"
                value={rtspUrl}
                onChange={e => {
                  setRtspUrl(e.target.value);
                  setCameras(prev => prev.map(c => c.id === activeCamId ? { ...c, url: e.target.value } : c));
                }}
              />
            </div>

            <div className="btn-group">
              {!isRunning ? (
                <button className="btn btn--primary" onClick={() => handleConnectCamera()}>
                  <Icons.Play /> Connect Camera
                </button>
              ) : (
                <button className="btn btn--danger" onClick={() => handleStopDetection()}>
                  <Icons.Square /> Stop Stream
                </button>
              )}
              <button className="btn btn--ghost" onClick={() => handleConnectCamera()} title="Reconnect Camera">
                <Icons.Refresh /> Reconnect
              </button>
            </div>

            {errorMessage && (
              <div className="error-box">
                <Icons.AlertTriangle /> <span>{errorMessage}</span>
              </div>
            )}
          </div>

          {/* AI Settings */}
          <div className="sidebar__section">
            <div className="sidebar__title"><Icons.Zap /> AI Detection Settings</div>

            <div className="slider-control">
              <div className="slider-control__header">
                <span>Confidence Threshold</span>
                <span className="slider-control__value">{Math.round(confidence * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="1.0"
                step="0.05"
                value={confidence}
                onChange={e => setConfidence(parseFloat(e.target.value))}
              />
            </div>

            <div className="slider-control">
              <div className="slider-control__header">
                <span>Overcrowding Alert Threshold</span>
                <span className="slider-control__value">{overcrowdThreshold} persons</span>
              </div>
              <input
                type="range"
                min="1"
                max="20"
                step="1"
                value={overcrowdThreshold}
                onChange={e => setOvercrowdThreshold(parseInt(e.target.value))}
              />
              <div style={{ fontSize: 10, color: personCount >= overcrowdThreshold && isRunning ? '#f87171' : 'var(--text-muted)', marginTop: 2 }}>
                {isRunning && personCount >= overcrowdThreshold
                  ? `⚠ OVERCROWDING: ${personCount} persons detected (threshold: ${overcrowdThreshold})`
                  : `Alert triggers when ≥ ${overcrowdThreshold} persons are detected`}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">AI Processing Rate</label>
              <select
                className="form-input"
                value={targetFps}
                onChange={e => setTargetFps(parseInt(e.target.value))}
              >
                <option value={5}>5 FPS</option>
                <option value={10}>10 FPS (Standard Default)</option>
                <option value={15}>15 FPS</option>
                <option value={20}>20 FPS</option>
              </select>
            </div>

            <button className="btn btn--ghost" style={{ marginTop: 6 }} onClick={() => setSnapshotData({ image: activeFeed.image, detections: activeDetections, timestamp: new Date().toLocaleTimeString() })} disabled={!activeFeed.image}>
              <Icons.CameraSnapshot /> Capture Detection Snapshot
            </button>
          </div>

          {/* Expanded Class Filters */}
          <div className="sidebar__section">
            <div className="sidebar__title">Detection Classes</div>
            <div className="class-grid">
              {EXPANDED_CLASSES.map(cls => (
                <div
                  key={cls.name}
                  className={`class-checkbox ${enabledClasses.has(cls.name) ? 'class-checkbox--active' : ''}`}
                  onClick={() => toggleClass(cls.name)}
                >
                  <input type="checkbox" checked={enabledClasses.has(cls.name)} readOnly />
                  <span>{cls.icon} {cls.label}</span>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6, fontStyle: 'italic' }}>
              * Weapon detection highlights possible objects requiring human verification.
            </div>
          </div>
        </aside>

        {/* ---- CENTER LIVE WORKSPACE ---- */}
        <div className="feed-area">
          <div className="telemetry-strip">
            <div className="telemetry-item">
              <span>STATUS:</span>
              <span className="telemetry-item__val" style={{ color: isRunning ? '#4ade80' : '#f87171' }}>
                {isRunning ? 'CONNECTED' : 'DISCONNECTED'}
              </span>
            </div>
            <div className="telemetry-item">
              <span>ACTIVE CAM:</span>
              <span className="telemetry-item__val">{cameraName}</span>
            </div>
            <div className="telemetry-item">
              <span>VIDEO FPS:</span>
              <span className="telemetry-item__val">{isRunning ? (activeStats.videoFps || 25) : '—'}</span>
            </div>
            <div className="telemetry-item">
              <span>AI FPS:</span>
              <span className="telemetry-item__val" style={{ color: '#38bdf8' }}>{isRunning ? (activeStats.aiFps || targetFps) : '—'}</span>
            </div>
            <div className="telemetry-item">
              <span>LATENCY:</span>
              <span className="telemetry-item__val">{isRunning ? `${activeStats.inferenceTimeMs || 0}ms` : '—'}</span>
            </div>
            <div className="telemetry-item">
              <span>ACCURACY:</span>
              <span className="telemetry-item__val" style={{ color: '#4ade80' }}>HIGH (YOLOv8s)</span>
            </div>
          </div>

          {viewMode === 'single' ? (
            <div className="feed-container">
              {activeFeed.image ? (
                <>
                  <img className="feed-image" src={activeFeed.image} alt="Nigrani CCTV Feed" />
                  <div className="feed-hud-live">
                    <span className="feed-hud-live__dot" />
                    <span>LIVE — {cameraName}</span>
                  </div>
                </>
              ) : (
                <div style={{ textAlign: 'center', color: '#64748b' }}>
                  <div style={{ fontSize: 44, marginBottom: 10 }}>📹</div>
                  <div style={{ fontSize: 15, fontWeight: 600, color: '#94a3b8' }}>Camera Feed Standby</div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    {activeFeed.state === 'connecting'
                      ? activeFeed.message || 'Connecting stream...'
                      : 'Select a camera and click "Connect Camera" to view live AI feed'
                    }
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Multi-Camera 2x2 Grid View */
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 6, flex: 1, overflow: 'hidden' }}>
              {cameras.map(cam => {
                const feed = cameraFeeds[cam.id] || {};
                const isActive = activeCamId === cam.id;
                return (
                  <div
                    key={cam.id}
                    style={{
                      background: 'var(--bg-card)',
                      border: `1px solid ${isActive ? 'var(--accent-blue)' : 'var(--border-subtle)'}`,
                      borderRadius: 3,
                      position: 'relative',
                      display: 'flex',
                      flexDirection: 'column',
                      overflow: 'hidden'
                    }}
                    onClick={() => setActiveCamId(cam.id)}
                  >
                    <div style={{ padding: '4px 8px', background: '#090d16', fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ fontWeight: 600 }}>{cam.name}</span>
                      <span style={{ color: feed.image ? '#4ade80' : '#8092b0', fontSize: 10, fontFamily: 'JetBrains Mono' }}>
                        {feed.image ? '● LIVE' : 'OFFLINE'}
                      </span>
                    </div>
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' }}>
                      {feed.image ? (
                        <img src={feed.image} style={{ width: '100%', height: '100%', objectFit: 'contain' }} alt={cam.name} />
                      ) : (
                        <div style={{ textAlign: 'center', color: '#64748b', fontSize: 11 }}>
                          <div>📹 {cam.name}</div>
                          <button
                            className="btn btn--primary"
                            style={{ fontSize: 10, padding: '3px 8px', margin: '6px auto 0', width: 'auto' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleConnectCamera(cam.id, cam.name, cam.url);
                            }}
                          >
                            Connect
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Technical Status Footer */}
          <div style={{ padding: '6px 14px', background: '#090e19', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#64748b', fontFamily: 'JetBrains Mono' }}>
            <span>NIGRANI ENGINE: RTSP → OpenCV → YOLOv8s → SSE Stream</span>
            <span style={{ cursor: 'pointer', color: '#38bdf8' }} onClick={() => setShowDebug(!showDebug)}>
              <Icons.Bug /> {showDebug ? 'Hide Debug' : 'Developer Debug Panel'}
            </span>
          </div>

          {showDebug && (
            <div className="debug-drawer">
              <div>Camera Status: {activeFeed.state || 'IDLE'} | Stream: {rtspUrl}</div>
              <div>Frames Recv: {activeStats.framesReceived || 0} | Processed: {activeStats.framesProcessed || 0}</div>
              <div>AI FPS: {activeStats.aiFps || 0} | Latency: {activeStats.inferenceTimeMs || 0}ms</div>
            </div>
          )}
        </div>

        {/* ---- RIGHT INTELLIGENCE PANEL ---- */}
        <div className="right-panel">
          <div className="sidebar__section">
            <div className="sidebar__title">Detection Results</div>
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-card__val" style={{ color: '#38bdf8' }}>{personCount}</div>
                <div className="stat-card__label">People</div>
              </div>
              <div className="stat-card">
                <div className="stat-card__val" style={{ color: '#f59e0b' }}>{vehicleCount}</div>
                <div className="stat-card__label">Vehicles</div>
              </div>
              <div className="stat-card">
                <div className="stat-card__val" style={{ color: weaponCount > 0 ? '#ef4444' : '#8092b0' }}>{weaponCount}</div>
                <div className="stat-card__label">Weapons*</div>
              </div>
              <div className="stat-card">
                <div className="stat-card__val" style={{ color: '#4ade80' }}>{totalCount}</div>
                <div className="stat-card__label">Total Objects</div>
              </div>
            </div>

            <div style={{ marginTop: 10, padding: 8, background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 3 }}>
              <div style={{ fontSize: 9, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Latest Detection</div>
              <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2, color: latestDetection ? '#4ade80' : 'var(--text-muted)' }}>
                {latestDetection ? `${latestDetection.class.toUpperCase()} — ${Math.round(latestDetection.confidence * 100)}%` : 'No Detections'}
              </div>
            </div>
          </div>

          <div className="sidebar__section" style={{ paddingBottom: 4 }}>
            <div className="sidebar__title">Live Detection Feed</div>
          </div>
          <div className="detection-log">
            {detectionLog.length === 0 ? (
              <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--text-muted)', paddingTop: 16 }}>
                {isRunning ? 'No objects detected.' : 'Connect camera to view detection feed.'}
              </div>
            ) : (
              detectionLog.map(entry => (
                <div key={entry.id} className="detection-row">
                  <span className="detection-row__time">{entry.timestamp}</span>
                  <span className="detection-row__class" style={{ color: entry.class.toLowerCase().includes('weapon') ? '#f59e0b' : 'inherit' }}>
                    {entry.class}
                  </span>
                  <span className="detection-row__conf">{Math.round(entry.confidence * 100)}%</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Modal: Add New Camera */}
      {showAddModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <form style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', padding: 20, borderRadius: 4, width: 340 }} onSubmit={handleAddCamera}>
            <h3 style={{ fontSize: 14, marginBottom: 12, display: 'flex', justifyContent: 'space-between' }}>
              <span>📷 Register New Camera</span>
              <button type="button" className="btn btn--ghost" style={{ width: 'auto', padding: '2px 6px' }} onClick={() => setShowAddModal(false)}>✕</button>
            </h3>
            <div className="form-group">
              <label className="form-label">Camera Name</label>
              <input className="form-input" required value={newCamName} onChange={e => setNewCamName(e.target.value)} placeholder="e.g. Back Gate Camera" />
            </div>
            <div className="form-group">
              <label className="form-label">RTSP Stream URL / Index</label>
              <input className="form-input" required value={newCamUrl} onChange={e => setNewCamUrl(e.target.value)} placeholder="rtsp://192.168.1.100:554/live or 0" />
            </div>
            <div className="btn-group">
              <button type="submit" className="btn btn--primary">Add & Connect</button>
              <button type="button" className="btn btn--ghost" onClick={() => setShowAddModal(false)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Snapshot */}
      {snapshotData && snapshotData.image && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 4, padding: 16, maxWidth: '80vw', maxHeight: '85vh', overflow: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 style={{ fontSize: 13 }}>📷 Detection Snapshot ({snapshotData.timestamp})</h3>
              <button className="btn btn--ghost" style={{ width: 'auto', padding: '2px 6px' }} onClick={() => setSnapshotData(null)}>✕ Close</button>
            </div>
            <img src={snapshotData.image} style={{ maxWidth: '100%', borderRadius: 3 }} alt="Snapshot" />
          </div>
        </div>
      )}
    </div>
  );
}
