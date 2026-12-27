'use strict';

const API_BASE = 'https://api.replicate.com/v1';

function requireConfig(env = process.env) {
  const token = String(env.REPLICATE_API_TOKEN || '').trim();
  const model = String(env.REPLICATE_VIDEO_MODEL || '').trim();
  if (!token || !model) {
    const err = new Error('Video generation is not configured. Set REPLICATE_API_TOKEN and REPLICATE_VIDEO_MODEL.');
    err.statusCode = 503;
    throw err;
  }
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/i.test(model)) {
    const err = new Error('REPLICATE_VIDEO_MODEL must use the owner/model format.');
    err.statusCode = 500;
    throw err;
  }
  return { token, model };
}

async function apiRequest(url, options, fetchImpl = global.fetch) {
  const response = await fetchImpl(url, options);
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch (_) { data = {}; }
  if (!response.ok) {
    const err = new Error(String(data.detail || data.error || `Video provider returned HTTP ${response.status}`).slice(0, 500));
    err.statusCode = response.status === 429 ? 429 : 502;
    throw err;
  }
  return data;
}

async function createVideoPrediction({ prompt, imageDataUrl, env = process.env, fetchImpl }) {
  const { token, model } = requireConfig(env);
  const cleanPrompt = String(prompt || '').trim().slice(0, 1500);
  if (!cleanPrompt) { const e = new Error('A video prompt is required.'); e.statusCode = 400; throw e; }
  const input = { prompt: cleanPrompt };
  if (imageDataUrl) {
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(imageDataUrl));
    if (!match) { const e = new Error('Reference image must be a PNG, JPEG, or WebP data URL.'); e.statusCode = 400; throw e; }
    if (Buffer.byteLength(match[2], 'base64') > 180 * 1024) { const e = new Error('Reference image must be 180 KB or smaller for this initial integration.'); e.statusCode = 413; throw e; }
    const field = String(env.REPLICATE_VIDEO_IMAGE_FIELD || 'image').trim();
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(field)) { const e = new Error('Invalid REPLICATE_VIDEO_IMAGE_FIELD configuration.'); e.statusCode = 500; throw e; }
    input[field] = imageDataUrl;
  }
  return apiRequest(`${API_BASE}/models/${model}/predictions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'wait=5' },
    body: JSON.stringify({ input }),
    signal: AbortSignal.timeout(15000),
  }, fetchImpl);
}

async function getVideoPrediction(id, { env = process.env, fetchImpl } = {}) {
  const { token } = requireConfig(env);
  if (!/^[a-zA-Z0-9_-]{6,80}$/.test(String(id || ''))) { const e = new Error('Invalid video job ID.'); e.statusCode = 400; throw e; }
  return apiRequest(`${API_BASE}/predictions/${encodeURIComponent(id)}`, {
    method: 'GET', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000),
  }, fetchImpl);
}

module.exports = { createVideoPrediction, getVideoPrediction, requireConfig };
