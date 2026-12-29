// ระบบ Click-to-Move เสริม (เช็กตาเดินอัตโนมัติ ไม่กระทบโค้ดเดิม)
$(document).ready(function () {
  let selectedSq = null;

  // เพิ่มสไตล์ไฮไลต์ช่องที่เลือก
  const style = document.createElement("style");
  style.innerHTML = `
    .c2m-selected {
      box-shadow: inset 0 0 4px 4px rgba(255, 215, 0, 0.9) !important;
      background-color: rgba(255, 255, 0, 0.35) !important;
    }
  `;
  document.head.appendChild(style);

  // ฟังก์ชันเช็กว่าตอนนี้เป็นตาของสีอะไร ('w' = ขาว, 'b' = ดำ)
  function getCurrentTurn() {
    const moveCount = $("#move-history .move-pill").length;
    return moveCount % 2 === 0 ? "w" : "b";
  }

  // ดักจับการคลิกทุกช่องบนกระดาน #board
  $(document).on("click", "#board [data-square]", function () {
    const sq = $(this).attr("data-square");
    if (!sq) return;

    const currentTurn = getCurrentTurn();
    const clickedPiece = $(this).find("img").attr("data-piece"); // เช่น "wP", "bN"

    // 1. ถ้ายังไม่ได้เลือกช่องต้นทาง -> เลือกได้เฉพาะตัวหมากที่เป็นตาเดินปัจจุบันเท่านั้น
    if (!selectedSq) {
      if (clickedPiece && clickedPiece[0] === currentTurn) {
        selectedSq = sq;
        $(this).addClass("c2m-selected");
      }
      return;
    }

    // 2. ถ้ากดซ้ำช่องเดิม -> ยกเลิกการเลือก
    if (selectedSq === sq) {
      clearSelection();
      return;
    }

    // 3. ถ้ากดตัวหมากฝั่งตัวเองตัวอื่น (ที่ตรงกับตาเดินปัจจุบัน) -> เปลี่ยนไปเลือกตัวนั้นแทน
    if (clickedPiece && clickedPiece[0] === currentTurn) {
      clearSelection();
      selectedSq = sq;
      $(this).addClass("c2m-selected");
      return;
    }

    // 4. สั่งเดินไปยังช่องเป้าหมาย
    simulateDragDrop(selectedSq, sq);
    clearSelection();
  });

  function clearSelection() {
    $("#board [data-square]").removeClass("c2m-selected");
    selectedSq = null;
  }

  // ฟังก์ชันจำลองการลากวางให้ chessboard.js ทำงานเหมือนลากเอง
  function simulateDragDrop(fromSq, toSq) {
    const $fromImg = $(`#board [data-square="${fromSq}"] img`);
    const $toSq = $(`#board [data-square="${toSq}"]`);
    if ($fromImg.length === 0 || $toSq.length === 0) return;

    const fromOffset = $fromImg.offset();
    const toOffset = $toSq.offset();

    const mousedown = $.Event("mousedown", {
      which: 1,
      pageX: fromOffset.left + 10,
      pageY: fromOffset.top + 10
    });
    const mousemove = $.Event("mousemove", {
      which: 1,
      pageX: toOffset.left + 10,
      pageY: toOffset.top + 10
    });
    const mouseup = $.Event("mouseup", {
      which: 1,
      pageX: toOffset.left + 10,
      pageY: toOffset.top + 10
    });

    $fromImg.trigger(mousedown);
    $(window).trigger(mousemove);
    $(window).trigger(mouseup);
  }
});
