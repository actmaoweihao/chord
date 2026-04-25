const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

function loadEnv(envPath) {
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key && !(key in process.env)) process.env[key] = value;
  }
}
function trimEnv(name) { return (process.env[name] || '').trim(); }
function sha256Hex(input) { return crypto.createHash('sha256').update(input).digest('hex'); }
function hmac(key, data) { return crypto.createHmac('sha256', key).update(data).digest(); }
function getSignatureKey(secret, dateStamp, region, service) {
  const kDate = hmac(`AWS4${secret}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, 'aws4_request');
}
function sanitizeFileName(name) {
  return (name || 'audio.mp3').replace(/[^a-zA-Z0-9._-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || 'audio.mp3';
}
function resolveRainOssConfigFromEnv() {
  const endpointRaw = process.env.RAIN_OSS_ENDPOINT || process.env.OSS_ENDPOINT;
  const accessKeyId = process.env.RAIN_OSS_ACCESS_KEY_ID || process.env.OSS_ACCESS_KEY_ID;
  const secretAccessKey = process.env.RAIN_OSS_SECRET_ACCESS_KEY || process.env.OSS_SECRET_ACCESS_KEY;
  const bucket = process.env.RAIN_OSS_BUCKET || process.env.OSS_BUCKET || 'music';
  const region = process.env.RAIN_OSS_REGION || process.env.OSS_REGION || 'cn-nb1';
  const endpoint = endpointRaw ? endpointRaw.replace(/^https?:\/\//, '').replace(/\/+$/, '') : '';
  const publicBaseUrl = (process.env.RAIN_OSS_PUBLIC_BASE_URL || process.env.OSS_PUBLIC_BASE_URL || `https://${bucket}.${endpoint || `${region}.rains3.com`}`).replace(/\/+$/, '');
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, region, bucket, accessKeyId, secretAccessKey, publicBaseUrl };
}
async function uploadBufferToRainOss(config, filePath, prefix, contentType) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const fileName = path.basename(filePath);
  const objectKey = `${prefix}/${Date.now()}-${sanitizeFileName(fileName)}`;
  const host = `${config.bucket}.${config.endpoint}`;
  const url = `https://${host}/${objectKey}`;
  const bodyBuffer = fs.readFileSync(filePath);
  const payloadHash = sha256Hex(bodyBuffer);
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = `PUT\n/${objectKey}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`;
  const signingKey = getSignatureKey(config.secretAccessKey, dateStamp, config.region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      'Authorization': authorization,
    },
    body: bodyBuffer,
  });
  if (!res.ok) throw new Error(`OSS上传失败(${res.status}): ${String(await res.text()).slice(0, 300)}`);
  return { objectKey, url: `${config.publicBaseUrl}/${objectKey}` };
}
function resolveSunoApiConfigFromEnv() {
  const apiKey = trimEnv('SUNO_API_KEY') || trimEnv('SUNOAPI_API_KEY') || trimEnv('SUNO_API_TOKEN');
  const baseUrl = (trimEnv('SUNO_API_BASE_URL') || 'https://api.sunoapi.org').replace(/\/+$/, '');
  const callbackUrl = trimEnv('SUNO_CALLBACK_URL') || 'https://example.com/suno-callback';
  const defaultModel = trimEnv('SUNO_MODEL') || trimEnv('SUNO_UPLOAD_EXTEND_MODEL') || 'V5';
  return { apiKey, baseUrl, callbackUrl, defaultModel, enabled: Boolean(apiKey) };
}
function pickString(v) { return typeof v === 'string' ? v.trim() : ''; }
function pickNumber(v) { const n = Number(v); return Number.isFinite(n) ? n : undefined; }
function normalizeTrack(raw) {
  if (!raw || typeof raw !== 'object') return {};
  return {
    id: pickString(raw.id),
    audioUrl: pickString(raw.audioUrl) || pickString(raw.audio_url),
    streamAudioUrl: pickString(raw.streamAudioUrl) || pickString(raw.stream_audio_url),
    title: pickString(raw.title),
    tags: pickString(raw.tags),
    duration: pickNumber(raw.duration),
    modelName: pickString(raw.modelName) || pickString(raw.model_name),
  };
}
function extractTracks(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const data = payload.data || {};
  const response = data.response || {};
  const sourceArray = [response.sunoData, response.suno_data, data.sunoData, data.suno_data, data.data].find(Array.isArray);
  if (!Array.isArray(sourceArray)) return [];
  return sourceArray.map(normalizeTrack).filter(t => t.audioUrl || t.streamAudioUrl || t.id);
}
function requestJsonWithCurl(url, method, headers, body) {
  const args = ['-sS', '-X', method, '--max-time', '180', url];
  for (const [k, v] of Object.entries(headers || {})) args.push('-H', `${k}: ${v}`);
  if (body) args.push('--data-binary', '@-');
  args.push('-w', '\n__HTTP_STATUS__:%{http_code}');
  const out = spawnSync(process.platform === 'win32' ? 'curl.exe' : 'curl', args, { input: body || '', encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  if (out.status !== 0) throw new Error(`curl失败(${out.status}): ${out.stderr || out.stdout}`);
  const marker = '\n__HTTP_STATUS__:';
  const idx = out.stdout.lastIndexOf(marker);
  const text = idx >= 0 ? out.stdout.slice(0, idx) : out.stdout;
  const statusCode = Number(idx >= 0 ? out.stdout.slice(idx + marker.length).trim() : '0');
  let payload;
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { raw: text }; }
  return { statusCode, payload };
}
async function sunoRequest(config, apiPath, method, bodyObj) {
  const url = `${config.baseUrl}${apiPath}`;
  const body = bodyObj ? JSON.stringify(bodyObj) : '';
  const headers = { Authorization: `Bearer ${config.apiKey}` };
  if (bodyObj) headers['Content-Type'] = 'application/json';
  const { statusCode, payload } = requestJsonWithCurl(url, method, headers, body);
  if (statusCode < 200 || statusCode >= 300) throw new Error(`Suno API请求失败(${statusCode}): ${JSON.stringify(payload).slice(0, 400)}`);
  return payload;
}
async function submitUploadCoverTask(config, input) {
  const payload = await sunoRequest(config, '/api/v1/generate/upload-cover', 'POST', input);
  const code = Number(payload.code ?? -1);
  const data = payload.data || {};
  const taskId = pickString(data.taskId || data.task_id);
  if (code !== 200) throw new Error(`Suno upload-cover返回异常: code=${code}, msg=${pickString(payload.msg)}`);
  return { taskId, raw: payload };
}
async function getSunoTaskDetails(config, taskId) {
  const payload = await sunoRequest(config, `/api/v1/generate/record-info?taskId=${encodeURIComponent(taskId)}`, 'GET');
  const data = payload.data || {};
  return { status: pickString(data.status) || 'PENDING', errorMessage: pickString(data.errorMessage || data.error_message || payload.msg), tracks: extractTracks(payload), raw: payload };
}
function isSuccess(status) { const s = String(status || '').trim().toUpperCase(); return s === 'SUCCESS' || s === 'FIRST_SUCCESS'; }
function isFailed(status) { const s = String(status || '').trim().toUpperCase(); return ['CREATE_TASK_FAILED','GENERATE_AUDIO_FAILED','CALLBACK_EXCEPTION','SENSITIVE_WORD_ERROR','FAILED','ERROR'].includes(s); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
async function pollTask(config, taskId, maxAttempts = 36, intervalMs = 5000) {
  let latest = null;
  for (let i = 1; i <= maxAttempts; i++) {
    latest = await getSunoTaskDetails(config, taskId);
    const hasTracks = latest.tracks.some(t => t.audioUrl || t.streamAudioUrl);
    if (isSuccess(latest.status) || (String(latest.status).toUpperCase() === 'FIRST_SUCCESS' && hasTracks)) return { ...latest, attempts: i, timedOut: false };
    if (isFailed(latest.status)) return { ...latest, attempts: i, timedOut: false };
    if (i < maxAttempts) await sleep(intervalMs);
  }
  return { ...(latest || { status: 'PENDING', tracks: [], errorMessage: 'timeout' }), attempts: maxAttempts, timedOut: true };
}
function runFfprobeDuration(inputPath) {
  const out = spawnSync('ffprobe', ['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1', inputPath], { encoding: 'utf8' });
  if (out.status !== 0) throw new Error(`ffprobe失败: ${out.stderr || out.stdout}`);
  const n = Number(String(out.stdout).trim());
  if (!Number.isFinite(n) || n <= 0) throw new Error(`无法识别音频时长: ${inputPath}`);
  return n;
}
function runFfmpeg(args) {
  const out = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (out.status !== 0) throw new Error(`ffmpeg失败: ${out.stderr || out.stdout}`);
}
function finalizeSegment(inputPath, outputPath, targetDurationSeconds) {
  const fadeOutStart = Math.max(0, targetDurationSeconds - 0.9);
  runFfmpeg([
    '-y','-i',inputPath,'-vn','-af',
    [
      'aformat=sample_fmts=fltp','aresample=44100',
      `apad=pad_dur=${targetDurationSeconds.toFixed(6)}`,
      `atrim=0:${targetDurationSeconds.toFixed(6)}`,
      'highpass=f=45','lowpass=f=9800',
      'acompressor=threshold=0.18:ratio=2.1:attack=12:release=130:makeup=1.15',
      'afade=t=in:st=0:d=0.18',
      `afade=t=out:st=${fadeOutStart.toFixed(6)}:d=0.9`
    ].join(','),
    '-ar','44100','-ac','2','-c:a','libmp3lame','-q:a','2',outputPath
  ]);
}
async function main() {
  const cwd = process.cwd();
  loadEnv(path.join(cwd, '.env'));
  const sourcePath = path.join(cwd, 'public', '古风.mp3');
  const outDir = path.join(cwd, 'public', 'generate');
  const tempDir = path.join(cwd, '.tmp-suno-guofeng-' + Date.now());
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(tempDir, { recursive: true });

  const sourceDuration = runFfprobeDuration(sourcePath);
  const ossConfig = resolveRainOssConfigFromEnv();
  if (!ossConfig) throw new Error('缺少 OSS 配置');
  const sunoConfig = resolveSunoApiConfigFromEnv();
  if (!sunoConfig.enabled) throw new Error('缺少 SUNO_API_KEY');

  const uploaded = await uploadBufferToRainOss(ossConfig, sourcePath, 'xiaobai-create/suno-style/input', 'audio/mpeg');
  const style = [
    'instrumental only',
    'electronic guofeng fusion',
    'modern chinese electro arrangement',
    'ancient chinese melodic flavor with bright synth layers',
    'tight punchy electronic drums space reserved for future user drum overlay',
    'clean transient headroom, not too dense in percussion',
    'preserve the original melody contour, phrasing, harmony and core mood',
    'add subtle arpeggiated synth, airy pads, cinematic risers, controlled sub bass',
    'polished transition energy, elegant oriental atmosphere',
    'no vocals'
  ].join(', ');

  const submit = await submitUploadCoverTask(sunoConfig, {
    uploadUrl: uploaded.url,
    customMode: true,
    instrumental: true,
    model: sunoConfig.defaultModel,
    callBackUrl: sunoConfig.callbackUrl,
    prompt: 'instrumental only, no vocals, preserve melody contour and chinese guofeng mood',
    style,
    title: `GuofengElectro-${Date.now()}`,
    negativeTags: 'vocal lead, spoken word, rap, unrelated melody, hard rock, dense acoustic folk only, overly busy drums',
    audioWeight: 0.94,
    styleWeight: 0.56,
    weirdnessConstraint: 0.18,
  });
  if (!submit.taskId) throw new Error('Suno 未返回 taskId');

  console.log('TASK_ID=' + submit.taskId);
  console.log('UPLOADED_REF=' + uploaded.url);
  const poll = await pollTask(sunoConfig, submit.taskId, 36, 5000);
  const successTracks = (poll.tracks || []).filter(t => t.audioUrl || t.streamAudioUrl);
  console.log('FINAL_STATUS=' + poll.status);
  console.log('ATTEMPTS=' + poll.attempts);
  console.log('TRACK_COUNT=' + successTracks.length);
  if (!successTracks.length) {
    fs.writeFileSync(path.join(cwd, 'tmp-suno-guofeng-style-result.json'), JSON.stringify({ submit, poll }, null, 2));
    throw new Error(`Suno 未返回可用音频，状态=${poll.status}，错误=${poll.errorMessage || ''}`);
  }

  const selected = successTracks[0];
  const audioUrl = selected.audioUrl || selected.streamAudioUrl;
  const response = await fetch(audioUrl);
  if (!response.ok) throw new Error(`下载生成音频失败(${response.status})`);
  const rawPath = path.join(tempDir, 'suno-raw-1.mp3');
  fs.writeFileSync(rawPath, Buffer.from(await response.arrayBuffer()));

  const targetDuration = Math.min(sourceDuration, runFfprobeDuration(rawPath));
  const finalPath = path.join(outDir, '古风-electro-guofeng-suno.mp3');
  finalizeSegment(rawPath, finalPath, targetDuration);

  fs.writeFileSync(path.join(cwd, 'tmp-suno-guofeng-style-result.json'), JSON.stringify({ submit, poll, selectedTrack: selected, finalPath, sourceDuration, outputDuration: targetDuration }, null, 2));
  console.log('OUTPUT=' + finalPath);
}
main().catch((err) => { console.error(err && err.stack ? err.stack : String(err)); process.exit(1); });
