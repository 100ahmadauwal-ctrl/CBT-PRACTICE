import { useEffect, useRef, useState } from 'react';
import { createLevelMeter, frameStats, recordAudio, snapshot } from '../lib/proctor';

const RANDOM_PHOTO_MS = [60000, 150000]; // a photo at an unpredictable moment in this range
const COVER_CHECK_MS = 5000;
const COVER_CHECKS = 3; // ~15 s of a dark, flat picture
const COVER_COOLDOWN_MS = 60000;
const LEVEL_EVERY_MS = 200;
const NOISE_WINDOW = 15; // 3 s of samples
const NOISE_HITS = 10; // of which this many must be loud: a voice, not a tap or a cough
const NOISE_COOLDOWN_MS = 30000;
const NOISE_CLIP_MS = 8000;

const between = ([a, b]) => a + Math.random() * (b - a);

/**
 * Exam supervision through the camera and microphone. Shows the student their own camera
 * (so they know they are watched) and sends evidence to the exam officer:
 * - photos at the start, at random times and after every warning;
 * - a flag, photo and short recording when talking or noise is heard;
 * - a flag and photo when the camera is covered or the picture is black.
 * A camera or microphone that is switched off or unplugged is reported to the parent.
 */
export function ExamProctor({ stream, camera, microphone, upload, report, onLost, onNotice, warningTick }) {
  const videoRef = useRef(null);
  const [level, setLevel] = useState(0);
  const cb = useRef({});
  cb.current = { upload, report, onLost, onNotice };

  const photo = async (reason) => {
    if (!camera || document.visibilityState !== 'visible') return;
    const blob = await snapshot(videoRef.current);
    if (blob) cb.current.upload(blob, reason);
  };
  const photoRef = useRef(photo);
  photoRef.current = photo;

  // Camera picture, first photo and photos at random times
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return undefined;
    video.srcObject = stream;
    video.play().catch(() => {});
    if (!camera) return undefined;
    let random;
    const first = setTimeout(() => photoRef.current('start'), 2500);
    const next = () => {
      random = setTimeout(() => {
        photoRef.current('random');
        next();
      }, between(RANDOM_PHOTO_MS));
    };
    next();
    return () => {
      clearTimeout(first);
      clearTimeout(random);
    };
  }, [stream, camera]);

  // A photo after every warning (leaving the screen, copying...)
  useEffect(() => {
    if (!warningTick) return undefined;
    const t = setTimeout(() => photoRef.current('warning'), 500);
    return () => clearTimeout(t);
  }, [warningTick]);

  // Camera or microphone switched off, unplugged or taken by another app
  useEffect(() => {
    if (!stream) return undefined;
    const tracks = stream.getTracks();
    const handlers = tracks.map((t) => {
      const fn = () => cb.current.onLost(t.kind === 'video' ? 'camera' : 'microphone');
      t.addEventListener('ended', fn);
      return [t, fn];
    });
    return () => handlers.forEach(([t, fn]) => t.removeEventListener('ended', fn));
  }, [stream]);

  // Covered camera / black picture
  useEffect(() => {
    if (!camera || !stream) return undefined;
    let dark = 0;
    let quietUntil = 0;
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() < quietUntil) return;
      const s = frameStats(videoRef.current);
      if (!s) return;
      dark = s.mean < 18 || s.sd < 5 ? dark + 1 : 0;
      if (dark >= COVER_CHECKS) {
        dark = 0;
        quietUntil = Date.now() + COVER_COOLDOWN_MS;
        cb.current.report('camera_covered');
        cb.current.onNotice('Your camera looks covered or too dark. Keep your face clearly visible. This has been recorded.');
        photoRef.current('covered');
      }
    }, COVER_CHECK_MS);
    return () => clearInterval(t);
  }, [stream, camera]);

  // Talking and noise
  useEffect(() => {
    if (!microphone || !stream) return undefined;
    const meter = createLevelMeter(stream);
    if (!meter) return undefined;
    const wake = () => meter.resume();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    const history = []; // last 30 s, to learn how quiet the room normally is
    const recent = [];
    let quietUntil = Date.now() + 3000; // let the level settle first
    const t = setInterval(() => {
      const db = meter.read();
      history.push(db);
      if (history.length > 150) history.shift();
      const floor = [...history].sort((a, b) => a - b)[Math.floor(history.length * 0.2)] ?? -100;
      // Loud for this room, but never so sensitive that breathing counts, nor so deaf that speech is missed
      const threshold = Math.min(-30, Math.max(-45, floor + 15));
      recent.push(db > threshold);
      if (recent.length > NOISE_WINDOW) recent.shift();
      setLevel(Math.max(0, Math.min(1, (db + 70) / 50)));
      if (Date.now() < quietUntil || document.visibilityState !== 'visible') return;
      if (recent.filter(Boolean).length >= NOISE_HITS) {
        quietUntil = Date.now() + NOISE_COOLDOWN_MS;
        recent.length = 0;
        cb.current.report('noise');
        cb.current.onNotice('Talking or noise was picked up by your microphone and has been recorded. Keep quiet during the exam.');
        photoRef.current('noise');
        recordAudio(stream, NOISE_CLIP_MS).then((blob) => blob && cb.current.upload(blob, 'noise'));
      }
    }, LEVEL_EVERY_MS);
    return () => {
      clearInterval(t);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      meter.close();
    };
  }, [stream, microphone]);

  const label = [camera && 'Camera', microphone && 'microphone'].filter(Boolean).join(' and ');
  return (
    <div className="flex items-center gap-2" title={`${label} on: the exam officer can review photos and recordings`}>
      {camera ? (
        <div className="relative">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            aria-label="Your camera"
            className="w-16 h-12 sm:w-20 sm:h-[3.75rem] object-cover rounded border border-line bg-ink -scale-x-100"
          />
          <span className="absolute top-1 left-1 h-2 w-2 rounded-full bg-danger animate-pulse" aria-hidden />
        </div>
      ) : (
        // Audio only: the element is still needed to keep the stream flowing on some phones
        <video ref={videoRef} muted playsInline autoPlay className="hidden" />
      )}
      {microphone && (
        <div className="h-10 w-1.5 rounded bg-line flex flex-col justify-end overflow-hidden" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
          <div className="w-full bg-brand transition-[height] duration-150" style={{ height: `${Math.round(level * 100)}%` }} />
        </div>
      )}
      <span className="sr-only">{label} on</span>
    </div>
  );
}
