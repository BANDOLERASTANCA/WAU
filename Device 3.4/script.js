const MIN_SCORE = 0.2;
const GATE_DB = 2;
const VOICE_DB = 6;
const HIGH_DB = -32;
const BOLD_AT = 0.5;
const SPEAK_HOLD = 700;
const NAME_HOLD = 4000;
const REMOVE_AFTER = 2000;
const TOLERANCE = 75;
const LETTER_PX = 160;
const MOUTH_ACTIVE = 0.008;
const FACE_EVERY = 100;
const STORE = "body-s-known-2";
const STOPWORDS = ["ciao", "sì", "si", "no", "ok", "ehi", "hey", "prova", "test", "allora", "salve", "pronto", "buongiorno", "buonasera", "eccomi", "uno", "due", "tre"];

const BONES = [
  [5, 6, 3], [11, 12, 3], [5, 11, 4], [6, 12, 4],
  [5, 7, 3], [7, 9, 3], [6, 8, 3], [8, 10, 3],
  [11, 13, 4], [13, 15, 4], [12, 14, 4], [14, 16, 4],
  [17, 0, 3],
];

const $ = (id) => document.getElementById(id) || document.createElement("p");
const video = $("webcam");
const stage = document.getElementById("bodies") || $("sheet");
const info = $("value");
const heard = $("heard");
const warn = $("warn");

window.addEventListener("error", (e) => (warn.textContent = `Errore: ${e.message}`));
document.getElementById("start")?.remove();

const probe = document.createElement("canvas");
probe.width = 160;
const probeCtx = probe.getContext("2d", { willReadFrequently: true });

const people = new Map();
const known = [];
let detector, faceDetector, analyser, samples;
let faceNote = "";
let db = -100;
let floorDb = -60;
let loud = 0;
let soundSince = 0;
let speakingUntil = 0;
let frame = 0;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

function save() {
  try {
    const list = known.filter((e) => e.named && e.sig).map((e) => ({ letter: e.letter, sig: e.sig }));
    localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), list }));
  } catch (e) {}
}

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE));
    if (!data || Date.now() - data.at > 12 * 3600e3) return;
    data.list
      .filter((e) => e.sig.length === 12)
      .forEach((e) => known.push({ letter: e.letter, named: true, sig: e.sig, person: null }));
  } catch (e) {}
}

function setLetter(p, letter) {
  p.letters.forEach((l) => (l.el.textContent = letter));
}

function makePerson(id) {
  const el = document.createElement("div");
  el.className = "person";
  stage.appendChild(el);
  const letter = people.size === 0 ? "S" : "?";
  const letters = [];
  for (const [a, b, n] of BONES) {
    for (let i = 0; i < n; i++) {
      const span = document.createElement("span");
      span.textContent = letter;
      el.appendChild(span);
      letters.push({
        el: span, a, b,
        t: (i + 0.2 + Math.random() * 0.6) / n,
        phase: Math.random() * 6.28,
        tilt: (Math.random() - 0.5) * 0.5,
      });
    }
  }
  const pts = Array.from({ length: 18 }, () => ({ x: 0, y: 0, s: 0, tx: 0, ty: 0, ts: 0 }));
  const p = {
    id, el, letters, pts,
    named: false, namedAt: 0, matched: false,
    size: 40, targetSize: 40, italic: 0, css: "",
    seen: 0, sig: null, sigCount: 0,
    nose: null, shoulders: 0, mouth: [], talk: 0,
  };
  p.entry = { letter, named: false, sig: null, person: p };
  known.push(p.entry);
  people.set(id, p);
  return p;
}

function toScreen(k) {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  const s = Math.max(w / video.videoWidth, h / video.videoHeight);
  return [
    (w - video.videoWidth * s) / 2 + (video.videoWidth - k.x) * s,
    (h - video.videoHeight * s) / 2 + k.y * s,
  ];
}

function patch(cx, cy, half) {
  const f = probe.width / video.videoWidth;
  const r = Math.max(half * f, 2);
  const x = Math.round(clamp(cx * f - r, 0, probe.width - 1));
  const y = Math.round(clamp(cy * f - r, 0, probe.height - 1));
  const w = Math.max(1, Math.round(Math.min(r * 2, probe.width - x)));
  const h = Math.max(1, Math.round(Math.min(r * 2, probe.height - y)));
  const data = probeCtx.getImageData(x, y, w, h).data;
  const rgb = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    rgb[0] += data[i];
    rgb[1] += data[i + 1];
    rgb[2] += data[i + 2];
  }
  return rgb.map((v) => v / (data.length / 4));
}

function signature(k) {
  const [nose, l, r] = [k[0], k[5], k[6]];
  if (nose.score < MIN_SCORE || l.score < MIN_SCORE || r.score < MIN_SCORE) return null;
  const sw = Math.hypot(l.x - r.x, l.y - r.y);
  const mx = (l.x + r.x) / 2;
  const my = (l.y + r.y) / 2;
  return [
    ...patch(mx, my + sw * 0.6, sw * 0.2),
    ...patch(mx, my + sw * 1.1, sw * 0.2),
    ...patch(nose.x, nose.y, sw * 0.12),
    ...patch(nose.x, nose.y - sw * 0.45, sw * 0.1),
  ];
}

function recognize(p, now) {
  let best = null;
  let bestDist = TOLERANCE;
  for (const e of known) {
    if (e === p.entry || !e.sig) continue;
    if (e.person && now - e.person.seen < 400) continue;
    const d = Math.hypot(...e.sig.map((v, i) => v - p.sig[i]));
    if (d < bestDist) {
      best = e;
      bestDist = d;
    }
  }
  if (!best) return;
  if (best.person) best.person.seen = 0;
  known.splice(known.indexOf(p.entry), 1);
  p.entry = best;
  best.person = p;
  p.named = best.named;
  p.matched = true;
  setLetter(p, best.letter);
}

function updatePeople(poses) {
  const now = performance.now();
  probeCtx.drawImage(video, 0, 0, probe.width, probe.height);
  poses.forEach((pose, i) => {
    if (pose.keypoints.filter((k) => k.score > MIN_SCORE).length < 3) return;
    const id = pose.id ?? i;
    const p = people.get(id) || makePerson(id);
    p.seen = now;
    pose.keypoints.forEach((k, j) => {
      const pt = p.pts[j];
      [pt.tx, pt.ty] = toScreen(k);
      pt.ts = k.score;
      if (pt.s < MIN_SCORE) {
        pt.x = pt.tx;
        pt.y = pt.ty;
      }
    });
    const [l, r] = [p.pts[5], p.pts[6]];
    if (l.ts > MIN_SCORE && r.ts > MIN_SCORE) {
      p.targetSize = clamp(Math.hypot(l.tx - r.tx, l.ty - r.ty) * 0.4, 14, 120);
      p.shoulders = Math.hypot(pose.keypoints[5].x - pose.keypoints[6].x, pose.keypoints[5].y - pose.keypoints[6].y);
    }
    if (pose.keypoints[0].score > MIN_SCORE) p.nose = pose.keypoints[0];
    const sig = signature(pose.keypoints);
    if (!sig) return;
    p.sig = p.sig ? p.sig.map((v, c) => v + (sig[c] - v) * 0.4) : sig;
    p.sigCount++;
    p.entry.sig = p.sig;
    if (!p.named && !p.matched && p.sigCount < 200) recognize(p, now);
  });
}

function mouthSpeaker() {
  return [...people.values()].reduce((a, b) => (b.talk > (a ? a.talk : MOUTH_ACTIVE) ? b : a), null);
}

function speaker(now) {
  const list = [...people.values()];
  return (
    mouthSpeaker() ||
    list.find((p) => now - p.namedAt < NAME_HOLD) ||
    list.reduce((a, b) => (!a || b.size > a.size ? b : a), null)
  );
}

function personAt(x, y) {
  let best = null;
  let bestDist = Infinity;
  for (const p of people.values()) {
    if (!p.nose) continue;
    const d = Math.hypot(p.nose.x - x, p.nose.y - y);
    if (d < bestDist && d < Math.max(p.shoulders, 60)) {
      best = p;
      bestDist = d;
    }
  }
  return best;
}

async function watchMouths() {
  try {
    const seen = new Set();
    for (const face of await faceDetector.estimateFaces(video)) {
      const k = face.keypoints;
      const p = personAt(k[1].x, k[1].y);
      if (!p) continue;
      p.mouth.push(Math.hypot(k[13].x - k[14].x, k[13].y - k[14].y) / Math.hypot(k[10].x - k[152].x, k[10].y - k[152].y));
      if (p.mouth.length > 8) p.mouth.shift();
      seen.add(p);
    }
    for (const p of people.values()) {
      if (!seen.has(p)) {
        p.mouth = [];
        p.talk *= 0.7;
        continue;
      }
      if (p.mouth.length < 4) continue;
      const mean = p.mouth.reduce((a, b) => a + b, 0) / p.mouth.length;
      const std = Math.sqrt(p.mouth.reduce((a, b) => a + (b - mean) ** 2, 0) / p.mouth.length);
      p.talk += (std - p.talk) * 0.5;
    }
  } catch (e) {
    console.error(e);
  }
  setTimeout(watchMouths, FACE_EVERY);
}

async function loadFaces() {
  try {
    faceDetector = await faceLandmarksDetection.createDetector(faceLandmarksDetection.SupportedModels.MediaPipeFaceMesh, {
      runtime: "mediapipe",
      solutionPath: "https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh",
      maxFaces: 4,
      refineLandmarks: false,
    });
    watchMouths();
  } catch (e) {
    console.error(e);
    faceNote = " · Volti non disponibili";
  }
}

function parseName(text) {
  const t = text.toLowerCase().trim();
  const m = t.match(/(?:mi chiamo|sono|il mio nome è)\s+([a-zàèéìòù]+)/);
  if (m) return { name: m[1], explicit: true };
  if (/^[a-zàèéìòù]+$/.test(t) && !STOPWORDS.includes(t)) return { name: t, explicit: false };
  return null;
}

function nameTarget(explicit) {
  const voice = mouthSpeaker();
  if (voice) return explicit || (!voice.named && voice.entry.letter === "?") ? voice : null;
  const unnamed = [...people.values()].filter((p) => !p.named);
  return unnamed.filter((p) => p.entry.letter === "?").pop() || (explicit ? unnamed.pop() : null);
}

function giveName(p, name) {
  const letter = name[0].toUpperCase();
  setLetter(p, letter);
  p.named = true;
  p.namedAt = performance.now();
  p.entry.letter = letter;
  p.entry.named = true;
  save();
}

function listen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    heard.textContent = "Riconoscimento vocale non disponibile: usa Chrome o Safari";
    return;
  }
  const rec = new SR();
  rec.lang = "it-IT";
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let blocked = false;
  let assigned = new Map();
  rec.onstart = () => (assigned = new Map());
  rec.onspeechstart = () => (speakingUntil = performance.now() + SPEAK_HOLD);
  rec.onresult = (e) => {
    speakingUntil = performance.now() + SPEAK_HOLD;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const text = e.results[i][0].transcript;
      heard.textContent = `Sentito: ${text}`;
      const parsed = parseName(text);
      const who = parsed && (assigned.get(i) || nameTarget(parsed.explicit));
      if (who && people.has(who.id)) {
        assigned.set(i, who);
        giveName(who, parsed.name);
      }
      if (e.results[i].isFinal) assigned.delete(i);
    }
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") blocked = true;
  };
  rec.onend = () => {
    if (blocked) return;
    setTimeout(() => {
      try { rec.start(); } catch (e) {}
    }, 50);
  };
  rec.start();
}

function readLevel() {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  let peak = 0;
  for (const v of samples) {
    sum += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  const level = Math.max(Math.sqrt(sum / samples.length), peak * 0.35);
  db = 20 * Math.log10(Math.max(level, 1e-5));
}

function render(now) {
  requestAnimationFrame(render);
  readLevel();
  floorDb = clamp(db < floorDb ? db : floorDb + (db - floorDb) * 0.0002, -85, -30);
  const gate = floorDb + GATE_DB;
  const raw = clamp((db - gate) / (HIGH_DB - gate), 0, 1);
  loud += (raw - loud) * (raw > loud ? 1 : 0.2);
  const punch = Math.pow(loud, 0.5);

  if (db > floorDb + VOICE_DB) {
    soundSince = soundSince || now;
    if (now - soundSince > 80) speakingUntil = Math.max(speakingUntil, now + 400);
  } else {
    soundSince = 0;
  }

  const weight = Math.round((100 + 800 * punch) / 20) * 20;
  const talker = now < speakingUntil ? speaker(now) : null;
  const t = now / 1000;

  for (const p of people.values()) {
    if (now - p.seen > REMOVE_AFTER) {
      p.el.remove();
      people.delete(p.id);
      if (p.entry.person === p) {
        p.entry.person = null;
        if (!p.entry.sig) known.splice(known.indexOf(p.entry), 1);
      }
      continue;
    }
    p.italic += ((p === talker ? clamp(1 - loud / BOLD_AT, 0, 1) : 0) - p.italic) * 0.3;
    p.size += (p.targetSize * (1 + 0.3 * punch) - p.size) * 0.25;
    const css = `"ital" ${(Math.round(p.italic * 5) / 5).toFixed(1)}, "wdth" 0, "wght" ${weight}`;
    if (css !== p.css) {
      p.css = css;
      p.el.style.fontVariationSettings = css;
      p.el.style.fontWeight = weight;
    }

    for (const pt of p.pts) {
      pt.s = pt.ts;
      pt.x += (pt.tx - pt.x) * 0.4;
      pt.y += (pt.ty - pt.y) * 0.4;
    }
    const [l, r, neck] = [p.pts[5], p.pts[6], p.pts[17]];
    neck.x = (l.x + r.x) / 2;
    neck.y = (l.y + r.y) / 2;
    neck.s = Math.min(l.s, r.s);

    const scale = p.size / LETTER_PX;
    const wobble = p.size * (0.04 + 0.35 * punch);
    for (const letter of p.letters) {
      const a = p.pts[letter.a];
      const b = p.pts[letter.b];
      if (a.s < MIN_SCORE || b.s < MIN_SCORE) {
        letter.el.style.opacity = 0;
        continue;
      }
      const x = a.x + (b.x - a.x) * letter.t + Math.sin(t * 1.7 + letter.phase) * wobble;
      const y = a.y + (b.y - a.y) * letter.t + Math.cos(t * 1.3 + letter.phase) * wobble;
      letter.el.style.opacity = 1;
      letter.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${letter.tilt}rad) scale(${scale})`;
    }
  }

  if (frame++ % 10 === 0) {
    const asking = [...people.values()].some((p) => !p.named && p.entry.letter === "?");
    info.textContent = `Persone: ${people.size} · Livello: ${Math.round(db)} dB (fondo ${Math.round(floorDb)}) · Voce: ${talker ? "sì" : "no"}${asking ? " · Chi sei? Dì il tuo nome" : ""}${faceNote}`;
  }
}

async function detect() {
  try {
    const poses = await detector.estimatePoses(video);
    updatePeople(poses);
    warn.textContent = people.size ? "" : `Nessun corpo rilevato (${poses.length} pose): inquadra testa e spalle con più luce`;
  } catch (e) {
    console.error(e);
    warn.textContent = `Errore rilevamento: ${e.message || e}`;
  }
  requestAnimationFrame(detect);
}

async function start() {
  try {
    info.textContent = "Avvio webcam e microfono…";
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    video.srcObject = stream;
    await video.play();
    probe.height = Math.round((probe.width * video.videoHeight) / video.videoWidth);

    const audio = new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    ["pointerdown", "keydown"].forEach((ev) =>
      window.addEventListener(ev, () => audio.resume(), { once: true })
    );
    analyser = audio.createAnalyser();
    analyser.fftSize = 512;
    audio.createMediaStreamSource(stream).connect(analyser);
    samples = new Float32Array(analyser.fftSize);

    info.textContent = "Carico il modello del corpo…";
    await tf.setBackend("webgl");
    await tf.ready();
    detector = await poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, {
      modelType: poseDetection.movenet.modelType.MULTIPOSE_LIGHTNING,
      enableTracking: true,
      trackerType: poseDetection.TrackerType.BoundingBox,
      multiPoseMaxDimension: 320,
      minPoseScore: 0.2,
    });

    load();
    setInterval(save, 3000);
    requestAnimationFrame(render);
    detect();
    listen();
    loadFaces();
  } catch (e) {
    console.error(e);
    info.textContent = "Errore all'avvio: controlla permessi webcam/microfono e connessione";
    warn.textContent = `${e.name || "Errore"}: ${e.message || e}`;
  }
}

start();