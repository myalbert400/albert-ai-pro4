const test = require('node:test');
const assert = require('node:assert/strict');
const { createVideoPrediction, getVideoPrediction, requireConfig } = require('../video-provider');
const env = { REPLICATE_API_TOKEN: 'test-token', REPLICATE_VIDEO_MODEL: 'bytedance/seedance-1-pro', REPLICATE_VIDEO_IMAGE_FIELD: 'image' };

test('video provider fails closed when credentials or model are missing', () => {
  assert.throws(() => requireConfig({}), /not configured/);
});

test('text-to-video submits a prediction to the configured Replicate model', async () => {
  let request;
  const result = await createVideoPrediction({ prompt: 'A cinematic sunrise', env, fetchImpl: async (url, options) => {
    request = { url, options };
    return { ok: true, status: 201, text: async () => JSON.stringify({ id: 'abcdef123456', status: 'starting' }) };
  }});
  assert.equal(result.id, 'abcdef123456');
  assert.match(request.url, /models\/bytedance\/seedance-1-pro\/predictions$/);
  assert.equal(JSON.parse(request.options.body).input.prompt, 'A cinematic sunrise');
});

test('image-to-video validates and forwards a small image data URL', async () => {
  let body;
  await createVideoPrediction({ prompt: 'Animate gently', imageDataUrl: 'data:image/png;base64,aGVsbG8=', env, fetchImpl: async (_url, options) => {
    body = JSON.parse(options.body);
    return { ok: true, status: 201, text: async () => JSON.stringify({ id: 'abcdef123456' }) };
  }});
  assert.equal(body.input.image, 'data:image/png;base64,aGVsbG8=');
  await assert.rejects(() => createVideoPrediction({ prompt: 'x', imageDataUrl: 'https://bad.example/image.png', env, fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{}' }) }), /data URL/);
});

test('video status lookup validates ID and uses provider API', async () => {
  let requested;
  const prediction = await getVideoPrediction('abcdef123456', { env, fetchImpl: async (url) => {
    requested = url;
    return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'abcdef123456', status: 'succeeded', output: ['https://cdn.example/video.mp4'] }) };
  }});
  assert.match(requested, /predictions\/abcdef123456$/);
  assert.equal(prediction.status, 'succeeded');
  await assert.rejects(() => getVideoPrediction('../other-user', { env, fetchImpl: async () => { throw new Error('must not fetch'); } }), /Invalid video job ID/);
});
