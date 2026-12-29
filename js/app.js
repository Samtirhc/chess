// Main App: Chess.js State, Normalized FEN Matching, Opponent Auto-Reply
const App = (() => {
  const game = new Chess();
  let board = null;
  let curriculum = null;
  let currentOpening = null;
  let prevEval = 0.0;
  let selectedSquare = null; // [เพิ่มใหม่] เก็บค่าช่องที่ถูกคลิกเลือก

  // Strip halfmove & fullmove clocks for transposition-safe FEN matching
  function normalizeFen(fen) {
    return fen.split(" ").slice(0, 4).join(" ");
  }

  async function init() {
    initBoard();
    initClickToMove(); // [เพิ่มใหม่] เปิดใช้งานระบบคลิกเพื่อเดิน
    Engine.init(updateEvalBar);
    await loadCurriculum();
    bindEvents();
  }

  function initBoard() {
    board = Chessboard("board", {
      draggable: true,
      position: "start",
      pieceTheme: "https://chessboardjs.com/img/chesspieces/wikipedia/{piece}.png",
      onDragStart: (source, piece) => {
        clearHighlights(); // [เพิ่มใหม่] ล้างไฮไลต์หากผู้เล่นเปลี่ยนใจใช้วิธีลากแทน
        if (game.game_over()) return false;
        const turn = game.turn();
        if ((turn === "w" && piece.search(/^b/) !== -1) || (turn === "b" && piece.search(/^w/) !== -1)) {
          return false;
        }
      },
      onDrop: handlePlayerMove,
      onSnapEnd: () => board.position(game.fen())
    });
    $(window).resize(() => board.resize());
  }

  // ==========================================
  // [เพิ่มใหม่] ระบบ Click-to-Move & ไฮไลต์ช่อง
  // ==========================================
  function initClickToMove() {
    const style = document.createElement("style");
    style.innerHTML = `
      .highlight-selected {
        box-shadow: inset 0 0 3px 3px rgba(255, 255, 0, 0.85) !important;
        background-color: rgba(255, 255, 51, 0.4) !important;
      }
      .highlight-legal {
        background-image: radial-gradient(circle, rgba(0, 0, 0, 0.25) 22%, transparent 24%) !important;
      }
      .highlight-capture {
        box-shadow: inset 0 0 0 4px rgba(0, 0, 0, 0.25) !important;
      }
    `;
    document.head.appendChild(style);

    $("#board").on("click", ".square-55d63", function () {
      if (game.game_over()) return;

      const clickedSquare = $(this).attr("data-square");
      const pieceOnSquare = game.get(clickedSquare);
      const turn = game.turn();

      // 1. หากยังไม่ได้เลือกตัวหมาก -> เลือกตัวหมากฝ่ายตัวเอง
      if (!selectedSquare) {
        if (pieceOnSquare && pieceOnSquare.color === turn) {
          selectSquare(clickedSquare);
        }
        return;
      }

      // 2. หากคลิกซ้ำช่องเดิม -> ยกเลิกการเลือก
      if (selectedSquare === clickedSquare) {
        clearHighlights();
        return;
      }

      // 3. หากคลิกตัวหมากฝ่ายตัวเองตัวอื่น -> เปลี่ยนไปเลือกตัวนั้นแทน
      if (pieceOnSquare && pieceOnSquare.color === turn) {
        selectSquare(clickedSquare);
        return;
      }

      // 4. พยายามเดินหมากไปยังช่องเป้าหมาย (เรียกใช้ฟังก์ชันเดิม)
      const moveResult = handlePlayerMove(selectedSquare, clickedSquare);
      clearHighlights();

      if (moveResult !== "snapback") {
        board.position(game.fen()); // อัปเดตกระดานให้ตรงกับสถานะเกม
      }
    });
  }

  function selectSquare(square) {
    clearHighlights();
    selectedSquare = square;
    $(`#board .square-${square}`).addClass("highlight-selected");

    // ไฮไลต์ช่องที่ตัวหมากนี้สามารถเดินไปได้
    const moves = game.moves({ square: square, verbose: true });
    moves.forEach((m) => {
      const targetEl = $(`#board .square-${m.to}`);
      if (m.captured) {
        targetEl.addClass("highlight-capture");
      } else {
        targetEl.addClass("highlight-legal");
      }
    });
  }

  function clearHighlights() {
    selectedSquare = null;
    $("#board .square-55d63").removeClass("highlight-selected highlight-legal highlight-capture");
  }
  // ==========================================

  async function loadCurriculum() {
    const res = await fetch("data/curriculum.json");
    curriculum = await res.json();

    const catSelect = document.getElementById("select-category");
    catSelect.innerHTML = curriculum.categories
      .map((c) => `<option value="${c.id}">${c.name}</option>`)
      .join("");

    populateOpenings(curriculum.categories[0].id);
  }

  function populateOpenings(categoryId) {
    const cat = curriculum.categories.find((c) => c.id === categoryId);
    const openSelect = document.getElementById("select-opening");

    openSelect.innerHTML = cat.items
      .map((item) => {
        const label = item.available ? item.title : `${item.title} (Soon)`;
        return `<option value="${item.id}" ${!item.available ? "disabled" : ""}>${label}</option>`;
      })
      .join("");

    const firstAvailable = cat.items.find((i) => i.available);
    if (firstAvailable) {
      openSelect.value = firstAvailable.id;
      loadOpening(firstAvailable.id);
    }
  }

  async function loadOpening(openingId) {
    try {
      const res = await fetch(`data/openings/${openingId}.json`);
      currentOpening = await res.json();
      document.getElementById("opening-overview").textContent = currentOpening.overview;
      resetGame();

      // If player is Black, White (opponent) makes the first move
      if (currentOpening.player_color === "b") {
        setTimeout(() => playOpeningFirstMoveForWhite(), 350);
      }
    } catch (err) {
      console.error("Failed to load opening:", err);
    }
  }

  function playOpeningFirstMoveForWhite() {
    // Default 1. e4 for Caro-Kann
    const move = game.move("e4");
    if (move) {
      board.position(game.fen());
      updateMoveHistory();
      Engine.evaluate(game.fen());
    }
  }

  function handlePlayerMove(source, target) {
    const move = game.move({ from: source, to: target, promotion: "q" });
    if (move === null) return "snapback";

    const normFen = normalizeFen(game.fen());
    updateMoveHistory();
    Engine.evaluate(game.fen());

    const node = currentOpening?.nodes?.[normFen];
    if (node) {
      const badge = node.must_memorize ? `${node.tag} • ต้องจำ!` : node.tag;
      Coach.renderCoach(node.coach_speech, node.next_plan, badge, "Local Theory • 0 Tokens");

      if (node.opponent_replies && node.opponent_replies.length > 0) {
        const trapMode = document.getElementById("toggle-trap-mode").checked;
        const reply = trapMode
          ? node.opponent_replies[Math.floor(Math.random() * node.opponent_replies.length)]
          : node.opponent_replies[0];

        setTimeout(() => {
          game.move(reply);
          board.position(game.fen());
          updateMoveHistory();
          Engine.evaluate(game.fen());
        }, 400);
      }
    } else {
      // Off-book: check if blunder (>= 0.8 pawns drop)
      const currentEval = Engine.getEval();
      const drop = game.turn() === "b" ? prevEval - currentEval : currentEval - prevEval;
      if (drop >= 0.8) {
        Coach.explainWithGemini(game.fen(), move.san, currentEval.toFixed(1));
      } else {
        Coach.renderCoach(
          `เดิน ${move.san} (นอกตำราหลัก) — กด "Explain Move (AI)" หากต้องการให้โค้ชวิเคราะห์ตานี้`,
          "",
          "Off-Book",
          "Local Check • 0 Tokens"
        );
      }
    }

    prevEval = Engine.getEval();
  }

  function updateEvalBar(evalScore) {
    const clamped = Math.max(-5, Math.min(5, evalScore));
    const whitePct = 50 + clamped * 10;
    const blackPct = 100 - whitePct;

    document.getElementById("eval-bar-black").style.height = `${blackPct}%`;
    document.getElementById("eval-score").textContent =
      evalScore > 0 ? `+${evalScore.toFixed(1)}` : evalScore.toFixed(1);
  }

  function updateMoveHistory() {
    const history = game.history();
    const container = document.getElementById("move-history");
    container.innerHTML = history
      .map((m, i) => {
        const num = i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : "";
        return `<span class="move-pill">${num}${m}</span>`;
      })
      .join("");
    container.scrollTop = container.scrollHeight;
  }

  function resetGame() {
    clearHighlights(); // [เพิ่มใหม่] ล้างไฮไลต์เมื่อเริ่มเกมใหม่
    game.reset();
    const orientation = currentOpening?.player_color === "b" ? "black" : "white";
    board.orientation(orientation);
    board.position("start");
    prevEval = 0.0;
    updateEvalBar(0.0);
    updateMoveHistory();
    Coach.renderCoach(
      currentOpening ? `เริ่มฝึก ${currentOpening.title} ได้เลย!` : "พร้อมฝึกซ้อม!",
      "",
      "Ready",
      "Local Theory • 0 Tokens"
    );
  }

  function bindEvents() {
    document.getElementById("select-category").addEventListener("change", (e) => {
      populateOpenings(e.target.value);
    });

    document.getElementById("select-opening").addEventListener("change", (e) => {
      loadOpening(e.target.value);
    });

    document.getElementById("btn-reset").addEventListener("click", () => {
      resetGame();
      if (currentOpening?.player_color === "b") {
        setTimeout(() => playOpeningFirstMoveForWhite(), 350);
      }
    });

    document.getElementById("btn-undo").addEventListener("click", () => {
      clearHighlights(); // [เพิ่มใหม่] ล้างไฮไลต์เมื่อกด Undo
      game.undo();
      game.undo();
      board.position(game.fen());
      updateMoveHistory();
      Engine.evaluate(game.fen());
    });

    document.getElementById("btn-flip").addEventListener("click", () => {
      clearHighlights(); // [เพิ่มใหม่] ล้างไฮไลต์เมื่อพลิกกระดาน
      board.flip();
    });

    document.getElementById("btn-explain-ai").addEventListener("click", () => {
      const history = game.history();
      const lastMove = history[history.length - 1] || "Start";
      Coach.explainWithGemini(game.fen(), lastMove, Engine.getEval().toFixed(1));
    });

    // Settings Modal
    const modal = document.getElementById("settings-modal");
    document.getElementById("btn-settings").addEventListener("click", () => {
      document.getElementById("input-api-key").value = Coach.getApiKey();
      document.getElementById("select-model").value = Coach.getModel();
      modal.classList.remove("hidden");
    });

    document.getElementById("btn-close-modal").addEventListener("click", () => modal.classList.add("hidden"));

    document.getElementById("btn-save-settings").addEventListener("click", () => {
      const key = document.getElementById("input-api-key").value;
      const model = document.getElementById("select-model").value;
      Coach.saveSettings(key, model);
      modal.classList.add("hidden");
    });

    document.getElementById("btn-clear-cache").addEventListener("click", () => {
      Coach.clearCache();
      alert("ล้าง Cache เรียบร้อยแล้ว");
    });
  }

  return { init };
})();

$(document).ready(() => App.init());
