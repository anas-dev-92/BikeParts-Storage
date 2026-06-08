import React, { useEffect, useState } from 'react';
import { api, imageUrl } from '../api.js';

const blank = { sku: '', name: '', name_lao: '', category: '', unit: 'pcs', min_stock: 0, notes: '' };

export default function Parts({ user }) {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [imageData, setImageData] = useState(null);   // new image picked, as data URL
  const [imagePreview, setImagePreview] = useState(''); // what to show in the form
  const [err, setErr] = useState('');

  async function load() {
    setRows(await api.get('/api/parts' + (q ? `?q=${encodeURIComponent(q)}` : '')));
  }
  useEffect(() => { load(); }, [q]);

  function resetForm() {
    setForm(blank); setEditingId(null); setImageData(null); setImagePreview('');
  }

  function onPickImage(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => { setImageData(reader.result); setImagePreview(reader.result); };
    reader.readAsDataURL(f);
  }

  async function submit(e) {
    e.preventDefault();
    setErr('');
    try {
      let id = editingId;
      if (editingId) await api.put(`/api/parts/${editingId}`, form);
      else { const r = await api.post('/api/parts', form); id = r.id; }
      if (imageData) await api.post(`/api/parts/${id}/image`, { data: imageData });
      resetForm(); load();
    } catch (e) { setErr(e.message); }
  }

  function edit(p) {
    setEditingId(p.part_id);
    setForm({
      sku: p.sku, name: p.name, name_lao: p.name_lao || '', category: p.category || '',
      unit: p.unit || 'pcs', min_stock: p.min_stock || 0, notes: ''
    });
    setImageData(null);
    setImagePreview(imageUrl(p.image_path));
  }

  async function removeImage() {
    if (editingId) {
      try { await api.del(`/api/parts/${editingId}/image`); load(); } catch (e) { setErr(e.message); }
    }
    setImageData(null); setImagePreview('');
  }

  async function remove(id) {
    if (!confirm('Delete this part and all its movements?')) return;
    try { await api.del(`/api/parts/${id}`); load(); }
    catch (e) { alert(e.message); }
  }

  return (
    <>
      <h2>Parts</h2>
      <div className="card">
        <form onSubmit={submit}>
          <div className="row">
            <div><label>SKU</label><input value={form.sku} onChange={e => setForm({...form, sku: e.target.value})} required /></div>
            <div style={{ flex: 2 }}><label>Name</label><input value={form.name} onChange={e => setForm({...form, name: e.target.value})} required /></div>
            <div style={{ flex: 2 }}><label>Lao name (ຊື່ລາວ)</label><input lang="lo" value={form.name_lao} onChange={e => setForm({...form, name_lao: e.target.value})} /></div>
            <div><label>Category</label><input value={form.category} onChange={e => setForm({...form, category: e.target.value})} /></div>
            <div><label>Unit</label><input value={form.unit} onChange={e => setForm({...form, unit: e.target.value})} /></div>
            <div><label>Min stock</label><input type="number" step="0.01" value={form.min_stock} onChange={e => setForm({...form, min_stock: e.target.value})} /></div>
            <div style={{ flex: 0 }}>
              <button type="submit">{editingId ? 'Update' : 'Add part'}</button>
              {editingId && <button type="button" className="secondary" onClick={resetForm} style={{ marginLeft: 8 }}>Cancel</button>}
            </div>
          </div>
          <div className="row" style={{ alignItems: 'center', marginTop: 8 }}>
            <div style={{ flex: 0 }}>
              {imagePreview
                ? <img src={imagePreview} alt="" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 6, border: '1px solid #2a3142' }} />
                : <div style={{ width: 72, height: 72, borderRadius: 6, border: '1px dashed #2a3142', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: '#9aa3b2' }}>no image</div>}
            </div>
            <div>
              <label>Picture</label>
              <input type="file" accept="image/*" onChange={onPickImage} />
              {imagePreview && <button type="button" className="secondary" onClick={removeImage} style={{ marginLeft: 8 }}>Remove image</button>}
            </div>
          </div>
          {err && <div className="err">{err}</div>}
        </form>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <div><label>Search</label><input placeholder="SKU, name or category" value={q} onChange={e => setQ(e.target.value)} /></div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Pic</th><th>SKU</th><th>Name</th><th>Lao name</th><th>Category</th><th>Unit</th>
              <th className="right">On hand</th><th className="right">Min</th>
              <th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(p => {
              const low = p.min_stock > 0 && p.qty_on_hand <= p.min_stock;
              return (
                <tr key={p.part_id}>
                  <td>
                    {p.image_path
                      ? <img src={imageUrl(p.image_path)} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 4 }} />
                      : <span className="muted">—</span>}
                  </td>
                  <td>{p.sku}</td>
                  <td>{p.name}</td>
                  <td lang="lo">{p.name_lao}</td>
                  <td>{p.category}</td>
                  <td>{p.unit}</td>
                  <td className="right">{p.qty_on_hand}</td>
                  <td className="right">{p.min_stock}</td>
                  <td><span className={`tag ${low ? 'low' : 'ok'}`}>{low ? 'Low' : 'OK'}</span></td>
                  <td className="right">
                    <button className="secondary" onClick={() => edit(p)}>Edit</button>
                    {user?.role === 'admin' && <>{' '}<button className="danger" onClick={() => remove(p.part_id)}>Delete</button></>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={10} className="muted">No parts yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
