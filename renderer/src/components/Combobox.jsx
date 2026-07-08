import React, { useEffect, useMemo, useRef, useState } from 'react';

// Searchable select: type to filter, pick with mouse or arrows+Enter.
// options: [{ value, label, hint? }]
// onCreate (optional): async (text) => newValue — shows an "Add …" row for unknown text.
// allowEmpty (optional): label for a "none" choice (e.g. walk-in customer).
// required (optional): native form validation — blocks submit while nothing is picked.
export default function Combobox({ options, value, onChange, placeholder, onCreate, allowEmpty, required }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState(null); // fixed-position rect for the list
  const wrapRef = useRef(null);
  const listRef = useRef(null);
  const openRef = useRef(false);
  openRef.current = open;

  const selected = options.find(o => String(o.value) === String(value));

  // One flat list of rows drives filtering, keyboard nav, and rendering alike.
  const rows = useMemo(() => {
    const q = text.trim().toLowerCase();
    const matches = (q
      ? options.filter(o => (o.label + ' ' + (o.hint || '')).toLowerCase().includes(q))
      : options
    ).slice(0, 50);
    const out = matches.map(o => ({
      key: `o${o.value}`, label: o.label, hint: o.hint,
      cls: String(o.value) === String(value) ? 'sel' : '',
      act: () => pick(o.value)
    }));
    if (allowEmpty) out.push({ key: 'empty', label: allowEmpty, cls: 'muted', act: () => pick('') });
    const canCreate = onCreate && q &&
      !options.some(o => o.label.toLowerCase() === text.trim().toLowerCase());
    if (canCreate) out.push({ key: 'create', label: `＋ Add “${text.trim()}”`, cls: 'create', act: create });
    if (out.length === 0) out.push({ key: 'none', label: 'No match', cls: 'muted', act: () => {} });
    return out;
  }, [options, text, value, allowEmpty, onCreate]); // eslint-disable-line react-hooks/exhaustive-deps

  // When (re)opening or refiltering, highlight the current selection if visible.
  useEffect(() => {
    const selIdx = rows.findIndex(r => r.cls === 'sel');
    setHi(selIdx >= 0 ? selIdx : 0);
  }, [text, open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function onDoc(e) {
      if (openRef.current && wrapRef.current && !wrapRef.current.contains(e.target)
          && !(listRef.current && listRef.current.contains(e.target))) {
        setOpen(false); setText('');
      }
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  // The list is position:fixed so scrollable containers can't clip it.
  // Place it under the input (or above when near the viewport bottom) and
  // close on any outside scroll/resize rather than tracking the input.
  useEffect(() => {
    if (!open) { setPos(null); return; }
    const r = wrapRef.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const up = below < 180 && r.top > below; // flip when there's more room above
    setPos({
      left: r.left,
      width: Math.max(r.width, 220),
      ...(up ? { bottom: window.innerHeight - r.top + 2 } : { top: r.bottom + 2 }),
      maxHeight: Math.min(240, (up ? r.top : below) - 8)
    });
    function onScroll(e) {
      if (listRef.current && listRef.current.contains(e.target)) return; // scrolling the list itself
      setOpen(false); setText('');
    }
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  function close() { setOpen(false); setText(''); }
  function pick(v) { onChange(v); close(); }
  async function create() {
    try {
      const v = await onCreate(text.trim());
      if (v !== undefined && v !== null) onChange(v);
      close();
    } catch (e) { alert(e.message); }
  }

  function onKey(e) {
    if (!open) {
      // Enter on a closed combobox submits the form like any other field;
      // only ArrowDown (or typing) opens the list.
      if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); rows[hi]?.act(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') close();
  }

  return (
    <div className="combo" ref={wrapRef}>
      <input
        value={open ? text : (selected ? selected.label : '')}
        placeholder={selected ? selected.label : (placeholder || 'Type to search…')}
        onChange={e => { setText(e.target.value); if (!open) setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        required={required && !selected}
      />
      {open && pos && (
        <div className="combo-list" ref={listRef} style={pos}>
          {rows.map((r, i) => (
            <div
              key={r.key}
              className={`combo-item ${r.cls}${i === hi ? ' hi' : ''}`}
              onMouseEnter={() => setHi(i)}
              onMouseDown={e => { e.preventDefault(); r.act(); }}
            >
              {r.label}
              {r.hint && <span className="combo-hint">{r.hint}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
