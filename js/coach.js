// Hybrid Coach: Local JSON Book (0 Tokens) -> On-Demand Gemini API + localStorage Cache
const Coach = (() => {
  const CACHE_PREFIX = "coach_v4_";
  const AUTO_DELAY_MS = 2500;
  const MANUAL_DELAY_MS = 500;
  const MIN_GAP_MS = 2000;

  const MODE_INSTRUCTIONS = {
    roast: "PERSONA: 100% Gordon Ramsay Hell's Kitchen! Roast the player brutally with f word and hilariously (you buffalo, weak chicken, buffalo, eat fish!) while obeying VERIFIED_FACTS.",
    hybrid: "TONE LOCK: If evalDeltaUser >= 0 or materialSwingUser > 0, praise/hype the user (GothamChess style). Only roast (Gordon Ramsay style) if evalDeltaUser <= -1.2 or evalAfterUser <= -1.5.",
    gotham: "PERSONA: 100% Levy Rozman (GothamChess) on YouTube! Maximum hype, chess memes (THE ROOOOOOK, Danger levels, Botez Gambit, Smash the center), energetic and fun.",
    polite: "PERSONA: Strictly polite, calm, respectful, encouraging chess coach. ZERO roasting, ZERO sarcasm, ZERO insults, ZERO memes. Answer directly and politely.",
    shout: "PERSONA: EXTREME SHOUTING GOTHAMCHESS MEME MODE! Scream every single sentence at the top of your lungs! Use dramatic exclamations (THE ROOOOOOK!! / DANGER LEVELS!! / WHAT ARE YOU DOING?! in English, or เฮ้ยยย!! / เรือออออ!! / แดนเจอร์เลเวล!! / ตื่นสิวะ!! in Thai) with short punchy sentences while strictly obeying VERIFIED_FACTS."
  };

  let lang = localStorage.getItem("COACH_LANG") || "th";
  let voiceEnabled = localStorage.getItem("COACH_VOICE") !== "false";
  let lastApiCallTime = 0;
  let activeRequestId = 0;
  let currentAudio = null;
  let sharedAudioCtx = null;
  const audioMemoryCache = new Map();

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitForApiSlot(delayMs, requestId, skipRateGap = false) {
    if (delayMs > 0) await sleep(delayMs);
    if (requestId !== activeRequestId) return false;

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
    if (!voiceEnabled) {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
      }
    }
    return voiceEnabled;
  }

  function pcmToWavUrl(base64Pcm, sampleRate = 24000) {
    const raw = atob(base64Pcm);
    const buffer = new ArrayBuffer(44 + raw.length);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + raw.length, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, raw.length, true);
    for (let i = 0; i < raw.length; i++) view.setUint8(44 + i, raw.charCodeAt(i));
    return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
  }

  function playBoostedAudio(audioUrl) {
    return new Promise((resolve) => {
      if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
      }

      const audio = new Audio(audioUrl);
      audio.volume = 1.0;
      currentAudio = audio;

      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!sharedAudioCtx) {
          sharedAudioCtx = new AudioCtx();
        }
        if (sharedAudioCtx.state === "suspended") {
          sharedAudioCtx.resume();
        }
        const source = sharedAudioCtx.createMediaElementSource(audio);
        const gainNode = sharedAudioCtx.createGain();
        gainNode.gain.value = 1.8;
        source.connect(gainNode);
        gainNode.connect(sharedAudioCtx.destination);
      } catch (e) {}

      audio.play()
        .then(() => resolve(true))
        .catch(() => resolve(false));
    });
  }

  async function speakWithGeminiShout(cleanText) {
    const apiKey = getApiKey().trim();
    if (!apiKey) return false;

    const customStyle = document.getElementById("input-shout-style")?.value.trim() || "";
    const audioCacheKey = `${customStyle}::${cleanText}`;

    if (audioMemoryCache.has(audioCacheKey)) {
      return await playBoostedAudio(audioMemoryCache.get(audioCacheKey));
    }

    const proto = "https" + "://";
    const host = ["generativelanguage", "googleapis", "com"].join(".");
    const ttsModel = "gemini-2.5-flash-preview-tts";
    const url = proto + host + `/v1beta/models/${ttsModel}:generateContent?key=${apiKey}`;

    const styleDirection = customStyle
      ? `CUSTOM DIRECTION: ${customStyle}. Also scream at maximum vocal intensity!`
      : "SCREAMING AT THE ABSOLUTE TOP OF YOUR LUNGS, voice cracking from yelling so hard, frantic, breathless, pure panic and rage like Levy Rozman (GothamChess) losing his mind";

    const directorPrompt = `[AUDIO DIRECTION: ${styleDirection}. Do NOT speak calmly. Yell every word with explosive volume and raw emotion!]\n\nScript to scream:\n"${cleanText}"`;

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: directorPrompt }] }],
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

      if (!res.ok) return false;
      const data = await res.json();
      const part = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!part?.data) return false;

      const audioUrl = part.mimeType?.includes("wav")
        ? `data:${part.mimeType};base64,${part.data}`
        : pcmToWavUrl(part.data, 24000);

      audioMemoryCache.set(audioCacheKey, audioUrl);
      return await playBoostedAudio(audioUrl);
    } catch (e) {
      console.warn("Gemini TTS fallback to browser voice:", e);
      return false;
    }
  }

  async function speak(text) {
        if (getCoachMode() === "shout") {
      const played = await speakWithGeminiShout(cleanText);
      if (!played) {
        console.warn("ไม่สามารถเล่นเสียง AI ตะโกนได้ (กรุณาเช็ก Console หรือโควตา API)");
      }
      return; // จบการทำงานทันที ไม่ให้ไหลไปใช้เสียงหุ่นยนต์เบราว์เซอร์
    }

    if (!voiceEnabled || !text) return;
    const cleanText = text.replace(/[*#`]/g, "").trim();

    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }

    if (getCoachMode() === "shout") {
      const played = await speakWithGeminiShout(cleanText);
      if (played) return;
    }

    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.resume();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = lang === "en" ? "en-US" : "th-TH";
    const isShout = getCoachMode() === "shout";
    utter.rate = isShout ? 1.25 : 1.02;
    utter.pitch = isShout ? 1.25 : 0.75;
    utter.volume = 1.0;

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
    return localStorage.getItem("GEMINI_MODEL") || "gemini-2.5-flash";
  }

  function saveSettings(apiKey, model) {
    localStorage.setItem("GEMINI_API_KEY", apiKey.trim());
    localStorage.setItem("GEMINI_MODEL", model);
  }

  function clearCache() {
    audioMemoryCache.clear();
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith("coach_v")) localStorage.removeItem(k);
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

  function buildSystemInstruction(coachMode, outLang) {
    const modeRule = MODE_INSTRUCTIONS[coachMode] || MODE_INSTRUCTIONS.hybrid;
    return [
      "You are a chess coach. Obey VERIFIED_FACTS strictly (100% computed by Stockfish & chess.js). NEVER invent captures, lost pieces, or blunders that contradict VERIFIED_FACTS.",
      modeRule,
      "STRICT MODE LOCK: Follow ONLY the persona above. Never insult, mock, or roast the user unless the persona explicitly requires it.",
      `Respond ONLY in ${outLang}, 2-3 concise sentences. NO markdown, NO asterisks (*), NO hashtags (#).`
    ].join("\n");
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

  async function callGemini(systemText, userText) {
    const apiKey = getApiKey().trim();
    const model = getModel().trim();
    const proto = "https" + "://";
    const host = ["generativelanguage", "googleapis", "com"].join(".");
    const url = proto + host + `/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents: [{ parts: [{ text: userText }] }]
      })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `HTTP ${res.status}`);
    }
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "ไม่สามารถดึงคำตอบได้";
    return {
      text: rawText.replace(/[*#`]/g, "").trim(),
      model
    };
  }

  async function explainWithGemini(fen, lastMoveSan, evalScore, bestMove = "", facts = null, triggerTag = "MANUAL") {
    if (!getApiKey()) {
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
    const isAuto = triggerTag !== "MANUAL" && triggerTag !== "COUNTER_STRATEGY" && triggerTag !== "MANUAL_EXPLAIN";

    renderCoach(lang === "en" ? "Coach is analyzing..." : "โค้ชกำลังวิเคราะห์ตาเดิน...", "", triggerTag, "Gemini API", "...");

    const slotReady = await waitForApiSlot(isAuto ? AUTO_DELAY_MS : MANUAL_DELAY_MS, requestId, Boolean(cached));
    if (!slotReady) return;

    if (cached) {
      renderCoach(cached, "", triggerTag, "Gemini Cache • 0 Tokens", "☺");
      return;
    }

    const outLang = lang === "en" ? "English" : "Thai (ภาษาไทย)";
    const systemText = buildSystemInstruction(coachMode, outLang);
    const extraTask = triggerTag === "COUNTER_STRATEGY"
      ? "\nTASK: The opponent just simulated this move in a preview sandbox. Strictly obey VERIFIED_FACTS, explain why the opponent's move is dangerous or weak, and state the exact Best Move counter-reply and follow-up plan for the User."
      : "";
    const userText = `VERIFIED_FACTS:\n${buildVerifiedBlock(facts, bestMove, evalScore)}\nTrigger: ${triggerTag}${extraTask}\nFEN (reference only): ${fen}`;

    try {
      const { text, model } = await callGemini(systemText, userText);
      if (requestId !== activeRequestId) return;
      localStorage.setItem(cacheKey, text);
      renderCoach(text, "", "AI Coach", `Gemini (${model})`);
    } catch (err) {
      if (requestId !== activeRequestId) return;
      renderCoach(`เกิดข้อผิดพลาดในการเรียก Gemini API: ${err.message}`, "", "Error", "Gemini API");
    }
  }

  async function askCoach(fen, evalScore, bestMove, question, telemetry = null) {
    const q = question.trim();
    if (!q) return;

    if (!getApiKey()) {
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

    const outLang = lang === "en" ? "English" : "Thai (ภาษาไทย)";
    const systemText = buildSystemInstruction(coachMode, outLang);
    const userText = `VERIFIED_FACTS:\n${buildVerifiedBlock(telemetry, bestMove, evalScore)}\nQuestion: "${q}"\nFEN (reference only): ${fen}`;

    try {
      const { text, model } = await callGemini(systemText, userText);
      if (requestId !== activeRequestId) return;
      localStorage.setItem(cacheKey, text);
      renderCoach(text, "", "Coach Q&A", `Gemini (${model})`, "☺");
    } catch (err) {
      if (requestId !== activeRequestId) return;
      renderCoach(`เกิดข้อผิดพลาด: ${err.message}`, "", "Error", "Gemini API", "!");
    }
  }

    document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "select-coach-mode") {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
      }
    }
  });

  return { getLang, toggleLang, isVoiceEnabled, toggleVoice, getApiKey, getModel, saveSettings, clearCache, renderCoach, explainWithGemini, askCoach };
})();
