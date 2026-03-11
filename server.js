import express from 'express';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import path from 'path';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const CLIENT_ID = process.env.TUYA_ACCESS_ID;
const SECRET = process.env.TUYA_ACCESS_SECRET;
const BASE_URL = 'https://openapi.tuyaeu.com';

// Token cache
let cachedToken = null;
let tokenExpiry = 0;

// Sort query params alphabetically for signing
function sortQueryParams(urlPath) {
  const idx = urlPath.indexOf('?');
  if (idx === -1) return urlPath;
  const base = urlPath.slice(0, idx);
  const query = urlPath.slice(idx + 1);
  const sorted = query.split('&').filter(Boolean).sort().join('&');
  return sorted ? `${base}?${sorted}` : base;
}

function calcSign(clientId, secret, accessToken, timestamp, nonce, method, signPath, body = '') {
  const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
  const stringToSign = [method.toUpperCase(), bodyHash, '', signPath].join('\n');
  const strToHmac = accessToken
    ? `${clientId}${accessToken}${timestamp}${nonce}${stringToSign}`
    : `${clientId}${timestamp}${nonce}${stringToSign}`;
  return crypto.createHmac('sha256', secret).update(strToHmac).digest('hex').toUpperCase();
}

async function getAccessToken() {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;

  const t = Date.now().toString();
  const nonce = '';
  const apiPath = '/v1.0/token?grant_type=1';
  const signPath = sortQueryParams(apiPath);
  const sign = calcSign(CLIENT_ID, SECRET, '', t, nonce, 'GET', signPath);

  const res = await fetch(`${BASE_URL}${apiPath}`, {
    headers: { client_id: CLIENT_ID, sign, t, sign_method: 'HMAC-SHA256', nonce },
  });
  const data = await res.json();
  if (!data.success) throw new Error(`Auth failed: ${data.msg} (code: ${data.code})`);

  cachedToken = data.result.access_token;
  tokenExpiry = Date.now() + (data.result.expire_time - 60) * 1000;
  return cachedToken;
}

async function tuyaApi(method, apiPath, body = null) {
  const token = await getAccessToken();
  const t = Date.now().toString();
  const nonce = '';
  const bodyStr = body ? JSON.stringify(body) : '';
  const signPath = sortQueryParams(apiPath);
  const sign = calcSign(CLIENT_ID, SECRET, token, t, nonce, method, signPath, bodyStr);

  const res = await fetch(`${BASE_URL}${apiPath}`, {
    method,
    headers: {
      client_id: CLIENT_ID,
      access_token: token,
      sign, t,
      sign_method: 'HMAC-SHA256',
      nonce,
      'Content-Type': 'application/json',
    },
    ...(body && { body: bodyStr }),
  });
  return res.json();
}

// Wrap routes with consistent error handling
const route = fn => async (req, res) => {
  try {
    const data = await fn(req);
    res.json(data);
  } catch (e) {
    console.error(e);
    res.status(500).json({ success: false, error: e.message });
  }
};

// Get all devices (with status embedded)
app.get('/api/devices', route(() =>
  tuyaApi('GET', '/v1.0/iot-01/associated-users/devices?last_row_key=&page_size=100')
));

// Get a single device's live status
app.get('/api/devices/:id/status', route(req =>
  tuyaApi('GET', `/v1.0/devices/${req.params.id}/status`)
));

// Get device specifications (capabilities)
app.get('/api/devices/:id/specifications', route(req =>
  tuyaApi('GET', `/v1.2/devices/${req.params.id}/specification`)
));

// Send command(s) to a device
app.post('/api/devices/:id/commands', route(req =>
  tuyaApi('POST', `/v1.0/devices/${req.params.id}/commands`, req.body)
));

// Get homes for room grouping (needs linked user uid)
app.get('/api/users', route(() =>
  tuyaApi('GET', '/v1.0/cloud/user/list?page_no=1&page_size=20')
));

app.get('/api/users/:uid/homes', route(req =>
  tuyaApi('GET', `/v1.0/users/${req.params.uid}/homes`)
));

app.get('/api/homes/:homeId/rooms', route(req =>
  tuyaApi('GET', `/v1.0/homes/${req.params.homeId}/rooms`)
));

// Debug: raw token info
app.get('/api/debug/token', route(async () => {
  cachedToken = null;
  tokenExpiry = 0;
  const token = await getAccessToken();
  return { success: true, token: token.slice(0, 8) + '...', expires_in: Math.round((tokenExpiry - Date.now()) / 1000) + 's' };
}));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Tuya Dashboard running → http://localhost:${PORT}`));
