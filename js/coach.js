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
    window.speechSynthesis.cancel();
    const cleanText = text.replace(/[*#`]/g, "").trim();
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

  function buildTelemetryBlock(t, bestMove) {
    if (!t) return bestMove ? `Best Move: ${bestMove}` : "";
    const ts = t.tacticalState || {};
    return `Player: ${t.playerColor} | Move #${t.moveNumber}: ${t.lastMoveSAN} | Eval: ${t.evalNow} (Swing: ${t.evalSwing >= 0 ? "+" : ""}${t.evalSwing}) | Best: ${bestMove || "N/A"} | Check: ${ts.inCheck} | Mate: ${ts.isCheckmate} | Hanging: ${(ts.hangingPieces || []).join(",") || "none"} | Pinned: ${(ts.pinnedPieces || []).join(",") || "none"} | Captures: ${(ts.availableCaptures || []).join(",") || "none"}`;
  }

  async function explainWithGemini(fen, lastMoveSan, evalScore, bestMove = "", telemetry = null, triggerTag = "MANUAL") {
    const apiKey = getApiKey();
    if (!apiKey) {
      renderCoach(
        lang === "en"
          ? "Missing Gemini API Key! Click ⚙ Settings at the top right to add your key."
          : "ยังไม่ได้ใส่ Gemini API Key! กดปุ่ม ⚙ มุมขวาบนเพื่อวาง API Key แล้วลองใหม่อีกครั้ง",
        "",
        "API Key Needed",
        "Gemini API • Not Configured",
        "!"
      );
      return;
    }

    const cacheKey = `${CACHE_PREFIX}${fen}_${triggerTag}_${lang}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      renderCoach(cached, "", triggerTag, "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    renderCoach(lang === "en" ? "Coach is analyzing..." : "โค้ชกำลังวิเคราะห์ตาเดิน...", "", triggerTag, "Gemini API", "...");

    const teleStr = buildTelemetryBlock(telemetry, bestMove);
    const outLang = lang === "en" ? "English" : "Thai (ภาษาไทย)";
    const prompt = `You are a fusion of Levy Rozman (GothamChess) and Gordon Ramsay!
- If Eval/Swing is bad or BLUNDER/BOTEZ_GAMBIT/SUICIDE_CASTLE: Roast the player ruthlessly like Gordon Ramsay in Hell's Kitchen ("raw chicken!", "wake up!") then explain the chess fix.
- If Eval is good or SACRIFICE_THE_ROOK/CHECKMATE/SMASH_THE_CENTER: Hype them up with GothamChess energy!
- Respond ONLY in ${outLang}, 2-3 punchy sentences. NO markdown, NO asterisks (*), NO hashtags (#).
Trigger: ${triggerTag}
Telemetry: ${teleStr}
FEN: ${fen}`;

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
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "ไม่สามารถดึงคำอธิบายได้";
      const text = rawText.replace(/[*#`]/g, "").trim();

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

  async function askCoach(fen, evalScore, bestMove, question, telemetry = null) {
    const q = question.trim();
    if (!q) return;

    const apiKey = getApiKey();
    if (!apiKey) {
      renderCoach(lang === "en" ? "Missing Gemini API Key! Add it in ⚙ Settings." : "ยังไม่ได้ใส่ Gemini API Key! กดปุ่ม ⚙ มุมขวาบนเพื่อวาง API Key ก่อนครับ", "", "API Key Needed", "Gemini API", "!");
      return;
    }

    const cacheKey = `${CACHE_PREFIX}q_${fen}_${q}_${lang}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      renderCoach(cached, "", "AI Cached", "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    renderCoach(lang === "en" ? "Coach is thinking..." : "โค้ชกำลังคิดคำตอบ...", "", "Thinking...", "Gemini API", "...");

    const teleStr = buildTelemetryBlock(telemetry, bestMove);
    const outLang = lang === "en" ? "English" : "Thai (ภาษาไทย)";
    const prompt = `You are Levy Rozman (GothamChess) x Gordon Ramsay. Answer the player's question in ${outLang} in 2-3 punchy sentences. NO markdown, NO asterisks (*).
Telemetry: ${teleStr}
FEN: ${fen} (Eval: ${evalScore})
Question: "${q}"`;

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
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "ไม่สามารถดึงคำตอบได้";
      const text = rawText.replace(/[*#`]/g, "").trim();
      localStorage.setItem(cacheKey, text);
      renderCoach(text, "", "Coach Q&A", `Gemini (${model})`, "☺");
    } catch (err) {
      renderCoach(`เกิดข้อผิดพลาด: ${err.message}`, "", "Error", "Gemini API", "!");
    }
  }

  return { getLang, toggleLang, isVoiceEnabled, toggleVoice, getApiKey, getModel, saveSettings, clearCache, renderCoach, explainWithGemini, askCoach };
})();
