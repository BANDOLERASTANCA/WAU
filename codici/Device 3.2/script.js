const sheet = document.getElementById("sheet");
const info = document.getElementById("weightValue");

// i 35 caratteri della griglia: a-z e poi 1-9
const chars = "abcdefghijklmnopqrstuvwxyz123456789";

// i caratteri che reagiscono al rumore: le lettere di "unica" e il 7
const word = "unica7";

// il volume (da 0 a 1) sopra il quale c'è rumore
const threshold = 0.03;

// quanto restano neri dopo l'ultimo rumore, in millisecondi
const hold = 500;

// i quadrati che reagiscono al rumore
const targets = [];

// crea un quadrato per ogni carattere
for (const char of chars) {
  const cell = document.createElement("div");
  const glyph = document.createElement("span");
  cell.className = "cell";
  glyph.className = "glyph";
  glyph.textContent = char;
  cell.appendChild(glyph);
  sheet.appendChild(cell);

  if (word.includes(char)) targets.push(cell);
}

async function start() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let lastNoise = -Infinity;

    // alcuni browser tengono l'audio in pausa finché non c'è un gesto dell'utente
    const resume = () => audio.state === "suspended" && audio.resume();
    window.addEventListener("pointerdown", resume);
    window.addEventListener("keydown", resume);

    function loop(now) {
      // forma d'onda: valori da 0 a 255, il silenzio è 128
      analyser.getByteTimeDomainData(data);

      // il volume: quanto la forma d'onda si allontana dal silenzio (da 0 a 1)
      let sum = 0;
      for (const v of data) sum += Math.abs(v - 128) / 128;
      const volume = sum / data.length;

      // c'è rumore se il volume supera la soglia, e resta acceso per un po'
      if (volume > threshold) lastNoise = now;
      const loud = now - lastNoise < hold;

      // quadrato nero e lettera black italic, solo per i caratteri che reagiscono
      for (const cell of targets) cell.classList.toggle("loud", loud);
      info.textContent = "Volume: " + volume.toFixed(2) + " / Weight: " + (loud ? "900 italic" : 300);

      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  } catch (error) {
    info.textContent = "Error: " + error.message;
  }
}

start();
