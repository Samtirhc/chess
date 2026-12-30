// Main App: Chess.js State, Normalized FEN Matching, Opponent Auto-Reply
const App = (() => {
  const game = new Chess();
  let board = null;
  let curriculum = null;
  let currentOpening = null;
  let prevEval = 0.0;
  let selectedSquare = null;
  let totalPlayerMoves = 0;
  let inBookMoves = 0;
  let pendingPromotion = null;
  let lastTelemetry = null;
  let queenMovesEarly = 0;
  let isEnemyPreviewMode = false;
  let previewUndoneMove = null;

  // Strip en-passant, halfmove & fullmove clocks for cross-library (chess.js / python-chess) FEN matching
  function normalizeFen(fen) {
    return fen.split(" ").slice(0, 3).join(" ");
  }

  async function init() {
    initBoard();
    bindEvents();
    Engine.init(updateEvalBar);
    try {
      await loadCurriculum();
    } catch (err) {
      console.error("Failed to load curriculum:", err);
      Coach.renderCoach("โหลดสารบัญบทเรียนไม่สำเร็จ กรุณาตรวจสอบโฟลเดอร์ data/ บน GitHub", "", "Load Error", "System", "!");
    }
  }

  function initBoard() {
    board = Chessboard("board", {
      draggable: true,
      position: "start",
      pieceTheme: "https://chessboardjs.com" + "/img/chesspieces/wikipedia/{piece}.png",
      onDragStart: (source, piece) => {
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

    // Tap / Click-to-move support for mobile & desktop
    $("#board").on("click", ".square-55d63", function () {
      if (game.game_over()) return;
      const square = $(this).attr("data-square");
      handleSquareClick(square);
    });
  }

  function clearArrows() {
    const svg = document.getElementById("board-arrows");
    if (!svg) return;
    svg.querySelectorAll("line").forEach((el) => el.remove());
  }

  function squareToCoords(sq) {
    const files = "abcdefgh";
    const fileIdx = files.indexOf(sq[0]);
    const rankIdx = parseInt(sq[1], 10) - 1;
    const isFlipped = board && board.orientation() === "black";
    const x = (isFlipped ? 7 - fileIdx : fileIdx) * 12.5 + 6.25;
    const y = (isFlipped ? rankIdx : 7 - rankIdx) * 12.5 + 6.25;
    return { x, y };
  }

  function drawArrow(fromSq, toSq, isDashed = false, clearExisting = true) {
    if (clearExisting) clearArrows();
    const svg = document.getElementById("board-arrows");
    if (!svg || !fromSq || !toSq) return;

    const from = squareToCoords(fromSq);
    const to = squareToCoords(toSq);
    const ns = svg.namespaceURI || ["http:/", "www.w3.org", "2000", "svg"].join("/");
    const line = document.createElementNS(ns, "line");

    line.setAttribute("x1", from.x);
    line.setAttribute("y1", from.y);
    line.setAttribute("x2", to.x);
    line.setAttribute("y2", to.y);
    line.setAttribute("stroke", isDashed ? "#f59e0b" : "#10b981");
    line.setAttribute("stroke-width", "2.2");
    line.setAttribute("stroke-linecap", "round");
    if (isDashed) line.setAttribute("stroke-dasharray", "3 2");
    line.setAttribute("marker-end", isDashed ? "url(#arrowhead-dashed)" : "url(#arrowhead-solid)");
    svg.appendChild(line);
  }

  function updateAccuracy() {
    const pct = totalPlayerMoves === 0 ? 100 : Math.round((inBookMoves / totalPlayerMoves) * 100);
    const badge = document.getElementById("accuracy-badge");
    if (badge) badge.textContent = `Accuracy: ${pct}%`;
  }

  const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const PIECE_NAMES = { p: "Pawn", n: "Knight", b: "Bishop", r: "Rook", q: "Queen", k: "King" };

  function calcMaterial(chessInst, forColorChar) {
    let score = 0;
    const b = chessInst.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = b[r][c];
        if (!sq || sq.type === "k") continue;
        score += (sq.color === forColorChar ? 1 : -1) * (PIECE_VALUES[sq.type] || 0);
      }
    }
    return score;
  }

  function buildVerifiedMoveFacts(gameBeforeMove, moveObj, gameAfterMove, evalBeforeWhite, evalAfterWhite, playerColorChar) {
    const userColor = playerColorChar === "b" ? "Black" : "White";
    const moverColor = moveObj.color === "b" ? "Black" : "White";
    const isUserMove = moveObj.color === playerColorChar;
    const sign = playerColorChar === "b" ? -1 : 1;

    const evalBeforeUser = parseFloat((evalBeforeWhite * sign).toFixed(2));
    const evalAfterUser = parseFloat((evalAfterWhite * sign).toFixed(2));
    const evalDeltaUser = parseFloat((evalAfterUser - evalBeforeUser).toFixed(2));

    const materialBeforeUser = calcMaterial(gameBeforeMove, playerColorChar);
    const materialAfterUser = calcMaterial(gameAfterMove, playerColorChar);
    const materialSwingUser = materialAfterUser - materialBeforeUser;

    const capType = moveObj.captured || null;
    const capVal = capType ? PIECE_VALUES[capType] : 0;
    const movedVal = PIECE_VALUES[moveObj.piece] || 0;
    const capturedPiece = capType ? `${PIECE_NAMES[capType]} (+${capVal})` : null;

    // Destination square audit
    const oppReplies = gameAfterMove.moves({ verbose: true }).filter((m) => m.to === moveObj.to);
    const canBeRecaptured = oppReplies.length > 0;
    let lowestAttacker = null;
    let lowestAttackerVal = 99;
    oppReplies.forEach((m) => {
      const v = PIECE_VALUES[m.piece] || 99;
      if (v < lowestAttackerVal) {
        lowestAttackerVal = v;
        lowestAttacker = `${PIECE_NAMES[m.piece]} (${v})`;
      }
    });

    // Check if friendly piece defends moveObj.to
    let isDefendedAfterMove = false;
    const testDef = new Chess(gameAfterMove.fen());
    const parts = testDef.fen().split(" ");
    parts[1] = moveObj.color;
    try {
      const defCheck = new Chess(parts.join(" "));
      isDefendedAfterMove = defCheck.moves({ verbose: true }).some((m) => m.to === moveObj.to);
    } catch (e) {}

    let netTradeOutcome = "Quiet / Positional move (0)";
    if (capType) {
      if (!canBeRecaptured) {
        netTradeOutcome = `Won ${PIECE_NAMES[capType]} (+${capVal}) cleanly`;
      } else if (capVal > movedVal) {
        netTradeOutcome = `Won ${PIECE_NAMES[capType]} (+${capVal}) even if recaptured (+${capVal - movedVal} net gain)`;
      } else if (capVal === movedVal && isDefendedAfterMove) {
        netTradeOutcome = `Equal trade (${PIECE_NAMES[capType]} for ${PIECE_NAMES[moveObj.piece]}, 0)`;
      } else {
        netTradeOutcome = `Captured ${PIECE_NAMES[capType]} (+${capVal}) but ${PIECE_NAMES[moveObj.piece]} (-${movedVal}) can be recaptured`;
      }
    } else if (canBeRecaptured && !isDefendedAfterMove) {
      netTradeOutcome = `Hung ${PIECE_NAMES[moveObj.piece]} (-${movedVal}) for free`;
    }

    // Tactical radar
    const boardArr = gameAfterMove.board();
    const userHangingPieces = [];
    const opponentHangingPieces = [];
    const pinnedPieces = [];
    const files = "abcdefgh";
    const oppMovesAll = gameAfterMove.moves({ verbose: true });

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = boardArr[r][c];
        if (!sq || sq.type === "k") continue;
        const sqName = files[c] + (8 - r);
        if (sq.color !== gameAfterMove.turn()) {
          const atk = oppMovesAll.find((m) => m.to === sqName && m.captured);
          if (atk) {
            const desc = `${sq.color === "w" ? "White" : "Black"} ${PIECE_NAMES[sq.type]} on ${sqName} (attacked by ${PIECE_NAMES[atk.piece]})`;
            if (sq.color === playerColorChar) userHangingPieces.push(desc);
            else opponentHangingPieces.push(desc);
          }
        }
        const testPin = new Chess(gameAfterMove.fen());
        testPin.remove(sqName);
        if (testPin.in_check() && sq.color === testPin.turn()) {
          pinnedPieces.push(`${sq.color === "w" ? "White" : "Black"} ${PIECE_NAMES[sq.type]} on ${sqName} pinned to King`);
        }
      }
    }

    const statusFlags = {
      inCheck: gameAfterMove.in_check(),
      isCheckmate: gameAfterMove.in_checkmate(),
      isStalemate: gameAfterMove.in_stalemate(),
      isDraw: gameAfterMove.in_draw(),
      isCastle: moveObj.san === "O-O" || moveObj.san === "O-O-O",
      isEnPassant: moveObj.flags.includes("e"),
      isPromotion: Boolean(moveObj.promotion)
    };

    const moveNumber = Math.ceil(gameAfterMove.history().length / 2);
    const capText = capturedPiece ? `, capturing ${capturedPiece}` : "";
    const factSentence = `${isUserMove ? "User" : "Opponent"} (${moverColor}) played ${moveObj.san} (${PIECE_NAMES[moveObj.piece]} ${moveObj.from}->${moveObj.to})${capText}. Material: ${materialBeforeUser >= 0 ? "+" : ""}${materialBeforeUser} -> ${materialAfterUser >= 0 ? "+" : ""}${materialAfterUser}. Eval: ${evalBeforeUser} -> ${evalAfterUser} (${evalDeltaUser >= 0 ? "+" : ""}${evalDeltaUser}).`;

    return {
      userColor,
      moverColor,
      isUserMove,
      moveNumber,
      moveSan: moveObj.san,
      movedPiece: `${moverColor} ${PIECE_NAMES[moveObj.piece]} from ${moveObj.from} to ${moveObj.to}`,
      capturedPiece,
      destinationSquareStatus: { canBeRecaptured, lowestAttacker, isDefendedAfterMove, netTradeOutcome },
      materialBeforeUser,
      materialAfterUser,
      materialSwingUser,
      evalBeforeUser,
      evalAfterUser,
      evalDeltaUser,
      statusFlags,
      userHangingPieces: userHangingPieces.slice(0, 4),
      opponentHangingPieces: opponentHangingPieces.slice(0, 4),
      pinnedPieces: pinnedPieces.slice(0, 4),
      factSentence,
      fen: gameAfterMove.fen(),
      pgn: gameAfterMove.pgn()
    };
  }

  function detectCoachTrigger(moveObj, f) {
    const coachMode = document.getElementById("select-coach-mode")?.value || "hybrid";
    if (coachMode === "polite") return null; // Mode 4: Polite = no auto-triggers
    if (!document.getElementById("toggle-auto-coach")?.checked) return null;
    const evalTriggerOn = document.getElementById("toggle-eval-trigger")?.checked !== false;

    if (f.statusFlags.isCheckmate) return "CHECKMATE";
    if (f.capturedPiece && f.capturedPiece.includes("Queen") && f.evalDeltaUser > 1.5) return "HUGE_WIN";

    // Hard Gate: NEVER fire negative roast if evalDeltaUser >= -0.5 or materialSwingUser > 0
    const canRoast = evalTriggerOn && f.evalDeltaUser < -0.5 && f.materialSwingUser <= 0;
    if (canRoast && f.evalDeltaUser <= -3.0 && (moveObj.piece === "q" || f.userHangingPieces.some((h) => h.includes("Queen")))) return "BOTEZ_GAMBIT";
    if (canRoast && f.evalDeltaUser <= -1.5) return "BLUNDER";

    if (moveObj.piece === "r" && f.destinationSquareStatus.canBeRecaptured && !f.destinationSquareStatus.isDefendedAfterMove && f.evalAfterUser >= -0.2) return "SACRIFICE_THE_ROOK";
    if (f.statusFlags.isEnPassant) return "EN_PASSANT";
    if (canRoast && f.statusFlags.isCastle && f.evalDeltaUser <= -1.0) return "SUICIDE_CASTLE";
    if (f.statusFlags.inCheck && (moveObj.to[1] === "1" || moveObj.to[1] === "8") && moveObj.piece !== "p") return "BACK_RANK";
    if (game.in_threefold_repetition()) return "REPETITION_DRAW";
    if (moveObj.piece !== "p" && f.userHangingPieces.length > 0 && (f.statusFlags.inCheck || moveObj.captured)) return "DANGER_LEVELS";
    if (f.pinnedPieces.length > 0) return "PIN_IT_TO_WIN_IT";
    if (canRoast && moveObj.piece === "q" && f.moveNumber <= 6) {
      queenMovesEarly++;
      if (queenMovesEarly >= 2) return "EARLY_QUEEN";
    }
    if (moveObj.piece === "k" && !f.statusFlags.isCastle) {
      const rank = parseInt(moveObj.to[1], 10);
      if (((moveObj.color === "w" && rank >= 3) || (moveObj.color === "b" && rank <= 6)) && f.evalDeltaUser >= -0.5) return "KING_WALK";
    }
    const title = currentOpening?.title || "";
    if (f.moveNumber <= 2 && /Caro-Kann|Vienna|London|Scandinavian|Pirc|Englund|Wayward/i.test(title)) return "GOTHAM_PROPAGANDA";
    if (moveObj.piece === "p" && f.moveNumber <= 4 && /^(e4|d4|c4|e5|d5|c5)$/.test(moveObj.san) && f.evalDeltaUser >= -0.2) return "SMASH_THE_CENTER";
    return null;
  }

  function clearSelection() {
    selectedSquare = null;
    $("#board .square-55d63").removeClass("square-selected");
  }

  function handleSquareClick(square) {
    if (!selectedSquare) {
      const piece = game.get(square);
      if (!piece || piece.color !== game.turn()) return;
      selectedSquare = square;
      $(`#board .square-${square}`).addClass("square-selected");
      return;
    }

    if (selectedSquare === square) {
      clearSelection();
      return;
    }

    const result = handlePlayerMove(selectedSquare, square);
    clearSelection();
    if (result === "snapback") {
      // If clicked another own piece, select it instead
      const piece = game.get(square);
      if (piece && piece.color === game.turn()) {
        selectedSquare = square;
        $(`#board .square-${square}`).addClass("square-selected");
      }
    } else {
      board.position(game.fen());
    }
  }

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
      // Re-index nodes by 3-field normalized FEN for chess.js 0.10.3 compatibility
      if (currentOpening?.nodes) {
        const normalizedNodes = {};
        for (const [k, v] of Object.entries(currentOpening.nodes)) {
          normalizedNodes[normalizeFen(k)] = v;
        }
        currentOpening.nodes = normalizedNodes;
      }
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
    const firstMove = currentOpening?.first_opponent_move || "e4";
    const move = game.move(firstMove);
    if (move) {
      board.position(game.fen());
      updateMoveHistory();
      Engine.evaluate(game.fen());
    }
  }

  function exitEnemyPreviewMode(restoreOriginal = false) {
    if (!isEnemyPreviewMode) return;
    isEnemyPreviewMode = false;
    if (restoreOriginal && previewUndoneMove) {
      game.move(previewUndoneMove);
      board.position(game.fen());
      updateMoveHistory();
    }
    previewUndoneMove = null;
    clearArrows();
  }

  function handlePlayerMove(source, target, promoPiece = null) {
    // Check if this move is a pawn promotion and no piece was chosen yet
    if (!promoPiece) {
      const piece = game.get(source);
      const isPromoRank = (piece?.type === "p") &&
        ((piece.color === "w" && target[1] === "8") || (piece.color === "b" && target[1] === "1"));
      if (isPromoRank) {
        const testMove = game.move({ from: source, to: target, promotion: "q" });
        if (testMove === null) return "snapback";
        game.undo();
        pendingPromotion = { source, target };
        document.getElementById("promo-modal").classList.remove("hidden");
        return;
      }
    }

    const gameBefore = new Chess(game.fen());
    const move = game.move({ from: source, to: target, promotion: promoPiece || "q" });
    if (move === null) return "snapback";

    clearArrows();
    const oppMode = document.getElementById("select-opponent")?.value || "theory";
    const pColorChar = currentOpening?.player_color === "b" ? "b" : "w";

    // 1. Enemy Possibilities Preview Mode: user simulated 1 move for opponent
    if (isEnemyPreviewMode && move.color !== pColorChar) {
      isEnemyPreviewMode = false;
      previewUndoneMove = null;
      updateMoveHistory();

      Coach.renderCoach(
        `กำลังวิเคราะห์วิธีรับมือตา ${move.san} ด้วย Stockfish + AI...`,
        "",
        "Counter Analysis",
        "Stockfish + Gemini",
        "⚡"
      );

      Engine.evaluate(game.fen(), 10, (settledBestMove, pvMoves) => {
        const currentEval = Engine.getEval();
        lastTelemetry = buildVerifiedMoveFacts(gameBefore, move, game, prevEval, currentEval, pColorChar);

        const counterUci = settledBestMove || pvMoves?.[0];
        if (counterUci && counterUci.length >= 4) {
          drawArrow(counterUci.slice(0, 2), counterUci.slice(2, 4), false, true);
        }

        Coach.explainWithGemini(
          game.fen(),
          move.san,
          currentEval.toFixed(1),
          counterUci || "",
          lastTelemetry,
          "COUNTER_STRATEGY"
        );
        prevEval = currentEval;
      });
      return;
    }

    // 2. Manual mode: when user moves the opponent's piece, show counter-tip
    if (oppMode === "manual" && move.color !== currentOpening?.player_color) {
      updateMoveHistory();
      Engine.evaluate(game.fen());
      const prevNode = currentOpening?.nodes?.[normalizeFen(gameBefore.fen())];
      const matchPoss = prevNode?.possibilities?.find((p) => p.san === move.san);
      const tip = matchPoss?.counter_tip || prevNode?.next_plan || "เดินตามหลักการพัฒนาหมากและคุมศูนย์กลาง";
      Coach.renderCoach(`ศัตรูเดิน ${move.san} — วิธีแก้ทาง: ${tip}`, "", "Counter Tip", "Tournament DB • 0 Tokens", "⚡");
      prevEval = Engine.getEval();
      return;
    }

    totalPlayerMoves++;
    const normFen = normalizeFen(game.fen());
    updateMoveHistory();

    const node = currentOpening?.nodes?.[normFen];

    // Wait for Stockfish evaluation to settle before running telemetry & AI triggers
    Engine.evaluate(game.fen(), 10, (settledBestMove) => {
      const currentEval = Engine.getEval();
      lastTelemetry = buildVerifiedMoveFacts(gameBefore, move, game, prevEval, currentEval, pColorChar);
      const triggerTag = detectCoachTrigger(move, lastTelemetry);

      if (node && !triggerTag) {
        inBookMoves++;
        updateAccuracy();
        const badge = node.must_memorize ? `${node.tag} • ต้องจำ!` : node.tag;
        const mood = node.tag === "Trap Alert" ? "⚠" : "☺";
        Coach.renderCoach(node.coach_speech, node.next_plan, badge, "Local Theory • 0 Tokens", mood);
      } else if (triggerTag) {
        if (node) inBookMoves++;
        updateAccuracy();
        Coach.explainWithGemini(game.fen(), move.san, currentEval.toFixed(1), settledBestMove, lastTelemetry, triggerTag);
      } else {
        updateAccuracy();
        Coach.renderCoach(
          `เดิน ${move.san} (นอกตำราหลัก) — กด "✦ Explain (AI)" หากต้องการให้โค้ชวิเคราะห์ตานี้`,
          "",
          "Off-Book",
          "Local Check • 0 Tokens",
          "AI"
        );
      }

      if (node && node.opponent_replies && node.opponent_replies.length > 0 && oppMode !== "manual") {
        if (oppMode.startsWith("sf-")) {
          playStockfishReply(oppMode);
        } else {
          const trapMode = document.getElementById("toggle-trap-mode").checked;
          const reply = trapMode
            ? node.opponent_replies[Math.floor(Math.random() * node.opponent_replies.length)]
            : node.opponent_replies[0];

          setTimeout(() => {
            game.move(reply);
            board.position(game.fen());
            updateMoveHistory();
            Engine.evaluate(game.fen(), 10);
          }, 400);
        }
      } else if (!node && oppMode.startsWith("sf-")) {
        playStockfishReply(oppMode);
      } else if (node && (!node.opponent_replies || node.opponent_replies.length === 0) && currentOpening.takeaways?.length > 0 && !triggerTag) {
        const summary = "สรุป 3 ข้อสำคัญ: " + currentOpening.takeaways.join(" | ");
        Coach.renderCoach(node.coach_speech, summary, "จบสายทฤษฎี!", "Local Theory • 0 Tokens", "★");
      }

      prevEval = currentEval;
    });
  }

  function playStockfishReply(oppMode) {
    const depthMap = { "sf-blunder": 2, "sf-easy": 5, "sf-medium": 9, "sf-hard": 14 };
    const depth = depthMap[oppMode] || 9;
    const expectedTurn = game.turn();
    const startMs = performance.now();

    Engine.evaluate(game.fen(), depth, (bm, pvMoves) => {
      if (game.game_over() || game.turn() !== expectedTurn) return;

      let chosen = bm;
      const legal = game.moves({ verbose: true });
      if (oppMode === "sf-blunder") {
        chosen = pvMoves?.[4] || pvMoves?.[3] || (legal.length ? legal[Math.floor(Math.random() * legal.length)].from + legal[0].to : bm);
      } else if (oppMode === "sf-easy") {
        chosen = Math.random() < 0.33 ? (pvMoves?.[1] || bm) : (pvMoves?.[3] || pvMoves?.[2] || bm);
      } else if (oppMode === "sf-medium") {
        chosen = Math.random() < 0.66 ? (pvMoves?.[1] || bm) : (pvMoves?.[2] || bm);
      } else {
        chosen = pvMoves?.[1] || bm;
      }

      if (chosen && chosen.length >= 4) {
        const res = game.move({ from: chosen.slice(0, 2), to: chosen.slice(2, 4), promotion: "q" });
        if (!res && legal.length > 0) {
          game.move(legal[0].san);
        }
        const elapsed = Math.round(performance.now() - startMs);
        const lastSan = game.history().slice(-1)[0] || chosen;
        Engine.addLog("BOT", `เดิน ${lastSan} | D${depth} (${elapsed}ms)`);
        board.position(game.fen());
        updateMoveHistory();
        Engine.evaluate(game.fen(), 10);
      }
    });
  }

  function updateEvalBar(evalScore) {
    // Smooth sigmoid-like curve for natural chess.com-style eval bar
    const whitePct = 50 + 50 * (2 / (1 + Math.exp(-0.45 * evalScore)) - 1);
    const blackPct = 100 - whitePct;

    document.getElementById("eval-bar-black").style.height = `${blackPct.toFixed(1)}%`;
    document.getElementById("eval-score").textContent =
      Math.abs(evalScore) >= 90 ? "M" : (evalScore > 0 ? `+${evalScore.toFixed(1)}` : evalScore.toFixed(1));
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
    exitEnemyPreviewMode(false);
    game.reset();
    const orientation = currentOpening?.player_color === "b" ? "black" : "white";
    board.orientation(orientation);
    board.position("start");
    prevEval = 0.0;
    totalPlayerMoves = 0;
    inBookMoves = 0;
    queenMovesEarly = 0;
    lastTelemetry = null;
    clearArrows();
    updateAccuracy();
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

    document.getElementById("btn-voice").textContent = Coach.isVoiceEnabled() ? "🔊 Voice" : "🔇 Muted";
    document.getElementById("btn-voice").addEventListener("click", () => {
      const enabled = Coach.toggleVoice();
      document.getElementById("btn-voice").textContent = enabled ? "🔊 Voice" : "🔇 Muted";
    });

    document.querySelectorAll(".promo-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!pendingPromotion) return;
        const { source, target } = pendingPromotion;
        pendingPromotion = null;
        document.getElementById("promo-modal").classList.add("hidden");
        handlePlayerMove(source, target, btn.getAttribute("data-piece"));
        board.position(game.fen());
      });
    });

    document.getElementById("btn-lang").addEventListener("click", () => {
      const l = Coach.toggleLang();
      const isEn = l === "en";
      document.getElementById("btn-lang").textContent = isEn ? "EN ✓" : "TH ✓";
      document.getElementById("btn-reset").textContent = isEn ? "↺ Reset" : "↺ เริ่มใหม่";
      document.getElementById("btn-undo").textContent = isEn ? "← Undo" : "← ย้อนกลับ";
      document.getElementById("btn-flip").textContent = isEn ? "⇅ Flip" : "⇅ สลับฝั่ง";
      document.getElementById("btn-theory-arrow").textContent = isEn ? "↗ Theory" : "↗ ทฤษฎี";
      document.getElementById("btn-best-arrow").textContent = isEn ? "★ Best Move" : "★ ตาที่ดีสุด";
      document.getElementById("btn-possibilities").textContent = isEn ? "⚡ Possibilities" : "⚡ ความเป็นไปได้";
      document.getElementById("btn-explain-ai").textContent = isEn ? "✦ Explain (AI)" : "✦ อธิบาย (AI)";
      document.getElementById("btn-ask-coach").textContent = isEn ? "Ask" : "ถาม";
      document.getElementById("chat-input").placeholder = isEn ? "Ask coach (e.g. Why this move?)" : "พิมพ์ถามโค้ช (เช่น ทำไมเดินตานี้?)";
    });

    document.getElementById("btn-reset").addEventListener("click", () => {
      resetGame();
      if (currentOpening?.player_color === "b") {
        setTimeout(() => playOpeningFirstMoveForWhite(), 350);
      }
    });

    document.getElementById("btn-undo").addEventListener("click", () => {
      if (isEnemyPreviewMode) {
        exitEnemyPreviewMode(false);
        board.position(game.fen());
        updateMoveHistory();
        Engine.evaluate(game.fen());
        return;
      }
      clearArrows();
      game.undo();
      game.undo();
      board.position(game.fen());
      updateMoveHistory();
      Engine.evaluate(game.fen());
    });

    document.getElementById("btn-flip").addEventListener("click", () => {
      board.flip();
      clearArrows();
    });

    document.getElementById("btn-theory-arrow").addEventListener("click", () => {
      if (!currentOpening?.nodes) return;
      const legalMoves = game.moves({ verbose: true });
      for (const m of legalMoves) {
        const testGame = new Chess(game.fen());
        testGame.move(m.san);
        const node = currentOpening.nodes[normalizeFen(testGame.fen())];
        if (node) {
          drawArrow(m.from, m.to, false);
          Coach.renderCoach(
            `แนะนำตามทฤษฎี (${m.san}): ${node.coach_speech}`,
            node.next_plan,
            "Theory Hint",
            "Local Theory • 0 Tokens",
            "☺"
          );
          return;
        }
      }
      Coach.renderCoach("ตำแหน่งนี้หลุดจากสายทฤษฎีหลักแล้ว ลองกด ★ Best Move เพื่อดูตาเดินที่ดีที่สุด", "", "Off-Book", "Local Check • 0 Tokens", "AI");
    });

    document.getElementById("btn-best-arrow").addEventListener("click", () => {
      const bm = Engine.getBestMove();
      if (!bm || bm.length < 4) {
        Coach.renderCoach("Stockfish กำลังคำนวณ... ลองกดอีกครั้งใน 1 วินาที", "", "Engine", "Stockfish", "...");
        return;
      }
      drawArrow(bm.slice(0, 2), bm.slice(2, 4), true);
      Coach.renderCoach(
        `Stockfish แนะนำตาเดิน ${bm.slice(0, 2)} → ${bm.slice(2, 4)} (Eval: ${Engine.getEval().toFixed(1)})`,
        "กด ✦ Explain (AI) เพื่อให้อธิบายเหตุผลของตานี้แบบละเอียด",
        "Best Move",
        "Stockfish • 0 Tokens",
        "★"
      );
    });

    document.getElementById("btn-possibilities").addEventListener("click", () => {
      if (isEnemyPreviewMode) {
        exitEnemyPreviewMode(true);
        Coach.renderCoach("ยกเลิกโหมดจำลอง กลับสู่กระดานปัจจุบันแล้ว", "", "Preview Closed", "Local • 0 Tokens", "☺");
        return;
      }

      clearArrows();
      const oppMode = document.getElementById("select-opponent")?.value || "theory";
      const pColorChar = currentOpening?.player_color === "b" ? "b" : "w";

      if (game.turn() === pColorChar && oppMode !== "manual") {
        const undone = game.undo();
        if (!undone) {
          Coach.renderCoach("ยังไม่มีตาเดินของคู่แข่งให้จำลอง", "", "Start of Game", "Local • 0 Tokens", "!");
          return;
        }
        previewUndoneMove = undone;
        board.position(game.fen());
        updateMoveHistory();
      } else {
        previewUndoneMove = null;
      }

      isEnemyPreviewMode = true;
      const enemyFen = game.fen();
      const enemyNormFen = normalizeFen(enemyFen);
      const node = currentOpening?.nodes?.[enemyNormFen];
      const legalMoves = game.moves({ verbose: true });

      const possList = node?.possibilities || (node?.opponent_replies || []).map((san) => ({
        san,
        player: "Mainline",
        counter_tip: node.next_plan || ""
      }));

      const drawn = [];
      possList.slice(0, 4).forEach((p) => {
        const sanStr = typeof p === "string" ? p : p.san;
        const match = legalMoves.find((m) => m.san === sanStr);
        if (match) {
          drawArrow(match.from, match.to, true, false);
          drawn.push(sanStr);
        }
      });

      if (drawn.length > 0) {
        Coach.renderCoach(
          `โหมดจำลองคู่แข่ง (${drawn.join(", ")}) — ลองขยับหมากฝั่งตรงข้าม 1 ตา เพื่อให้ AI วิเคราะห์วิธีแก้ทาง`,
          "กด ⚡ Possibilities อีกครั้งเพื่อยกเลิกและคืนค่ากระดานเดิม",
          "Enemy Preview",
          "Sandbox Mode • 0 Tokens",
          "⚡"
        );
      } else {
        Engine.evaluate(enemyFen, 10, (bm, pvMoves) => {
          if (!isEnemyPreviewMode) return;
          clearArrows();
          const candidates = (pvMoves && pvMoves.length > 0 ? pvMoves : [bm]).filter(Boolean).slice(0, 4);
          candidates.forEach((uci) => {
            if (uci.length >= 4) {
              drawArrow(uci.slice(0, 2), uci.slice(2, 4), true, false);
            }
          });
          Coach.renderCoach(
            "โหมดจำลองคู่แข่ง (คำนวณจาก Stockfish) — ลองขยับหมากฝั่งตรงข้าม 1 ตา เพื่อให้ AI วิเคราะห์วิธีแก้ทาง",
            "กด ⚡ Possibilities อีกครั้งเพื่อยกเลิก",
            "Enemy Preview",
            "Stockfish Sandbox",
            "⚡"
          );
        });
      }
    });

    document.getElementById("btn-ask-coach").addEventListener("click", () => {
      const input = document.getElementById("chat-input");
      const q = input.value;
      if (!q.trim()) return;
      input.value = "";
      Coach.askCoach(game.fen(), Engine.getEval().toFixed(1), Engine.getBestMove(), q, lastTelemetry);
    });

    document.getElementById("chat-input").addEventListener("keypress", (e) => {
      if (e.key === "Enter") document.getElementById("btn-ask-coach").click();
    });

    document.getElementById("btn-explain-ai").addEventListener("click", () => {
      const history = game.history();
      const lastMove = history[history.length - 1] || "Start";
      Coach.explainWithGemini(game.fen(), lastMove, Engine.getEval().toFixed(1), Engine.getBestMove(), lastTelemetry, "MANUAL_EXPLAIN");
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
      alert("ล้าง Cache คำอธิบาย AI เรียบร้อยแล้ว");
    });
  }

  return { init };
})();

$(document).ready(() => App.init());
