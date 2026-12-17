import { useEffect, useState } from 'react';

// 05 · Wanted Persons: add a photo + name; NIGRANI alerts (and emails) when that face is seen.
// Photos and faceprints stay on this computer (server/watchlist/).
export default function Watchlist() {
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [files, setFiles] = useState([]);
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    try {
      const res = await fetch('/api/watchlist');
      const data = await res.json();
      if (data.ok) setItems(data.items || []);
    } catch { /* server not up yet */ }
  };

  useEffect(() => { load(); }, []);

  const readFile = (f) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(f);
  });

  const add = async () => {
    if (!name.trim() || files.length === 0) {
      setNotice({ ok: false, text: 'Enter a name and choose one or more photos.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      let added = 0;
      const problems = [];
      for (const f of files) {
        const imageBase64 = await readFile(f);
        const res = await fetch('/api/watchlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name.trim(), imageBase64 })
        });
        const data = await res.json();
        if (data.ok) added += 1;
        else problems.push(`${f.name}: ${data.error}`);
      }
      const text = `${added} photo${added === 1 ? '' : 's'} added for ${name.trim()}.` + (problems.length ? ` Skipped - ${problems.join(' ')}` : '');
      setNotice({ ok: added > 0, text });
      if (added > 0) {
        setName('');
        setFiles([]);
        setInputKey(k => k + 1);
        load();
      }
    } catch (e) {
      setNotice({ ok: false, text: `Could not add: ${e.message}` });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ids) => {
    for (const id of ids) await fetch(`/api/watchlist/${id}`, { method: 'DELETE' });
    load();
  };

  // one row per person: all photos saved under the same name count together
  const people = Object.values(items.reduce((acc, p) => {
    const key = p.name.toLowerCase();
    (acc[key] ||= { name: p.name, photos: [], ids: [], added: p.added }).photos.push(p.photo);
    acc[key].ids.push(p.id);
    return acc;
  }, {}));

  return (
    <div className="section">
      <div className="section__header">
        <span className="section__title">05 · Wanted Persons ({people.length})</span>
      </div>
      <div className="cam-config-box">
        <div className="field">
          <label className="field__label" htmlFor="wl-name">Name</label>
          <input id="wl-name" className="input" type="text" placeholder="e.g. Suspect A"
            value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="wl-photo">Face photos (add 2–3, front-on, sharp; pick them together or one by one)</label>
          <input key={inputKey} id="wl-photo" className="input" type="file" accept="image/*" multiple
            onChange={e => {
              // each pick ADDS to the list (the browser alone would replace the earlier pick)
              const picked = Array.from(e.target.files || []);
              setFiles(prev => [...prev, ...picked.filter(f => !prev.some(p => p.name === f.name && p.size === f.size))]);
              setInputKey(k => k + 1);
            }} />
          {files.length > 0 && (
            <div className="field__hint" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span>{files.length} photo{files.length === 1 ? '' : 's'} chosen: {files.map(f => f.name).join(', ')}</span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setFiles([])}>Clear</button>
            </div>
          )}
        </div>
        <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={add}>
          {busy ? 'Adding…' : `Add to watchlist${files.length > 1 ? ` (${files.length} photos)` : ''}`}
        </button>
        {notice && (
          <div className="field__hint" style={{ color: notice.ok ? 'var(--green)' : 'var(--red)' }}>{notice.text}</div>
        )}
        <div className="field__hint">
          Matches need a front-on face seen 3 times; every alert says &quot;possible match&quot; and must be verified in person.
          To add more photos later, use the same name.
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
        {people.map(p => (
          <div key={p.name} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex' }}>
              {p.photos.slice(0, 3).map((src, i) => src && (
                <img key={i} src={src} alt={p.name}
                  style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 6, marginLeft: i ? -10 : 0, border: '2px solid var(--bg, #111)' }} />
              ))}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{p.name}</div>
              <div className="field__hint" style={{ marginTop: 0 }}>{p.photos.length} photo{p.photos.length === 1 ? '' : 's'} · added {p.added}</div>
            </div>
            <button type="button" className="btn btn--danger btn--sm" onClick={() => remove(p.ids)}>Remove</button>
          </div>
        ))}
      </div>
    </div>
  );
}
