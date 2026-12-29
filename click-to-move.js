// ระบบ Click-to-Move เสริม (แยกไฟล์ ไม่กระทบโค้ดเดิม)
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

  // ดักจับการคลิกทุกช่องที่มี attribute data-square บนกระดาน #board
  $(document).on("click", "#board [data-square]", function (e) {
    const sq = $(this).attr("data-square");
    if (!sq) return;

    // 1. ถ้ายังไม่ได้เลือกช่องต้นทาง -> ให้จำช่องนี้ไว้
    if (!selectedSq) {
      // เช็กว่าช่องที่กดมีตัวหมากอยู่หรือไม่ (ดูจากแท็ก <img> ด้านในช่อง)
      if ($(this).find("img").length > 0) {
        selectedSq = sq;
        $(this).addClass("c2m-selected");
      }
      return;
    }

    // 2. ถ้ากดซ้ำช่องเดิม -> ยกเลิกการเลือก
    if (selectedSq === sq) {
      $("#board [data-square]").removeClass("c2m-selected");
      selectedSq = null;
      return;
    }

    // 3. ถ้ากดช่องที่มีตัวหมากสีเดียวกัน -> เปลี่ยนไปเลือกตัวใหม่แทน
    const prevPiece = $(`#board [data-square="${selectedSq}"] img`).attr("data-piece");
    const currPiece = $(this).find("img").attr("data-piece");
    if (prevPiece && currPiece && prevPiece[0] === currPiece[0]) {
      $("#board [data-square]").removeClass("c2m-selected");
      selectedSq = sq;
      $(this).addClass("c2m-selected");
      return;
    }

    // 4. สั่งจำลองการลากวาง (Drag & Drop) จากช่องแรกไปช่องที่สองเพื่อให้โค้ดเดิมทำงานอัตโนมัติ
    simulateDragDrop(selectedSq, sq);

    // ล้างไฮไลต์
    $("#board [data-square]").removeClass("c2m-selected");
    selectedSq = null;
  });

  // ฟังก์ชันจำลองการลากเมาส์ให้ chessboard.js ทำงานเหมือนลากเอง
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
