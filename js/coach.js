// Hybrid Coach: Local JSON Book (0 Tokens) -> On-Demand Gemini API + localStorage Cache
const Coach = (() => {
  const CACHE_PREFIX = "coach_v3_";
  const AUTO_DELAY_MS = 2500;     // ดีเลย์ 2.5 วินาทีสำหรับ Auto-Coach (รอให้กระดาน/eval นิ่งและเห็นจังหวะชัด)
  const MANUAL_DELAY_MS = 500;    // ดีเลย์ 0.5 วินาทีตอนกดเอง กันกดซ้ำรัว ๆ
  const MIN_GAP_MS = 2000;        // ระยะห่างขั้นต่ำ 2 วินาทีระหว่างการยิง API จริง

  const MODE_INSTRUCTIONS = {
    roast: "PERSONA: 100% Gordon Ramsay Hell's Kitchen! Roast the player brutally and hilariously (raw chicken, donkey, wake up!) while still obeying VERIFIED_FACTS.",
    hybrid: "TONE LOCK: If evalDeltaUser >= 0 or materialSwingUser > 0, praise/hype the user (GothamChess style). Only roast (Gordon Ramsay style) if evalDeltaUser <= -1.2 or evalAfterUser <= -1.5.",
    gotham: "PERSONA: 100% Levy Rozman (GothamChess) on YouTube! Maximum hype, chess memes (THE ROOOOOOK, Danger levels, Botez Gambit, Smash the center), energetic and fun.",
    polite: "PERSONA: Polite, calm, encouraging classic chess coach. Zero roasting. Clearly explain pros, cons, and the next plan."
  };

  let lang = localStorage.getItem("COACH_LANG") || "th";
  let voiceEnabled = localStorage.getItem("COACH_VOICE") !== "false";
  let lastApiCallTime = 0;
  let activeRequestId = 0;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitForApiSlot(delayMs, requestId, skipRateGap = false) {
    if (delayMs > 0) await sleep(delayMs);
    if (requestId !== activeRequestId) return false; // มีคำขอใหม่เข้ามาแทนแล้ว

    if (!skipRateGap) {
      const now = Date.now();
      const elapsed = now - lastApiCallTime;
      if (elapsed < MIN_GAP_MS) {
        await sleep(MIN_GAP_MS - elapsed);
        if (requestId !== activeRequestId) return false;
      }
      lastApiCallTime = Date.now();
    }
    return true;
  }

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

  function getCoachMode() {
    return document.getElementById("select-coach-mode")?.value || "hybrid";
  }

  function buildVerifiedBlock(f, bestMove, evalScore) {
    if (!f) {
      const evalLine = typeof evalScore === "number" ? `evalScore: ${evalScore}` : "";
      return [bestMove ? `Best Move: ${bestMove}` : "", evalLine].filter(Boolean).join("\n");
    }
    return `factSentence: ${f.factSentence}
netTradeOutcome: ${f.destinationSquareStatus?.netTradeOutcome}
materialBeforeUser -> materialAfterUser: ${f.materialBeforeUser} -> ${f.materialAfterUser} (swing: ${f.materialSwingUser})
evalBeforeUser -> evalAfterUser: ${f.evalBeforeUser} -> ${f.evalAfterUser} (delta: ${f.evalDeltaUser})
Best Move: ${bestMove || "N/A"}
userHangingPieces: ${(f.userHangingPieces || []).join(", ") || "none"}
opponentHangingPieces: ${(f.opponentHangingPieces || []).join(", ") || "none"}
pinnedPieces: ${(f.pinnedPieces || []).join(", ") || "none"}
statusFlags: ${JSON.stringify(f.statusFlags)}
pgn: ${f.pgn}`;
  }

  async function explainWithGemini(fen, lastMoveSan, evalScore, bestMove = "", facts = null, triggerTag = "MANUAL") {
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

    const coachMode = getCoachMode();
    const cacheKey = `${CACHE_PREFIX}${fen}_${lastMoveSan}_${triggerTag}_${coachMode}_${lang}`;
    const cached = localStorage.getItem(cacheKey);
    const requestId = ++activeRequestId;
    const isAuto = triggerTag !== "MANUAL";

    renderCoach(lang === "en" ? "Coach is analyzing..." : "โค้ชกำลังวิเคราะห์ตาเดิน...", "", triggerTag, "Gemini API", "...");

    const slotReady = await waitForApiSlot(isAuto ? AUTO_DELAY_MS : MANUAL_DELAY_MS, requestId, Boolean(cached));
    if (!slotReady) return;

    if (cached) {
      renderCoach(cached, "", triggerTag, "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    const verifiedBlock = buildVerifiedBlock(facts, bestMove, evalScore);
    const outLang = lang === "en" ? "English" : "Thai (ภาษาไทย)";
    const prompt = `VERIFIED_FACTS:
${verifiedBlock}

CRITICAL GROUNDING RULE: VERIFIED_FACTS is 100% computed by Stockfish & chess.js. You MUST obey factSentence and netTradeOutcome strictly. NEVER invent captures, lost pieces, or blunders that contradict VERIFIED_FACTS. Do NOT re-calculate captures from the FEN string.
${MODE_INSTRUCTIONS[coachMode] || MODE_INSTRUCTIONS.hybrid}
SILENT FACT CHECK: Before writing your reply, verify that every piece name, square, and capture you mention matches VERIFIED_FACTS.
Respond ONLY in ${outLang}, 2-3 punchy sentences. NO markdown, NO asterisks (*), NO hashtags (#).
Trigger: ${triggerTag}
FEN (reference only): ${fen}`;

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
      if (requestId !== activeRequestId) return;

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
      if (requestId !== activeRequestId) return;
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

    const coachMode = getCoachMode();
    const cacheKey = `${CACHE_PREFIX}q_${fen}_${q}_${coachMode}_${lang}`;
    const cached = localStorage.getItem(cacheKey);
    const requestId = ++activeRequestId;

    renderCoach(lang === "en" ? "Coach is thinking..." : "โค้ชกำลังคิดคำตอบ...", "", "Thinking...", "Gemini API", "...");

    const slotReady = await waitForApiSlot(MANUAL_DELAY_MS, requestId, Boolean(cached));
    if (!slotReady) return;

    if (cached) {
      renderCoach(cached, "", "AI Cached", "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    const verifiedBlock = buildVerifiedBlock(telemetry, bestMove, evalScore);
    const outLang = lang === "en" ? "English" : "Thai (ภาษาไทย)";
    const prompt = `VERIFIED_FACTS:
${verifiedBlock}

CRITICAL GROUNDING RULE: Obey VERIFIED_FACTS strictly.
${MODE_INSTRUCTIONS[coachMode] || MODE_INSTRUCTIONS.hybrid}
Respond ONLY in ${outLang} in 2-3 punchy sentences. NO markdown, NO asterisks (*), NO hashtags (#).
Question: "${q}"
FEN (reference only): ${fen}`;

    try {
      const model = getModel();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      if (requestId !== activeRequestId) return;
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
      if (requestId !== activeRequestId) return;
      renderCoach(`เกิดข้อผิดพลาด: ${err.message}`, "", "Error", "Gemini API", "!");
    }
  }

  return { getLang, toggleLang, isVoiceEnabled, toggleVoice, getApiKey, getModel, saveSettings, clearCache, renderCoach, explainWithGemini, askCoach };
})();
