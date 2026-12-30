// Hybrid Coach: Local JSON Book (0 Tokens) -> On-Demand Gemini API + Native AI Shout TTS
const Coach = (() => {
  const CACHE_PREFIX = "coach_v6_";
  const AUTO_DELAY_MS = 2500;
  const MANUAL_DELAY_MS = 400;
  const MIN_GAP_MS = 1800;

  const MODE_INSTRUCTIONS = {
    roast: "PERSONA: 100% Gordon Ramsay Hell's Kitchen! Roast the player brutally with f word and hilariously (you buffalo, weak chicken, buffalo, eat fish!) while obeying VERIFIED_FACTS.",
    hybrid: "TONE LOCK: If evalDeltaUser >= 0 or materialSwingUser > 0, praise/hype the user (GothamChess style). Only roast (Gordon Ramsay style) if evalDeltaUser <= -1.2 or evalAfterUser <= -1.5.",
    gotham: "PERSONA: 100% Levy Rozman (GothamChess) on YouTube! Maximum hype, chess memes (THE ROOOOOOK, Danger levels, Botez Gambit, Smash the center), energetic and fun.",
    polite: "PERSONA: Strictly polite, calm, respectful, encouraging chess coach. ZERO roasting, ZERO sarcasm, ZERO insults, ZERO memes. Answer directly and politely.",
    shout: "PERSONA: EXTREME SHOUTING GOTHAMCHESS MEME MODE! MAX 18 WORDS! Scream 1-2 ultra-short punchy sentences at the top of your lungs (THE ROOOOOOK!! / DANGER LEVELS!! / WHAT ARE YOU DOING?! in English, or เฮ้ยยย!! / เรือออออ!! / แดนเจอร์เลเวล!! / ตื่นสิวะ!! in Thai) while strictly obeying VERIFIED_FACTS."
  };

  let lang = localStorage.getItem("COACH_LANG") || "th";
  let voiceEnabled = localStorage.getItem("COACH_VOICE") !== "false";
  let lastApiCallTime = 0;
  let activeRequestId = 0;
  let currentAudio = null;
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

  function stopAllAudio() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
  }

  function isVoiceEnabled() {
    return voiceEnabled;
  }

  function toggleVoice() {
    voiceEnabled = !voiceEnabled;
    localStorage.setItem("COACH_VOICE", voiceEnabled);
    if (!voiceEnabled) stopAllAudio();
    return voiceEnabled;
  }

  function pcmToWavUrl(base64Pcm, sampleRate = 24000) {
    const raw = atob(base64Pcm);
    const totalLen = 44 + raw.length;
    const bytes = new Uint8Array(totalLen);
    const view = new DataView(bytes.buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) bytes[offset + i] = str.charCodeAt(i);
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
    for (let i = 0; i < raw.length; i++) bytes[44 + i] = raw.charCodeAt(i);

    // แปลงเป็น Data URL Base64 (มือถือ iOS Safari & Android Chrome เล่นได้ 100% ไม่ติดปัญหา Blob)
    let binary = "";
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return "data:audio/wav;base64," + btoa(binary);
  }

  let mobileAudioCtx = null;
  let activeAiSource = null;

  function unlockMobileAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!mobileAudioCtx) {
      mobileAudioCtx = new AudioCtx();
    }
    if (mobileAudioCtx.state === "suspended") {
      mobileAudioCtx.resume().catch(() => {});
    }
    try {
      const buf = mobileAudioCtx.createBuffer(1, 1, 22050);
      const src = mobileAudioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(mobileAudioCtx.destination);
      src.start(0);
    } catch (e) {}
  }

  async function playPcmDirect(base64Pcm, sampleRate = 24000) {
    stopAllAudio();
    if (activeAiSource) {
      try { activeAiSource.stop(); } catch (e) {}
      activeAiSource = null;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!mobileAudioCtx) mobileAudioCtx = new AudioCtx();
      if (mobileAudioCtx.state === "suspended") await mobileAudioCtx.resume();

      // แปลง Base64 PCM เป็น AudioBuffer โดยตรง (ไม่ผ่าน fetch / decodeAudioData มือถือเล่นได้ 100%)
      const raw = atob(base64Pcm);
      const numSamples = Math.floor(raw.length / 2);
      const audioBuffer = mobileAudioCtx.createBuffer(1, numSamples, sampleRate);
      const channelData = audioBuffer.getChannelData(0);
      for (let i = 0; i < numSamples; i++) {
        let sample = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
        if (sample >= 32768) sample -= 65536;
        channelData[i] = sample / 32768;
      }

      const source = mobileAudioCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = 1.12;
      source.connect(mobileAudioCtx.destination);
      activeAiSource = source;
      source.start(0);
      return true;
    } catch (err) {
      const sourceEl = document.getElementById("coach-source");
      if (sourceEl) sourceEl.textContent = `Audio Err: ${err.name}`;
      return false;
    }
  }

  const AUDIO_STORAGE_KEY = "coach_tts_cache_v1";

  function getSavedAudioCache() {
    try {
      return JSON.parse(localStorage.getItem(AUDIO_STORAGE_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }

  function saveAudioCache(key, pcm, rate) {
    try {
      const store = getSavedAudioCache();
      const keys = Object.keys(store);
      if (keys.length >= 12) delete store[keys[0]]; // เก็บล่าสุด 12 ประโยคกันพื้นที่เต็ม
      store[key] = { pcm, rate };
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(store));
    } catch (e) {}
  }

  async function speakWithGeminiShout(cleanText, retryCount = 0) {
    const apiKey = getApiKey().trim();
    if (!apiKey) return false;

    const customStyle = document.getElementById("input-shout-style")?.value.trim() || "";
    const audioCacheKey = `${customStyle}::${cleanText}`;

    // 1. เช็กจาก RAM และ localStorage (ถ้าเคยสร้างแล้ว เล่นทันที 0 วินาที ไม่ติด 429)
    if (audioMemoryCache.has(audioCacheKey)) {
      const cached = audioMemoryCache.get(audioCacheKey);
      return await playPcmDirect(cached.pcm, cached.rate);
    }
    const diskCache = getSavedAudioCache();
    if (diskCache[audioCacheKey]) {
      audioMemoryCache.set(audioCacheKey, diskCache[audioCacheKey]);
      return await playPcmDirect(diskCache[audioCacheKey].pcm, diskCache[audioCacheKey].rate);
    }

    const sourceEl = document.getElementById("coach-source");
    if (sourceEl) sourceEl.textContent = retryCount > 0 ? `รอคิวเสียง AI (รอบ ${retryCount})...` : "กำลังสร้างเสียงตะโกน AI...";

    const proto = "https" + "://";
    const host = ["generativelanguage", "googleapis", "com"].join(".");
    const ttsModel = "gemini-2.5-flash-preview-tts";
    const url = proto + [host, "v1beta", "models", `${ttsModel}:generateContent?key=${apiKey}`].join("/");

    const styleDirection = customStyle
      ? `CUSTOM DIRECTION: ${customStyle}. Energetic young male streamer screaming with intense emotion!`
      : "ENERGETIC YOUNG MALE STREAMER SCREAMING IN PURE SHOCK AND DISBELIEF like Levy Rozman (GothamChess), voice cracking at the end, fast-paced, frantic, laughing hysterically";

    const directorPrompt = `[AUDIO DIRECTION: ${styleDirection}. Maintain the EXACT same vocal timbre, pitch, and energetic streamer personality across both English and Thai. Do NOT switch to a formal Thai newsreader voice!]\n\n"${cleanText}"`;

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
                prebuiltVoiceConfig: { voiceName: "Puck" }
              }
            }
          }
        })
      });

      // 2. ถ้าติด 429 ให้รอ 3.5 วินาทีแล้วลองใหม่ให้อัตโนมัติ (ไม่ยอมตัดไปใช้เสียงหุ่นยนต์ง่ายๆ)
      if (res.status === 429 && retryCount < 2) {
        await sleep(3500);
        return await speakWithGeminiShout(cleanText, retryCount + 1);
      }

      if (!res.ok) {
        if (sourceEl) sourceEl.textContent = `TTS Error (${res.status}) • เสียงสำรอง`;
        return false;
      }

      const data = await res.json();
      const part = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!part?.data) return false;

      const rateMatch = part.mimeType?.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;

      let pcmBase64 = part.data;
      if (part.mimeType?.includes("wav")) {
        const rawWav = atob(part.data);
        pcmBase64 = btoa(rawWav.slice(44));
      }

      audioMemoryCache.set(audioCacheKey, { pcm: pcmBase64, rate: sampleRate });
      saveAudioCache(audioCacheKey, pcmBase64, sampleRate);

      if (sourceEl) sourceEl.textContent = "Gemini AI Shout • Real Voice";
      return await playPcmDirect(pcmBase64, sampleRate);
    } catch (e) {
      if (sourceEl) sourceEl.textContent = "TTS Error • เสียงสำรอง";
      return false;
    }
  }

      audioMemoryCache.set(audioCacheKey, { pcm: pcmBase64, rate: sampleRate });
      if (sourceEl) sourceEl.textContent = "Gemini AI Shout • Real Voice";
      return await playPcmDirect(pcmBase64, sampleRate);
      
    } catch (e) {
      console.warn("Gemini TTS Network Error:", e);
      if (sourceEl) sourceEl.textContent = "TTS Error • เสียงสำรอง";
      return false;
    }
  }

  async function speak(text) {
    if (!voiceEnabled || !text) return;
    const cleanText = text.replace(/[*#`]/g, "").trim();
    stopAllAudio();

    const isShout = getCoachMode() === "shout";
    if (isShout) {
      const played = await speakWithGeminiShout(cleanText);
      if (played) return;
    }

    // Fallback: เสียงเบราว์เซอร์ (เลือกเสียงคนจริงของ Edge / OS ก่อนเสียงหุ่นยนต์)
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.resume();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = lang === "en" ? "en-US" : "th-TH";
    utter.rate = isShout ? 1.25 : 1.02;
    utter.pitch = isShout ? 1.25 : 0.85;
    utter.volume = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice =
      voices.find((v) => v.lang.startsWith(lang === "en" ? "en" : "th") && /Niwat|Pattara|Guy|David|Mark|Daniel|Christopher|Eric/i.test(v.name)) ||
      voices.find((v) => v.lang.startsWith(lang === "en" ? "en" : "th") && /male|man/i.test(v.name));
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
    let modeRule = MODE_INSTRUCTIONS[coachMode] || MODE_INSTRUCTIONS.hybrid;
    if (coachMode === "shout") {
      const customStyle = document.getElementById("input-shout-style")?.value.trim();
      if (customStyle) {
        modeRule += `\nCUSTOM SHOUT DIRECTION FROM USER: ${customStyle}`;
      }
    }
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
    const url = proto + [host, "v1beta", "models", `${model}:generateContent?key=${apiKey}`].join("/");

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

    if (voiceEnabled && getCoachMode() === "shout") unlockMobileAudio();

    const coachMode = getCoachMode();
    const customShout = coachMode === "shout" ? (document.getElementById("input-shout-style")?.value.trim() || "") : "";
    const cacheKey = `${CACHE_PREFIX}${fen}_${lastMoveSan}_${triggerTag}_${coachMode}_${customShout}_${lang}`;
    const cached = localStorage.getItem(cacheKey);
    const requestId = ++activeRequestId;
    const isAuto = triggerTag !== "MANUAL" && triggerTag !== "COUNTER_STRATEGY" && triggerTag !== "MANUAL_EXPLAIN";

    renderCoach(lang === "en" ? "Coach is analyzing..." : "โค้ชกำลังวิเคราะห์ตาเดิน...", "", triggerTag, "Gemini API", "...");

    const delay = coachMode === "shout" ? 0 : (isAuto ? AUTO_DELAY_MS : MANUAL_DELAY_MS);
    const slotReady = await waitForApiSlot(delay, requestId, Boolean(cached));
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

    if (voiceEnabled && getCoachMode() === "shout") unlockMobileAudio();

    const coachMode = getCoachMode();
    const customShout = coachMode === "shout" ? (document.getElementById("input-shout-style")?.value.trim() || "") : "";
    const cacheKey = `${CACHE_PREFIX}q_${fen}_${q}_${coachMode}_${customShout}_${lang}`;
    const cached = localStorage.getItem(cacheKey);
    const requestId = ++activeRequestId;

    renderCoach(lang === "en" ? "Coach is thinking..." : "โค้ชกำลังคิดคำตอบ...", "", "Thinking...", "Gemini API", "...");

    const delay = coachMode === "shout" ? 0 : MANUAL_DELAY_MS;
    const slotReady = await waitForApiSlot(delay, requestId, Boolean(cached));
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

    document.addEventListener("touchstart", () => {
    if (voiceEnabled) unlockMobileAudio();
  }, { once: true, passive: true });

  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "select-coach-mode") {
      stopAllAudio();
    }
  });

  return { getLang, toggleLang, isVoiceEnabled, toggleVoice, getApiKey, getModel, saveSettings, clearCache, renderCoach, explainWithGemini, askCoach };
})();
