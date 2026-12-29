// Local Stockfish Web Worker Integration (0 API Tokens)
const Engine = (() => {
  let worker = null;
  let isReady = false;
  let currentEval = 0.0; // in pawns, positive = White advantage
  let bestMove = null;
  let onEvalCallback = null;
  let onBestMoveCallback = null;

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
          if (statusEl) statusEl.textContent = "Stockfish: Ready";
          worker.postMessage("isready");
        } else if (line.startsWith("info") && line.includes("score ")) {
          parseInfo(line);
        } else if (line.startsWith("bestmove")) {
          const parts = line.split(" ");
          bestMove = parts[1] || null;
          if (onBestMoveCallback && bestMove && bestMove !== "(none)") {
            const cb = onBestMoveCallback;
            onBestMoveCallback = null;
            cb(bestMove);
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
    const cpMatch = line.match(/score cp (-?\d+)/);
    const mateMatch = line.match(/score mate (-?\d+)/);

    if (cpMatch) {
      currentEval = parseInt(cpMatch[1], 10) / 100;
    } else if (mateMatch) {
      const mateIn = parseInt(mateMatch[1], 10);
      currentEval = mateIn > 0 ? 99 : -99;
    }

    if (onEvalCallback) {
      onEvalCallback(currentEval, bestMove);
    }
  }

  function evaluate(fen, depth = 12, onBestMove = null) {
    if (!worker || !isReady) return;
    bestMove = null;
    onBestMoveCallback = onBestMove;
    worker.postMessage("stop");
    worker.postMessage(`position fen ${fen}`);
    worker.postMessage(`go depth ${depth}`);
  }

  function getEval() {
    return currentEval;
  }

  function getBestMove() {
    return bestMove;
  }

  return { init, evaluate, getEval, getBestMove };
})();
