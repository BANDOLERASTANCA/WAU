const DWELL = 900;
const MISTAKES = 0.15;
const SMOOTH = 0.35;
const MARGIN = 0.12;
const RESTART = 3000;
const CIRC = 113.1;

const video = document.getElementById("webcam");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");
const info = document.getElementById("value");
const sheet = document.getElementById("sheet");

const board = document.createElement("div");
board.className = "board";
board.innerHTML = '<div class="cell"></div>'.repeat(9);
sheet.appendChild(board);
const cells = [...board.children];

const cursor = document.createElement("div");
cursor.id = "cursor";
cursor.innerHTML = `
  <svg viewBox="0 0 44 44">
    <circle class="track" cx="22" cy="22" r="18" />
    <circle class="prog" cx="22" cy="22" r="18" />
  </svg>
  <div class="dot"></div>`;
document.body.appendChild(cursor);
const prog = cursor.querySelector(".prog");

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
const state = { board: Array(9).fill(null), turn: "X", over: false, starter: "O" };
const pos = { x: innerWidth / 2, y: innerHeight / 2, init: false };
const dwell = { cell: -1, since: 0 };
let lastSeen = 0;

const say = (text) => (info.textContent = text);

function result(b) {
  for (const line of LINES) {
    const [a, c, d] = line;
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return { w: b[a], line };
  }
  return b.every(Boolean) ? { w: "draw" } : null;
}

function minimax(b, turn, depth) {
  const r = result(b);
  if (r) return r.w === "O" ? 10 - depth : r.w === "X" ? depth - 10 : 0;
  const max = turn === "O";
  let best = max ? -Infinity : Infinity;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = turn;
    const s = minimax(b, max ? "X" : "O", depth + 1);
    b[i] = null;
    best = max ? Math.max(best, s) : Math.min(best, s);
  }
  return best;
}

function computerChoice() {
  const free = [];
  state.board.forEach((v, i) => !v && free.push(i));
  if (Math.random() < MISTAKES) return free[Math.floor(Math.random() * free.length)];
  let top = -Infinity;
  let moves = [];
  for (const i of free) {
    state.board[i] = "O";
    const s = minimax(state.board, "X", 1);
    state.board[i] = null;
    if (s > top) { top = s; moves = [i]; }
    else if (s === top) moves.push(i);
  }
  return moves[Math.floor(Math.random() * moves.length)];
}

function refreshMarks(r) {
  const b = state.board;
  const style = Array(9).fill("");
  for (const line of LINES) {
    const vals = line.map((i) => b[i]);
    const owner = vals.find(Boolean);
    const same = vals.filter((v) => v === owner).length;
    if (owner && same === 2 && vals.includes(null)) line.forEach((i) => b[i] && (style[i] = "bold"));
  }
  if (r && r.line) r.line.forEach((i) => (style[i] = "italic"));
  cells.forEach((c, i) => {
    const mark = c.querySelector(".mark");
    if (!mark) return;
    mark.classList.toggle("bold", style[i] === "bold");
    mark.classList.toggle("italic", style[i] === "italic");
  });
}

function computerTurn() {
  say("Il computer pensa…");
  setTimeout(() => !state.over && place(computerChoice(), "O"), 650);
}

function place(i, player) {
  state.board[i] = player;
  cells[i].innerHTML = `<span class="mark">${player}</span>`;
  cells[i].classList.remove("hover");
  const r = result(state.board);
  refreshMarks(r);
  if (r) return finish(r);
  state.turn = player === "X" ? "O" : "X";
  if (state.turn === "O") computerTurn();
  else say("Tocca a te: tieni il dito su una cella");
}

function finish(r) {
  state.over = true;
  if (r.line) r.line.forEach((i) => cells[i].classList.add("win"));
  say(r.w === "X" ? "Hai vinto!" : r.w === "O" ? "Ha vinto il computer" : "Pareggio");
  setTimeout(newGame, RESTART);
}

function newGame() {
  state.board.fill(null);
  state.over = false;
  state.starter = state.starter === "X" ? "O" : "X";
  state.turn = state.starter;
  cells.forEach((c) => { c.innerHTML = ""; c.className = "cell"; });
  dwell.cell = -1;
  if (state.turn === "O") computerTurn();
  else say("Tocca a te: tieni il dito su una cella");
}

function resetDwell() {
  dwell.cell = -1;
  prog.style.strokeDashoffset = CIRC;
}

function updateCursor(target) {
  if (!target) {
    cursor.style.display = "none";
    cells.forEach((c) => c.classList.remove("hover"));
    resetDwell();
    return;
  }
  if (!pos.init) {
    pos.x = target.x;
    pos.y = target.y;
    pos.init = true;
  }
  pos.x += (target.x - pos.x) * SMOOTH;
  pos.y += (target.y - pos.y) * SMOOTH;
  cursor.style.display = "block";
  cursor.style.transform = `translate(${pos.x}px, ${pos.y}px)`;

  const hit = cells.findIndex((c) => {
    const r = c.getBoundingClientRect();
    return pos.x >= r.left && pos.x <= r.right && pos.y >= r.top && pos.y <= r.bottom;
  });
  const playable = hit >= 0 && !state.over && state.turn === "X" && !state.board[hit];
  cells.forEach((c, i) => c.classList.toggle("hover", playable && i === hit));
  if (!playable) return resetDwell();

  const now = performance.now();
  if (dwell.cell !== hit) {
    dwell.cell = hit;
    dwell.since = now;
  }
  const p = Math.min((now - dwell.since) / DWELL, 1);
  prog.style.strokeDashoffset = CIRC * (1 - p);
  if (p >= 1) {
    resetDwell();
    place(hit, "X");
  }
}

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

function drawHand(points) {
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  if (!points) return;
  ctx.strokeStyle = "rgba(255,255,255,0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [a, b] of BONES) {
    ctx.moveTo(points[a].x, points[a].y);
    ctx.lineTo(points[b].x, points[b].y);
  }
  ctx.stroke();
  points.forEach((p, i) => {
    ctx.fillStyle = i === 8 ? "#ff3b00" : "#fff";
    ctx.beginPath();
    ctx.arc(p.x, p.y, i === 8 ? 6 : 3, 0, Math.PI * 2);
    ctx.fill();
  });
}

const clamp = (v) => Math.min(Math.max((v - MARGIN) / (1 - 2 * MARGIN), 0), 1);

async function loop(detector) {
  try {
    const hands = await detector.estimateHands(video, { flipHorizontal: false });
    if (hands.length) {
      const points = hands[0].keypoints;
      const tip = points[8];
      drawHand(points);
      lastSeen = performance.now();
      updateCursor({
        x: clamp(1 - tip.x / video.videoWidth) * innerWidth,
        y: clamp(tip.y / video.videoHeight) * innerHeight,
      });
    } else {
      drawHand(null);
      if (performance.now() - lastSeen > 250) {
        updateCursor(null);
        pos.init = false;
      }
    }
  } catch (e) {
    console.error(e);
  }
  requestAnimationFrame(() => loop(detector));
}

async function init() {
  try {
    say("Avvio webcam…");
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: "user" },
      audio: false,
    });
    await new Promise((res) => (video.onloadedmetadata = res));
    await video.play();
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;

    say("Carico il modello della mano…");
    await tf.setBackend("webgl");
    await tf.ready();
    const detector = await handPoseDetection.createDetector(
      handPoseDetection.SupportedModels.MediaPipeHands,
      {
        runtime: "mediapipe",
        solutionPath: "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915",
        modelType: "lite",
        maxHands: 1,
      }
    );
    newGame();
    loop(detector);
  } catch (e) {
    console.error(e);
    say("Errore: consenti la webcam e apri la pagina da localhost o https");
  }
}

init();