// script per rilevare la posizione dell'indice e applicarla alle 4 righe

// video e canvas per il rilevamento della mano
const video = document.getElementById("webcam");
const valueEl = document.getElementById("value");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");

// elementi delle 4 righe da modificare in base alla posizione dell'indice
const row1 = document.querySelectorAll(".row1 span");
const row2 = document.querySelectorAll(".row2 span");
const row3 = document.querySelectorAll(".row3 span");
const big = document.getElementById("big");

// variabile per il rilevatore della mano
let detector = null;
// stato corrente della posizione orizzontale dell'indice
let amount = 0; // 0 = sinistra, 1 = destra

// mappa un valore da un intervallo a un altro (il risultato resta dentro c-d)
function map(v, a, b, c, d) {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return c + t * (d - c);
}

// le ossa del dito: coppie di punti da collegare
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
];

// disegna la mano sul canvas, con linee tra le ossa e punti sulle articolazioni
function drawHand(k) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  BONES.forEach(([a, b]) => {
    ctx.beginPath();
    ctx.moveTo(k[a].x, k[a].y);
    ctx.lineTo(k[b].x, k[b].y);
    ctx.stroke();
  });
  ctx.fillStyle = "#f00";
  ctx.font = "10px Helvetica, Arial, sans-serif";
  k.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
    // il canvas è specchiato via CSS: ribalto il testo così si legge dritto
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(-1, 1);
    ctx.fillStyle = "#0f0";
    ctx.fillText(i, 5, -5);
    ctx.restore();
  });
  // cerchio verde sulla punta dell'indice
  ctx.strokeStyle = "#0f0";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(k[8].x, k[8].y, 6, 0, Math.PI * 2);
  ctx.stroke();
}

// rileva la mano e aggiorna la posizione dell'indice
async function detect() {
  // stima le mani presenti nel video
  const hands = await detector.estimateHands(video, { flipHorizontal: false });

  // se ci sono mani rilevate
  if (hands.length > 0) {
    // prendo la prima mano rilevata
    const k = hands[0].keypoints;

    // punto chiave dell'indice
    const indexTip = k[8];

    // posizione X specchiata (da 0 a 1)
    const x = video.videoWidth - indexTip.x;
    amount = map(x, 60, video.videoWidth - 60, 0, 1);

    // applico le variazioni alle 4 righe
    applyGlyph();

    drawHand(k);

    valueEl.textContent = "Index X: " + amount.toFixed(2);
  } else {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    valueEl.textContent = "Index X: -";
  }
  requestAnimationFrame(detect);
}

// applica le variazioni alle 4 righe basate sulla posizione dell'indice
function applyGlyph() {
  // 1. prima riga: il bold segue le lettere
  row1.forEach((letter, i) => {
    const pos = i / (row1.length - 1);
    const d = Math.abs(amount - pos);
    const wght = map(d, 0, 0.35, 900, 100);
    letter.style.fontVariationSettings = `"ital" 0, "wdth" 0, "wght" ${wght}`;
  });

  // 2. seconda riga: la spaziatura larga segue il dito
  row2.forEach((letter, i) => {
    if (i < row2.length - 1) {
      const pos = i / (row2.length - 2);
      const d = Math.abs(amount - pos);
      const space = map(d, 0, 0.45, 10, 0.5);
      letter.style.marginRight = space + "cqw";
    }
  });

  // 3. terza riga: aA thin (100), bB medium (500), cC black (900) + italic segue il dito
  row3.forEach((letter, i) => {
    const pos = i / (row3.length - 1);
    const d = Math.abs(amount - pos);
    const ital = map(d, 0, 0.3, 1, 0);

    let wght = 100; // aA,
    if (i >= 3) wght = 500; // bB,
    if (i >= 6) wght = 900; // cC

    letter.style.fontVariationSettings = `"ital" ${ital}, "wdth" 0, "wght" ${wght}`;
  });

  // 4. quarta riga: Unica77 parte grande e si rimpicciolisce seguendo il dito
  const size = map(amount, 0, 1, 26, 6.5);
  big.style.fontSize = size + "cqw";
}

// inizializzazione del video e del canvas, e avvio del rilevamento della mano
async function init() {
  try {
    await tf.setBackend("webgl");
    await tf.ready();
    detector = await handPoseDetection.createDetector(
      handPoseDetection.SupportedModels.MediaPipeHands,
      {
        runtime: "mediapipe",
        solutionPath: "https://cdn.jsdelivr.net/npm/@mediapipe/hands",
        modelType: "full",
        maxHands: 1,
      },
    );
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: "user" },
    });
    video.addEventListener("loadeddata", () => {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      detect();
    });
  } catch (e) {
    valueEl.textContent = "Error: " + e.message;
  }
}

applyGlyph();
init();