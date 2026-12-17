const MIN_SCORE = 0.2;
const GATE_DB = 2;
const VOICE_DB = 6;
const HIGH_DB = -32;
const BOLD_AT = 0.5;
const SPEAK_HOLD = 700;
const NAME_HOLD = 4000;
const REMOVE_AFTER = 2000;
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

const people = new Map();
let detector, analyser, samples;
let db = -100;
let floorDb = -60;
let loud = 0;
let soundSince = 0;
let speakingUntil = 0;
let frame = 0;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

function setLetter(p, letter) {
  p.letter = letter;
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
    id, el, letters, pts, letter,
    named: false, namedAt: 0,
    size: 40, targetSize: 40, italic: 0, css: "", seen: 0,
  };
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

function updatePeople(poses) {
  const now = performance.now();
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
    }
  });
}

function speaker(now) {
  const list = [...people.values()];
  return (
    list.find((p) => now - p.namedAt < NAME_HOLD) ||
    list.reduce((a, b) => (!a || b.size > a.size ? b : a), null)
  );
}

function parseName(text) {
  const t = text.toLowerCase().trim();
  const m = t.match(/(?:mi chiamo|sono|il mio nome è)\s+([a-zàèéìòù]+)/);
  if (m) return m[1];
  return /^[a-zàèéìòù]+$/.test(t) && !STOPWORDS.includes(t) ? t : null;
}

function nameTarget() {
  const unnamed = [...people.values()].filter((p) => !p.named);
  return unnamed.filter((p) => p.letter === "?").pop() || unnamed.pop() || null;
}

function giveName(p, name) {
  setLetter(p, name[0].toUpperCase());
  p.named = true;
  p.namedAt = performance.now();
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
  rec.onstart = () => {
    assigned = new Map();
    heard.textContent = "Ascolto…";
  };
  rec.onspeechstart = () => (speakingUntil = performance.now() + SPEAK_HOLD);
  rec.onresult = (e) => {
    speakingUntil = performance.now() + SPEAK_HOLD;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const text = e.results[i][0].transcript;
      heard.textContent = `Sentito: ${text}`;
      const name = parseName(text);
      const who = name && (assigned.get(i) || nameTarget());
      if (who && people.has(who.id)) {
        assigned.set(i, who);
        giveName(who, name);
      }
      if (e.results[i].isFinal) assigned.delete(i);
    }
  };
  rec.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    heard.textContent = `Voce: ${e.error}`;
    if (e.error === "not-allowed" || e.error === "service-not-allowed") blocked = true;
  };
  rec.onend = () => {
    if (blocked) return;
    setTimeout(() => {
      try { rec.start(); } catch (e) {}
    }, 50);
  };
  ["pointerdown", "keydown"].forEach((ev) =>
    window.addEventListener(ev, () => {
      if (!blocked) return;
      blocked = false;
      try { rec.start(); } catch (e) {}
    })
  );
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

  const weight = Math.round((100 + 800 * punch) / 10) * 10;
  const talker = now < speakingUntil ? speaker(now) : null;
  const t = now / 1000;

  for (const p of people.values()) {
    if (now - p.seen > REMOVE_AFTER) {
      p.el.remove();
      people.delete(p.id);
      continue;
    }
    p.italic += ((p === talker ? clamp(1 - loud / BOLD_AT, 0, 1) : 0) - p.italic) * 0.3;
    p.size += (p.targetSize * (1 + 0.3 * punch) - p.size) * 0.25;
    const css = `"ital" ${p.italic.toFixed(1)}, "wdth" 0, "wght" ${weight}`;
    if (css !== p.css) {
      p.css = css;
      p.el.style.fontVariationSettings = css;
      p.el.style.fontWeight = weight;
    }
    p.el.style.fontSize = `${Math.round(p.size)}px`;

    for (const pt of p.pts) {
      pt.s = pt.ts;
      pt.x += (pt.tx - pt.x) * 0.4;
      pt.y += (pt.ty - pt.y) * 0.4;
    }
    const [l, r, neck] = [p.pts[5], p.pts[6], p.pts[17]];
    neck.x = (l.x + r.x) / 2;
    neck.y = (l.y + r.y) / 2;
    neck.s = Math.min(l.s, r.s);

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
      letter.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${letter.tilt}rad)`;
    }
  }

  if (frame++ % 10 === 0) {
    const asking = [...people.values()].some((p) => !p.named && p.letter === "?");
    info.textContent = `Persone: ${people.size} · Livello: ${Math.round(db)} dB (fondo ${Math.round(floorDb)}) · Voce: ${talker ? "sì" : "no"}${asking ? " · Chi sei? Dì il tuo nome" : ""}`;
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
    info.textContent = "Avvio webcam, microfono e modello…";
    const modelReady = (async () => {
      await tf.setBackend("webgl");
      await tf.ready();
      return poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, {
        modelType: poseDetection.movenet.modelType.MULTIPOSE_LIGHTNING,
        enableTracking: true,
        trackerType: poseDetection.TrackerType.BoundingBox,
        minPoseScore: 0.1,
      });
    })();
    modelReady.catch(() => {});

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    video.srcObject = stream;
    await video.play();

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
    detector = await modelReady;
    await detector.estimatePoses(video);

    requestAnimationFrame(render);
    detect();
    listen();
  } catch (e) {
    console.error(e);
    info.textContent = "Errore all'avvio: controlla permessi webcam/microfono e connessione";
    warn.textContent = `${e.name || "Errore"}: ${e.message || e}`;
  }
}

start();