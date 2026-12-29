// Hybrid Coach: Local JSON Book (0 Tokens) -> On-Demand Gemini API + localStorage Cache
const Coach = (() => {
  const CACHE_PREFIX = "chess_coach_cache_";

  let lang = localStorage.getItem("COACH_LANG") || "th";
  let voiceEnabled = localStorage.getItem("COACH_VOICE") !== "false";

  function isVoiceEnabled() {
    return voiceEnabled;
  }

  function toggleVoice() {
    voiceEnabled = !voiceEnabled;
    localStorage.setItem("COACH_VOICE", voiceEnabled);
    if (!voiceEnabled && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    return voiceEnabled;
  }

    function speak(text) {
    if (!voiceEnabled || !("speechSynthesis" in window) || !text) return;
    window.speechSynthesis.cancel(); // ตัดทุกอย่างที่ไม่ใช่ตัวอักษรไทย อังกฤษ ตัวเลข และเว้นวรรคออก
    const cleanText = text.replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, "");
    const utter = new SpeechSynthesisUtterance(cleanText);
    const blockedChars = /[*#~`x]/gi; // i = ไม่สนตัวพิมพ์เล็ก/ใหญ่, g = ลบทุกตัวที่เจอ
    const cleanText = text.replace(blockedChars, "");
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = lang === "en" ? "en-US" : "th-TH";
    utter.rate = 1.02;
    utter.pitch = 0.75; // Deeper male-like voice
    const voices = window.speechSynthesis.getVoices();
    const maleVoice = voices.find((v) => v.lang.startsWith(lang === "en" ? "en" : "th") && /male|man|david|mark|guy|pattara/i.test(v.name));
    if (maleVoice) utter.voice = maleVoice;
    window.speechSynthesis.speak(utter);
  }


  function getLang() {
    return lang;
  }

  function toggleLang() {
    lang = lang === "th" ? "en" : "th";
    localStorage.setItem("COACH_LANG", lang);
    return lang;
  }

  function getApiKey() {
    return localStorage.getItem("GEMINI_API_KEY") || "";
  }

  function getModel() {
    return localStorage.getItem("GEMINI_MODEL") || "gemini-3.1-flash-lite";
  }

  function saveSettings(apiKey, model) {
    localStorage.setItem("GEMINI_API_KEY", apiKey.trim());
    localStorage.setItem("GEMINI_MODEL", model);
  }

  function clearCache() {
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith(CACHE_PREFIX)) localStorage.removeItem(k);
    });
  }

  function renderCoach(speech, plan = "", tag = "", source = "Local Theory • 0 Tokens", mood = "AI") {
    const speechEl = document.getElementById("coach-speech");
    const planEl = document.getElementById("coach-plan");
    const tagEl = document.getElementById("move-tag-badge");
    const sourceEl = document.getElementById("coach-source");
    const avatarEl = document.querySelector(".coach-avatar");

    if (avatarEl) avatarEl.textContent = mood;
    speechEl.textContent = speech;
    sourceEl.textContent = source;
    if (source.includes("Gemini")) {
      speak(speech);
    }

    if (plan) {
      planEl.textContent = `แผนต่อไป: ${plan}`;
      planEl.classList.remove("hidden");
    } else {
      planEl.classList.add("hidden");
    }

    if (tag) {
      tagEl.textContent = tag;
      tagEl.classList.remove("hidden");
    } else {
      tagEl.classList.add("hidden");
    }
  }

  async function explainWithGemini(fen, lastMoveSan, evalScore, bestMove = "") {
    const apiKey = getApiKey();
    if (!apiKey) {
      renderCoach(
        "ยังไม่ได้ใส่ Gemini API Key! กดปุ่ม ⚙ Settings มุมขวาบนเพื่อวาง API Key แล้วลองใหม่อีกครั้ง",
        "",
        "API Key Needed",
        "Gemini API • Not Configured",
        "!"
      );
      return;
    }

    const cacheKey = `${CACHE_PREFIX}${fen}_${lastMoveSan}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      renderCoach(cached, "", "AI Cached", "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    renderCoach("กำลังวิเคราะห์ตาเดินด้วย Gemini AI...", "", "Thinking...", "Gemini API", "...");

    const bestMoveInfo = bestMove ? ` | Stockfish Best Move: ${bestMove}` : "";
    const prompt = `คุณคือ Levy Rozman (GothamChess) บน YouTube! พูดจาพลังงานสูง สนุก ดุดัน มีอารมณ์ขัน (เช่น "Danger levels!", "Develop with tempo!", "นี่มันกับดักชัดๆ!")
อธิบายตาเดินล่าสุด "${lastMoveSan}" ในตำแหน่ง FEN: ${fen} (Stockfish Eval: ${evalScore}${bestMoveInfo})
ตอบเป็นภาษาไทยสั้นๆ กระชับ 2-3 ประโยค ใช้ศัพท์หมากรุกภาษาอังกฤษมาตรฐาน (เช่น Pin, Tempo, Outpost, Center) บอกเหตุผลว่าตาเดินนี้ดีหรือพลาดตรงไหน และควรวางแผนอย่างไรต่อ ห้ามใช้เครื่องหมาย"*" `;

    try {
      const model = getModel();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const errMsg = errData?.error?.message || `HTTP ${res.status}`;
        throw new Error(errMsg);
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "ไม่สามารถดึงคำอธิบายได้";

      localStorage.setItem(cacheKey, text);
      renderCoach(text, "", "AI Coach", `Gemini (${model})`);
    } catch (err) {
      renderCoach(
        `เกิดข้อผิดพลาดในการเรียก Gemini API: ${err.message}`,
        "",
        "Error",
        "Gemini API"
      );
    }
  }

  async function askCoach(fen, evalScore, bestMove, question) {
    const q = question.trim();
    if (!q) return;

    const apiKey = getApiKey();
    if (!apiKey) {
      renderCoach("ยังไม่ได้ใส่ Gemini API Key! กดปุ่ม ⚙ Settings มุมขวาบนเพื่อวาง API Key ก่อนครับ", "", "API Key Needed", "Gemini API", "!");
      return;
    }

    const cacheKey = `${CACHE_PREFIX}q_${fen}_${q}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      renderCoach(cached, "", "AI Cached", "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    renderCoach("โค้ชกำลังคิดคำตอบ...", "", "Thinking...", "Gemini API", "...");

    const bmInfo = bestMove ? ` | Best: ${bestMove}` : "";
    const prompt = `คุณคือ Levy Rozman (GothamChess) บน YouTube ตอบคำถามสั้นๆ 2-3 ประโยคเป็นภาษาไทยสไตล์สนุกและเข้าใจง่าย
ตำแหน่ง FEN: ${fen} (Eval: ${evalScore}${bmInfo})
คำถามผู้เล่น: "${q}"`;

    try {
      const model = getModel();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "ไม่สามารถดึงคำตอบได้";
      localStorage.setItem(cacheKey, text);
      renderCoach(text, "", "Coach Q&A", `Gemini (${model})`, "☺");
    } catch (err) {
      renderCoach(`เกิดข้อผิดพลาด: ${err.message}`, "", "Error", "Gemini API", "!");
    }
  }

  return { getLang, toggleLang, isVoiceEnabled, toggleVoice, getApiKey, getModel, saveSettings, clearCache, renderCoach, explainWithGemini, askCoach };
})();
