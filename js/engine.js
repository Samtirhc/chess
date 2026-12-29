// Local Stockfish Web Worker Integration (0 API Tokens)
const Engine = (() => {
  let worker = null;
  let isReady = false;
  let currentEval = 0.0; // always from White's perspective (+ = White, - = Black)
  let currentTurn = "w";
  let bestMove = null;
  let pvMoves = {}; // multipv index -> move
  let onEvalCallback = null;
  let onBestMoveCallback = null;
  let safetyTimer = null;

  function logStatus(msg) {
    const statusEl = document.getElementById("engine-status");
    if (statusEl) statusEl.textContent = msg;
  }

  function addLog(tag, message) {
    const logEl = document.getElementById("engine-log");
    if (!logEl) return;
    const row = document.createElement("div");
    row.className = "log-entry";
    row.innerHTML = `<span class="log-tag">[${tag}]</span><span>${message}</span>`;
    logEl.appendChild(row);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function init(onEval) {
    onEvalCallback = onEval;
    const statusEl = document.getElementById("engine-status");

    try {
      // Load Stockfish.js via Blob to avoid cross-origin Worker restrictions on GitHub Pages
      const stockfishUrl = "https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js";
      const blob = new Blob([`importScripts('${stockfishUrl}');`], { type: "application/javascript" });
      worker = new Worker(URL.createObjectURL(blob));

      worker.onmessage = (e) => {
        const line = typeof e.data === "string" ? e.data : "";
        if (line === "uciok") {
          isReady = true;
          logStatus("SF: Ready");
          worker.postMessage("setoption name MultiPV value 4");
          worker.postMessage("setoption name Skill Level value 20");
          worker.postMessage("isready");
          addLog("SYSTEM", "Stockfish พร้อมใช้งานแล้ว");
        } else if (line.startsWith("info") && line.includes("score ")) {
          parseInfo(line);
        } else if (line.startsWith("bestmove")) {
          clearTimeout(safetyTimer);
          const parts = line.split(" ");
          const bm = parts[1] || null;
          if (bm && bm !== "(none)") {
            bestMove = bm;
            logStatus(`SF: Ready | ${currentEval > 0 ? "+" : ""}${currentEval.toFixed(1)} | ${bestMove}`);
            if (onBestMoveCallback) {
              const cb = onBestMoveCallback;
              onBestMoveCallback = null;
              cb(bestMove, pvMoves);
            }
          }
        }
      };

      worker.postMessage("uci");
    } catch (err) {
      console.warn("Stockfish Worker unavailable:", err);
      if (statusEl) statusEl.textContent = "Stockfish: Offline";
    }
  }

  function parseInfo(line) {
    const pvMatch = line.match(/multipv (\d+)/);
    const pvIdx = pvMatch ? parseInt(pvMatch[1], 10) : 1;
    const moveMatch = line.match(/ pv ([a-h][1-8][a-h][1-8][qrbn]?)/);
    if (moveMatch) {
      pvMoves[pvIdx] = moveMatch[1];
    }

    if (pvIdx !== 1) return; // Eval bar always tracks multipv 1 (best line)

    const cpMatch = line.match(/score cp (-?\d+)/);
    const mateMatch = line.match(/score mate (-?\d+)/);

    let rawEval = currentEval;
    if (cpMatch) {
      rawEval = parseInt(cpMatch[1], 10) / 100;
    } else if (mateMatch) {
      const mateIn = parseInt(mateMatch[1], 10);
      rawEval = mateIn > 0 ? 99 : -99;
    }

    // Normalize to White's perspective so Eval Bar never flips on Black's turn
    currentEval = currentTurn === "b" ? -rawEval : rawEval;

    if (onEvalCallback) {
      onEvalCallback(currentEval, bestMove);
    }
  }

  function evaluate(fen, depth = 12, onBestMove = null) {
    if (!worker || !isReady) {
      if (onBestMove) onBestMove(null, {});
      return;
    }
    clearTimeout(safetyTimer);
    bestMove = null;
    pvMoves = {};
    currentTurn = fen.split(" ")[1] || "w";
    onBestMoveCallback = onBestMove;
    logStatus(`SF: Thinking (d${depth})...`);

    worker.postMessage("stop");
    worker.postMessage(`position fen ${fen}`);
    worker.postMessage(`go depth ${depth}`);

    if (onBestMove) {
      safetyTimer = setTimeout(() => {
        if (onBestMoveCallback) {
          const cb = onBestMoveCallback;
          onBestMoveCallback = null;
          logStatus("SF: Timeout fallback");
          cb(bestMove || pvMoves[1] || null, pvMoves);
        }
      }, 4500);
    }
  }

  function getEval() {
    return currentEval;
  }

  function getBestMove() {
    return bestMove;
  }

  return { init, evaluate, getEval, getBestMove, addLog };
})();
