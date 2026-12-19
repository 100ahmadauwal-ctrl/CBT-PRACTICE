/**
 * Camera and microphone for exam supervision. One stream is shared by the instructions page
 * (the device check) and the exam room, so the student is not asked twice.
 */

let stream = null;
let wanted = { video: false, audio: false };

export const mediaSupported = () => Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia);

const isLive = (s, want) =>
  s &&
  (!want.video || s.getVideoTracks().some((t) => t.readyState === 'live')) &&
  (!want.audio || s.getAudioTracks().some((t) => t.readyState === 'live'));

/** Turns on the camera and/or microphone (reusing the stream that is already on). */
export async function startMedia({ video = false, audio = false }) {
  if (stream && isLive(stream, { video, audio })) return stream;
  stopMedia();
  wanted = { video, audio };
  stream = await navigator.mediaDevices.getUserMedia({
    video: video ? { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 } } : false,
    // Noise suppression removes steady background hum, so what is left is mostly voices.
    // Automatic gain is off so a quiet room does not get turned up.
    audio: audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: false } : false,
  });
  return stream;
}

export const currentMedia = () => (stream && isLive(stream, wanted) ? stream : null);

export function stopMedia() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

/** A message a student can act on, for a failed startMedia(). */
export function mediaErrorMessage(err, { video, audio }) {
  const what = video && audio ? 'camera and microphone' : video ? 'camera' : 'microphone';
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return `Access to the ${what} was blocked. Tap the lock or camera icon next to the web address, allow the ${what}, then try again.`;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return `No ${what} was found on this device. Use a phone or computer that has one.`;
    case 'NotReadableError':
    case 'AbortError':
      return `The ${what} is being used by another app (for example a video call). Close that app, then try again.`;
    default:
      return `The ${what} could not be turned on. Use an up-to-date Chrome, Edge, Firefox or Safari, then try again.`;
  }
}

/** A JPEG photo from a playing <video>, small enough to send often. */
export function snapshot(video, { width = 320, quality = 0.6 } = {}) {
  if (!video || video.readyState < 2 || !video.videoWidth) return Promise.resolve(null);
  const scale = Math.min(1, width / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
}

/** Brightness and contrast of the picture: a covered or blacked-out camera is dark and flat. */
export function frameStats(video) {
  if (!video || video.readyState < 2 || !video.videoWidth) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 24;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, 32, 24);
  const { data } = ctx.getImageData(0, 0, 32, 24);
  let sum = 0;
  let sq = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sum += y;
    sq += y * y;
  }
  const mean = sum / n;
  return { mean, sd: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}

/** Sound level in the voice range (about 300 to 3400 Hz), in decibels (0 is the loudest). */
export function createLevelMeter(mediaStream) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || !mediaStream.getAudioTracks().length) return null;
  const ctx = new Ctx();
  const source = ctx.createMediaStreamSource(mediaStream);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1000;
  band.Q.value = 0.6;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(band);
  band.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  return {
    read() {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      analyser.getFloatTimeDomainData(buf);
      let sq = 0;
      for (let i = 0; i < buf.length; i += 1) sq += buf[i] * buf[i];
      const rms = Math.sqrt(sq / buf.length);
      return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
    },
    resume: () => ctx.resume().catch(() => {}),
    close: () => ctx.close().catch(() => {}),
  };
}

/** Records a few seconds of sound from the microphone as evidence. */
export function recordAudio(mediaStream, ms = 8000) {
  const tracks = mediaStream.getAudioTracks().filter((t) => t.readyState === 'live');
  if (!tracks.length || typeof MediaRecorder === 'undefined') return Promise.resolve(null);
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported?.(t));
  let recorder;
  try {
    recorder = new MediaRecorder(new MediaStream(tracks), { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 24000 });
  } catch (e) {
    return Promise.resolve(null);
  }
  const chunks = [];
  return new Promise((resolve) => {
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: (recorder.mimeType || type || 'audio/webm').split(';')[0] }) : null);
    recorder.onerror = () => resolve(null);
    recorder.start();
    setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), ms);
  });
}
