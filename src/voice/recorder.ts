import { MAX_VOICE_SECONDS } from '../types';

export interface ActiveRecordingHandle {
  stop: (discard?: boolean) => void;
}

export function isVoiceRecordingSupported(): boolean {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
  );
}

export function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export async function beginLocalVoiceCapture(callbacks: {
  onTick: (elapsedSec: number) => void;
  onComplete: (result: { blob: Blob; mimeType: string; durationSec: number }) => Promise<void> | void;
  onCancel: () => void;
}): Promise<ActiveRecordingHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const preferredMime = pickSupportedAudioMime();
  let recorder: MediaRecorder;
  try {
    recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 32000 })
      : new MediaRecorder(stream);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks: Blob[] = [];
  const startedAt = Date.now();
  let discarded = false;

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const timerId = window.setInterval(() => {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    callbacks.onTick(elapsed);
    if (elapsed >= MAX_VOICE_SECONDS) {
      stop(false);
    }
  }, 300);

  recorder.onstop = () => {
    window.clearInterval(timerId);
    stream.getTracks().forEach((tr) => tr.stop());
    if (discarded || chunks.length === 0) {
      callbacks.onCancel();
      return;
    }
    const finalMime = recorder.mimeType || preferredMime || 'audio/webm';
    const blob = new Blob(chunks, { type: finalMime });
    const durationSec = Math.max(1, Math.min(MAX_VOICE_SECONDS, Math.round((Date.now() - startedAt) / 1000)));
    void callbacks.onComplete({ blob, mimeType: finalMime, durationSec });
  };

  const stop = (discard = false): void => {
    discarded = discard;
    window.clearInterval(timerId);
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    stream.getTracks().forEach((tr) => tr.stop());
  };

  recorder.start(250);
  return { stop };
}
