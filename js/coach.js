// Hybrid Coach: Local JSON Book (0 Tokens) -> On-Demand Gemini API + Native Audio TTS (Shout Mode)
const Coach = (() => {
  const CACHE_PREFIX = "coach_v6_";
  const audioMemoryCache = new Map();

  let lang = localStorage.getItem("COACH_LANG") || "th";
  let voiceEnabled = localStorage.getItem("COACH_VOICE") !== "false";
  let currentMode = localStorage.getItem("COACH_MODE") || "gotham";
  let currentAudio = null;
  let currentRequestId = 0;

  const MODE_INSTRUCTIONS = {
    roast: "คุณคือโค้ชหมากรุกสายปากร้าย กวนประสาท จิกกัดแบบตลกๆ (Roast) วิจารณ์ตาเดินแบบตรงไปตรงมา เจ็บจี๊ดแต่มีสาระ",
    hybrid: "คุณคือโค้ชหมากรุกที่ผสมผสานระหว่างความสนุกแบบ YouTuber และหลักการสอนแบบ Grandmaster อธิบายชัดเจน มีอารมณ์ร่วม",
    gotham: "คุณคือ Levy Rozman (GothamChess) บน YouTube พูดจาพลังงานสูง สนุก ดุดัน มีอารมณ์ขัน (เช่น 'Danger levels!', 'Develop with tempo!')",
    polite: "คุณคือโค้ชหมากรุกที่สุภาพ ใจเย็น ให้กำลังใจผู้เรียน อธิบายเป็นขั้นตอนเข้าใจง่าย",
    shout: "คุณคือ Levy Rozman (GothamChess) ในโหมดคลั่ง ตะโกนสุดเสียงแบบมีม! (เช่น 'THE ROOOOOOK!!', 'DANGER LEVELS!!', 'เฮ้ยยย!!', 'เรือออออ!!') ตอบสั้นกระชับไม่เกิน 18 คำ ใส่เครื่องหมายตกใจเยอะๆ เพื่อความสะใจ!"
  };

  function stopAllAudio() {
    currentRequestId++;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        currentAudio.src = "";
      } catch (e) {}
      currentAudio = null;
    }
  }

  function isVoiceEnabled() {
    return voiceEnabled;
  }

  function toggleVoice() {
    voiceEnabled = !voiceEnabled;
    localStorage.setItem("COACH_VOICE", voiceEnabled);
    if (!voiceEnabled) {
      stopAllAudio();
    }
    return voiceEnabled;
  }

  function setMode(mode) {
    if (MODE_INSTRUCTIONS[mode]) {
      currentMode = mode;
      localStorage.setItem("COACH_MODE", mode);
      stopAllAudio(); // ตัดเสียงเก่าทันทีเมื่อเปลี่ยนโหมด
    }
    return currentMode;
  }

  function getMode() {
    return currentMode;
  }

  function getShoutStyle() {
    const el = document.getElementById("input-shout-style");
    return el ? el.value.trim() : "";
  }

  // แปลง Base64 PCM 16-bit จาก Gemini TTS เป็น WAV Blob URL
  function pcmToWavUrl(base64Pcm, sampleRate = 24000) {
    const binaryStr = atob(base64Pcm);
    const len = binaryStr.length;
    const pcmBytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      pcmBytes[i] = binaryStr.charCodeAt(i);
    }

    const wavHeader = new ArrayBuffer(44);
    const view = new DataView(wavHeader);
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
    const blockAlign = (numChannels * bitsPerSample) / 8;

    const writeString = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, "RIFF");
    view.setUint32(4, 36 + len, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, "data");
    view.setUint32(40, len, true);

    const blob = new Blob([wavHeader, pcmBytes], { type: "audio/wav" });
    return URL.createObjectURL(blob);
  }

  // ระบบเสียงตะโกนธรรมชาติจาก Gemini Native Audio TTS (ไม่มีเสียงหุ่นยนต์แทรกเด็ดขาด)
  async function speakWithGeminiShout(text, reqId) {
    const apiKey = getApiKey();
    const sourceEl = document.getElementById("coach-source");
    const cleanText = text.replace(/[*#`]/g, "").trim();

    if (!apiKey || !cleanText) return;

    const customStyle = getShoutStyle();
    const cacheKey = `${customStyle}::${cleanText}`;

    // 1. เล่นจาก Memory Cache ทันทีถ้าเคยสร้างเสียงนี้แล้ว
    if (audioMemoryCache.has(cacheKey)) {
      if (reqId !== currentRequestId || !voiceEnabled || currentMode !== "shout") return;
      const cachedUrl = audioMemoryCache.get(cacheKey);
      currentAudio = new Audio(cachedUrl);
      currentAudio.play().catch(() => {});
      return;
    }

    if (sourceEl) sourceEl.textContent = "กำลังสร้างเสียงตะโกน AI...";

    const stylePrompt = customStyle
      ? `Speak in an intense, dramatic, shouting GothamChess meme voice with this style: ${customStyle}. Text: ${cleanText}`
      : `Speak in an intense, explosive, shouting GothamChess meme commentator voice! Text: ${cleanText}`;

    try {
      const url = `https://googleapis.com{apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: stylePrompt }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Fenrir" }
              }
            }
          }
        })
      });

      if (reqId !== currentRequestId || !voiceEnabled || currentMode !== "shout") return;

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `TTS HTTP ${res.status}`);
      }

      const data = await res.json();
      const inlineData = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!inlineData?.data) {
        throw new Error("ไม่ได้รับข้อมูลเสียงจาก Gemini TTS");
      }

      // ดึง sampleRate จาก mimeType (ค่าเริ่มต้น 24000)
      let sampleRate = 24000;
      const rateMatch = (inlineData.mimeType || "").match(/rate=(\d+)/i);
      if (rateMatch) sampleRate = parseInt(rateMatch[1], 10);

      const audioUrl = pcmToWavUrl(inlineData.data, sampleRate);
      audioMemoryCache.set(cacheKey, audioUrl);

      if (reqId !== currentRequestId || !voiceEnabled || currentMode !== "shout") return;

      if (sourceEl) sourceEl.textContent = "Gemini Shout Voice (Fenrir)";
      currentAudio = new Audio(audioUrl);
      await currentAudio.play();
    } catch (err) {
      // ห้าม fallback ไปใช้ speechSynthesis (เสียงหุ่นยนต์) ในโหมดตะโกน
      if (reqId === currentRequestId && sourceEl) {
        sourceEl.textContent = `เสียงตะโกนขัดข้อง (${err.message}) - ปิดเสียงหุ่นยนต์แล้ว`;
      }
    }
  }

  function speak(text) {
    if (!voiceEnabled || !text) return;
    stopAllAudio();
    const reqId = currentRequestId;

    // โหมดตะโกน: ใช้ Gemini Native Audio TTS เท่านั้น ไม่ใช้ speechSynthesis
    if (currentMode === "shout") {
      speakWithGeminiShout(text, reqId);
      return;
    }

    // โหมดปกติอื่นๆ: ใช้ Web Speech API
    if (!("speechSynthesis" in window)) return;
    const cleanText = text.replace(/[*#`]/g, "").trim();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = lang === "en" ? "en-US" : "th-TH";
    utter.rate = 1.02;
    utter.pitch = 0.85;
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(
      (v) => v.lang.startsWith(lang === "en" ? "en" : "th") && /neural|natural|male|guy|pattara/i.test(v.name)
    );
    if (preferredVoice) utter.voice = preferredVoice;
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
    return localStorage.getItem("GEMINI_MODEL") || "gemini-2.5-flash";
  }

  function saveSettings(apiKey, model) {
    localStorage.setItem("GEMINI_API_KEY", apiKey.trim());
    localStorage.setItem("GEMINI_MODEL", model);
  }

  function clearCache() {
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith(CACHE_PREFIX)) localStorage.removeItem(k);
    });
    audioMemoryCache.forEach((url) => URL.revokeObjectURL(url));
    audioMemoryCache.clear();
  }

  function renderCoach(speech, plan = "", tag = "", source = "Local Theory • 0 Tokens", mood = "AI") {
    const speechEl = document.getElementById("coach-speech");
    const planEl = document.getElementById("coach-plan");
    const tagEl = document.getElementById("move-tag-badge");
    const sourceEl = document.getElementById("coach-source");
    const avatarEl = document.querySelector(".coach-avatar");

    if (avatarEl) avatarEl.textContent = mood;
    if (speechEl) speechEl.textContent = speech;
    if (sourceEl) sourceEl.textContent = source;

    // เรียกพูดเฉพาะข้อความจริงที่ไม่ใช่สถานะกำลังโหลดหรือ Error
    const isStatusMsg = tag === "Thinking..." || tag === "Error" || tag === "API Key Needed";
    if (!isStatusMsg && (source.includes("Gemini") || currentMode === "shout")) {
      speak(speech);
    }

    if (planEl) {
      if (plan) {
        planEl.textContent = `แผนต่อไป: ${plan}`;
        planEl.classList.remove("hidden");
      } else {
        planEl.classList.add("hidden");
      }
    }

    if (tagEl) {
      if (tag) {
        tagEl.textContent = tag;
        tagEl.classList.remove("hidden");
      } else {
        tagEl.classList.add("hidden");
      }
    }
  }

  async function callGemini(prompt) {
    const apiKey = getApiKey();
    const model = getModel();
    const url = `https://googleapis.com{model}:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `HTTP ${res.status}`);
    }
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || "ไม่สามารถดึงคำอธิบายได้";
  }

  async function explainWithGemini(fen, lastMoveSan, evalScore, bestMove = "", triggerType = "MOVE_ANALYSIS") {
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

    const modeSelect = document.getElementById("select-coach-mode");
    if (modeSelect && modeSelect.value) {
      currentMode = modeSelect.value;
    }

    const customStyle = currentMode === "shout" ? getShoutStyle() : "";
    const cacheKey = `${CACHE_PREFIX}${currentMode}_${triggerType}_${customStyle}_${fen}_${lastMoveSan}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      renderCoach(cached, "", "AI Cached", "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    stopAllAudio();
    renderCoach("กำลังวิเคราะห์ตาเดินด้วย Gemini AI...", "", "Thinking...", "Gemini API", "...");

    const persona = MODE_INSTRUCTIONS[currentMode] || MODE_INSTRUCTIONS.gotham;
    const styleNote = customStyle ? `\nสไตล์เพิ่มเติมที่ผู้ใช้ต้องการ: ${customStyle}` : "";
    const bestMoveInfo = bestMove ? ` | Stockfish Best Move: ${bestMove}` : "";
    const lengthRule = currentMode === "shout"
      ? "ตอบสั้นๆ กระชับที่สุด ไม่เกิน 18 คำ!"
      : "ตอบสั้นๆ กระชับ 2-3 ประโยค ใช้ศัพท์หมากรุกภาษาอังกฤษมาตรฐาน";

    const contextTask = triggerType === "COUNTER_STRATEGY"
      ? `คู่แข่งเพิ่งทดลองเดิน "${lastMoveSan}" ในตำแหน่ง FEN: ${fen} (Eval: ${evalScore}${bestMoveInfo}) จงบอกวิธีรับมือและโต้กลับที่ดีที่สุด!`
      : `อธิบายตาเดินล่าสุด "${lastMoveSan}" ในตำแหน่ง FEN: ${fen} (Stockfish Eval: ${evalScore}${bestMoveInfo})`;

    const prompt = `${persona}${styleNote}\n${contextTask}\n${lengthRule} ตอบเป็น${lang === "en" ? "ภาษาอังกฤษ" : "ภาษาไทย"}`;

    try {
      const text = await callGemini(prompt);
      localStorage.setItem(cacheKey, text);
      renderCoach(text, "", currentMode === "shout" ? "SHOUT MODE!" : "AI Coach", `Gemini (${getModel()})`);
    } catch (err) {
      renderCoach(`เกิดข้อผิดพลาดในการเรียก Gemini API: ${err.message}`, "", "Error", "Gemini API", "!");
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

    const modeSelect = document.getElementById("select-coach-mode");
    if (modeSelect && modeSelect.value) {
      currentMode = modeSelect.value;
    }

    const cacheKey = `${CACHE_PREFIX}q_${currentMode}_${fen}_${q}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      renderCoach(cached, "", "AI Cached", "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    stopAllAudio();
    renderCoach("โค้ชกำลังคิดคำตอบ...", "", "Thinking...", "Gemini API", "...");

    const persona = MODE_INSTRUCTIONS[currentMode] || MODE_INSTRUCTIONS.gotham;
    const bmInfo = bestMove ? ` | Best: ${bestMove}` : "";
    const lengthRule = currentMode === "shout" ? "ตอบสั้นๆ ไม่เกิน 18 คำ!" : "ตอบสั้นๆ 2-3 ประโยค";
    const prompt = `${persona}\nตำแหน่ง FEN: ${fen} (Eval: ${evalScore}${bmInfo})\nคำถามผู้เล่น: "${q}"\n${lengthRule} ตอบเป็น${lang === "en" ? "ภาษาอังกฤษ" : "ภาษาไทย"}`;

    try {
      const text = await callGemini(prompt);
      localStorage.setItem(cacheKey, text);
      renderCoach(text, "", "Coach Q&A", `Gemini (${getModel()})`, "☺");
    } catch (err) {
      renderCoach(`เกิดข้อผิดพลาด: ${err.message}`, "", "Error", "Gemini API", "!");
    }
  }

  return {
    getLang,
    toggleLang,
    isVoiceEnabled,
    toggleVoice,
    setMode,
    getMode,
    stopAllAudio,
    getApiKey,
    getModel,
    saveSettings,
    clearCache,
    renderCoach,
    explainWithGemini,
    askCoach
  };
})();
