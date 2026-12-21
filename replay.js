const MIME_TYPES = [
  "video/mp4;codecs=avc1",
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4",
  "video/webm;codecs=h264",
  "video/webm;codecs=vp8",
  "video/webm",
  "video/webm;codecs=vp9",
];
const MIN_FINAL_MS = 3500;
const ROTATE_WAIT_MS = 1500;

function detectMobile() {
  try {
    if (
      typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches
    ) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors.
  }
  return typeof innerWidth === "number" && innerWidth <= 820;
}

function detectRecOptIn() {
  try {
    if (typeof location !== "undefined" && location.search) {
      return new URLSearchParams(location.search).get("rec") === "1";
    }
  } catch {
    // Ignore URL parse errors.
  }
  return false;
}

function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  if (typeof MediaRecorder.isTypeSupported !== "function") return "";
  for (const type of MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // Ignore probe errors and try next MIME type.
    }
  }
  return "";
}

function extensionFor(mime) {
  return mime && mime.includes("mp4") ? "mp4" : "webm";
}

function stopTracks(stream) {
  if (!stream) return;
  try {
    for (const track of stream.getTracks()) track.stop();
  } catch {
    // Safe no-op on restricted streams.
  }
}

export function createReplay(canvas) {
  const supported =
    !!canvas &&
    typeof canvas.captureStream === "function" &&
    typeof MediaRecorder !== "undefined";
  const isMobile = detectMobile();
  let enabled = !isMobile || detectRecOptIn();
  const captureFps = isMobile ? 15 : 24;
  const bitrate = isMobile ? 900000 : 1800000;
  const segmentMs = isMobile ? 10000 : 7500;
  const preferredMime = supported ? pickMime() : "";

  let activeMime = preferredMime;
  let stream = null;
  let recorder = null;
  let timer = 0;
  let gen = 0;
  let recording = false;
  let activeStart = 0;
  let stopPromise = null;
  let rotatingPromise = null;
  let prevClip = null;
  let lastClip = null;
  let finalClip = null;

  function pickBestClip() {
    if (lastClip && lastClip.blob.size > 0 && lastClip.ms >= MIN_FINAL_MS) {
      return lastClip;
    }
    if (prevClip && prevClip.blob.size > 0) return prevClip;
    if (lastClip && lastClip.blob.size > 0) return lastClip;
    return null;
  }

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
  }

  function waitWithTimeout(promise, ms) {
    if (!promise) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        resolve();
      };
      const t = setTimeout(done, ms);
      promise.then(done, done);
    });
  }

  function beginSegment(currentGen) {
    if (!recording || !stream || currentGen !== gen) return false;
    const chunks = [];
    const startedAt = performance.now();
    let sawChunk = false;
    let rec;
    try {
      const opts = activeMime
        ? { mimeType: activeMime, videoBitsPerSecond: bitrate }
        : { videoBitsPerSecond: bitrate };
      rec = new MediaRecorder(stream, opts);
    } catch {
      activeMime = "";
      try {
        rec = new MediaRecorder(stream);
      } catch {
        recording = false;
        stopTracks(stream);
        stream = null;
        return false;
      }
    }

    const done = new Promise((resolve) => {
      let resolved = false;
      const finish = (clip) => {
        if (resolved) return;
        resolved = true;
        resolve(clip);
      };
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          sawChunk = true;
          chunks.push(e.data);
        }
      };
      rec.onstop = () => {
        if (currentGen !== gen) {
          chunks.length = 0;
          finish(null);
          return;
        }
        const mime = rec.mimeType || activeMime || "video/webm";
        const blob = chunks.length ? new Blob(chunks, { type: mime }) : null;
        chunks.length = 0;
        const ms = Math.max(0, performance.now() - startedAt);
        if (blob && blob.size > 0) {
          prevClip = lastClip;
          lastClip = { blob, mime, ms };
        }
        finish(lastClip);
      };
      rec.onerror = () => {
        if (!sawChunk && activeMime) activeMime = "";
        finish(null);
      };
    });

    recorder = rec;
    activeStart = startedAt;
    rec._done = done;

    try {
      // No timeslice: single ondataavailable at segment stop avoids per-second IPC/GC overhead.
      rec.start();
    } catch {
      recording = false;
      recorder = null;
      stopTracks(stream);
      stream = null;
      return false;
    }

    clearTimer();
    timer = setTimeout(() => {
      if (!recording || currentGen !== gen || recorder !== rec) return;
      // Cleanly finish the active MediaRecorder before starting the next one
      // so mobile encoders never overlap two concurrent recording sessions.
      recorder = null;
      const prevDone = rec._done;
      try {
        if (rec.state === "recording") rec.stop();
      } catch {
        // Ignore stop errors during rotation.
      }
      const rot = waitWithTimeout(prevDone, ROTATE_WAIT_MS).then(() => {
        if (rotatingPromise === rot) rotatingPromise = null;
        if (!recording || currentGen !== gen || !stream) return;
        beginSegment(currentGen);
      });
      rotatingPromise = rot;
    }, segmentMs);

    return true;
  }

  function setEnabled(v) {
    enabled = !!v;
    if (!enabled && (recording || recorder || rotatingPromise)) {
      stop();
    }
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  function start() {
    if (!supported || !enabled || recording) return;
    reset();
    activeMime = preferredMime;
    try {
      stream = canvas.captureStream(captureFps);
    } catch {
      stream = null;
      return;
    }
    if (!stream) return;
    recording = true;
    const currentGen = gen;
    if (!beginSegment(currentGen)) {
      recording = false;
      stopTracks(stream);
      stream = null;
    }
  }

  function stop() {
    clearTimer();
    if (!recording && !recorder && !rotatingPromise) return;
    recording = false;
    const rec = recorder;
    const activeStream = stream;
    const pendingRot = rotatingPromise;
    recorder = null;
    stream = null;
    rotatingPromise = null;
    if (rec && rec.state !== "inactive") {
      const done = rec._done || Promise.resolve(null);
      try {
        rec.stop();
      } catch {
        stopTracks(activeStream);
        finalClip = pickBestClip();
        return;
      }
      const pendingStop = waitWithTimeout(done, ROTATE_WAIT_MS).then(() => {
        stopTracks(activeStream);
        finalClip = pickBestClip();
        if (stopPromise === pendingStop) stopPromise = null;
      });
      stopPromise = pendingStop;
    } else if (pendingRot) {
      const pendingStop = pendingRot.then(() => {
        stopTracks(activeStream);
        finalClip = pickBestClip();
        if (stopPromise === pendingStop) stopPromise = null;
      });
      stopPromise = pendingStop;
    } else {
      stopTracks(activeStream);
      finalClip = pickBestClip();
    }
  }

  function hasClip() {
    if (finalClip && finalClip.blob.size > 0) return true;
    if (lastClip && lastClip.blob.size > 0) return true;
    if (prevClip && prevClip.blob.size > 0) return true;
    if (stopPromise) return performance.now() - activeStart > 250;
    return false;
  }

  async function download(score) {
    if (stopPromise) {
      try {
        await stopPromise;
      } catch {
        // Ignore wait error and try available clip.
      }
    }
    const clip = finalClip || pickBestClip();
    if (!clip || !clip.blob || clip.blob.size === 0) return false;
    const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
    const ext = extensionFor(clip.mime || clip.blob.type);
    const url = URL.createObjectURL(clip.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Powder-Rush-" + cleanScore + "m." + ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  }

  function reset() {
    gen++;
    clearTimer();
    recording = false;
    stopPromise = null;
    rotatingPromise = null;
    const rec = recorder;
    const activeStream = stream;
    recorder = null;
    stream = null;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors on reset.
      }
    }
    stopTracks(activeStream);
    activeStart = 0;
    prevClip = null;
    lastClip = null;
    finalClip = null;
  }

  return {
    start,
    stop,
    hasClip,
    download,
    reset,
    setEnabled,
    isEnabled,
    supported,
  };
}
