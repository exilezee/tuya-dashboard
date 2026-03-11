import crypto from 'crypto';
import dotenv from 'dotenv';
dotenv.config();

const CLIENT_ID = process.env.TUYA_ACCESS_ID;
const SECRET = process.env.TUYA_ACCESS_SECRET;
const BASE_URL = 'https://openapi.tuyaeu.com';

function sortQueryParams(urlPath) {
  const idx = urlPath.indexOf('?');
  if (idx === -1) return urlPath;
  const base = urlPath.slice(0, idx);
  const query = urlPath.slice(idx + 1);
  const sorted = query.split('&').filter(Boolean).sort().join('&');
  return sorted ? `${base}?${sorted}` : base;
}

function calcSign(clientId, secret, accessToken, t, nonce, method, signPath, body = '') {
  const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
  const stringToSign = [method.toUpperCase(), bodyHash, '', signPath].join('\n');
  const strToHmac = accessToken
    ? `${clientId}${accessToken}${t}${nonce}${stringToSign}`
    : `${clientId}${t}${nonce}${stringToSign}`;
  return crypto.createHmac('sha256', secret).update(strToHmac).digest('hex').toUpperCase();
}

let token = null;
async function getToken() {
  if (token) return token;
  const t = Date.now().toString(), nonce = '', path = '/v1.0/token?grant_type=1';
  const sign = calcSign(CLIENT_ID, SECRET, '', t, nonce, 'GET', sortQueryParams(path));
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { client_id: CLIENT_ID, sign, t, sign_method: 'HMAC-SHA256', nonce }
  });
  const data = await res.json();
  if (!data.success) throw new Error(`Token failed: ${JSON.stringify(data)}`);
  token = data.result.access_token;
  console.log('✓ Token obtained');
  return token;
}

async function probe(path) {
  const accessToken = await getToken();
  const t = Date.now().toString(), nonce = '';
  const signPath = sortQueryParams(path);
  const sign = calcSign(CLIENT_ID, SECRET, accessToken, t, nonce, 'GET', signPath, '');
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { client_id: CLIENT_ID, access_token: accessToken, sign, t, sign_method: 'HMAC-SHA256', nonce, 'Content-Type': 'application/json' }
  });
  const data = await res.json();
  const status = data.success ? '✓' : `✗ [${data.code}] ${data.msg}`;
  console.log(`\n${status}  ${path}`);
  if (data.success) console.log('  result:', JSON.stringify(data.result).slice(0, 300));
}

await probe('/v1.0/iot-01/associated-users/devices?last_row_key=&page_size=20');
await probe('/v1.2/iot-01/associated-users/devices?last_row_key=&page_size=20');
await probe('/v2.0/cloud/thing/device/list-by-page?page_no=1&page_size=20');
await probe('/v1.0/cloud/user/list?page_no=1&page_size=10');
await probe('/v1.3/iot-03/devices?page_no=1&page_size=20');
await probe('/v2.0/cloud/thing/activation/device?category=dj&page_no=1&page_size=20');
