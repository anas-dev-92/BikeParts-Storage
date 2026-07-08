let API_BASE = 'http://127.0.0.1:4317';
const TOKEN_KEY = 'bikeparts.token';

export async function initApi() {
  if (window.bikeparts?.getApiBase) {
    API_BASE = await window.bikeparts.getApiBase();
  }
  return API_BASE;
}

export function apiBase() { return API_BASE; }

// Full URL for a part image filename stored in the DB (or '' if none).
export function imageUrl(file) { return file ? `${API_BASE}/img/${file}` : ''; }

export function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else   localStorage.removeItem(TOKEN_KEY);
}

async function request(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  const t = getToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(API_BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const txt = await res.text();
  let data = null;
  try { data = txt ? JSON.parse(txt) : null; }
  catch { data = { error: txt.slice(0, 200) }; } // non-JSON body (e.g. an unexpected 500)
  if (res.status === 401) {
    setToken('');
    window.dispatchEvent(new Event('bikeparts:unauthorized'));
  }
  if (!res.ok) throw new Error(data?.error || res.statusText);
  return data;
}

export const api = {
  get:  (p)    => request('GET', p),
  post: (p, b) => request('POST', p, b),
  put:  (p, b) => request('PUT', p, b),
  del:  (p)    => request('DELETE', p)
};
