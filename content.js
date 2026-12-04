(() => {
  // ===================== Einstellungen =====================
  let currentMode = "reader";   // reader | translator | translator_audio | off
  let speechRate = 1.35;
  let ttsInTranslator = true;
  let selectBox = true;         // true = Text per linker + rechter Taste (roter Rahmen), false = normal mit links markieren

  let enableWheel = true;
  let wheelStep = 5;            // Sekunden pro Rad-Raste / Pfeiltaste
  let ffRate = 2.5;             // Vorspul-Tempo: nur scrollen (Vollbild)
  let ffRateFast = 5;           // Vorspul-Tempo: rechte Taste halten + scrollen (Vollbild)
  let ffRateTurbo = 10;         // Vorspul-Tempo: vordere Seitentaste halten + Rad hoch
  let ffRateMax = 15;           // Vorspul-Tempo: Seitentaste + rechte Taste halten + Rad hoch
  let toastSeconds = 0.8;

  // Sprache (Menue, Hinweise, Uebersetzungsziel): "de" oder "en", Standard = Sprache von Chrome
  let lang = (navigator.language || "en").toLowerCase().startsWith("de") ? "de" : "en";
  // Tasten (im Menue unter "D" aenderbar)
  let keyBoost = "v";
  let keyBack = "ArrowLeft";
  let keyFwd = "ArrowRight";

  let enableAudio = true;
  let audioStages = [3, 6, 9];  // dB je Stufe
  let audioStage = 0;           // 0 = aus, 1-3 = Stufe (pro Tab)

  // ===================== Zustand =====================
  let activeOverlay = null;
  let speechQueue = [];
  let isSpeaking = false;
  let lastSelText = "";
  let lastSelTime = 0;
  let suppressContextMenuUntil = 0;
  let activeBadge = null;
  let badgeTimer = null;
  let forcedVideo = null;       // Video unter der Maus (Mausrad ohne Vollbild)
  let rightHeld = false;        // rechte Taste auf dem Video gedrueckt
  let rightStoppedFf = false; // Rechtsklick hat das Vorspulen beendet -> kein Menue
  let rightWheeled = false;     // waehrenddessen gescrollt -> kein Rechtsklick-Menue

  // Rechtsklick auf Markierung (nur im Modus "normal markieren"): kurz = abwaehlen, halten = Menue
  const RIGHT_HOLD_MS = 300;
  let rightDownTime = 0;
  let rightHoldTimer = null;

  let audioCtx = null;
  const hookedMedia = new Map();

  let sideWheeled = false;
  let sideHeld = false;
  let sideBitReliable = false;
  const sideButton = (e) => (e.buttons & 16) === 16 || sideHeld;
  const stepFor = (forward) => (forward ? wheelStep : -wheelStep);

  const TXT = {
    de: {
      protected: "Lautstärke: hier geschützt – nicht möglich",
      volOff: "🔈 Lautstärke: Original",
      level: "Stufe",
      transFail: "Übersetzung fehlgeschlagen",
      noText: "Kein Text gefunden",
      releaseMenu: "Loslassen = Menü",
      copyTitle: "Klicken zum Kopieren der Übersetzung",
      ocrBusy: "🔎 Lese Text aus dem Bild…",
      ocrFail: "Bild-Texterkennung fehlgeschlagen",
      pause: "⏸ Pause – nochmal auf den roten Text klicken = weiter",
      resume: "▶ Weiter",
      ffStop: "▶ Normal weiter",
      azKey: "Microsoft-Schlüssel stimmt nicht – normale Stimme liest",
      azFail: "Microsoft-Stimme gerade nicht da – normale Stimme liest weiter"
    },
    en: {
      protected: "Volume: protected here – not possible",
      volOff: "🔈 Volume: original",
      level: "Level",
      transFail: "Translation failed",
      noText: "No text found",
      releaseMenu: "Release = menu",
      copyTitle: "Click to copy the translation",
      ocrBusy: "🔎 Reading text from the image…",
      ocrFail: "Image text recognition failed",
      pause: "⏸ Paused – click the red text again to continue",
      resume: "▶ Continue",
      ffStop: "▶ Normal speed",
      azKey: "Microsoft key doesn't work – using the normal voice",
      azFail: "Microsoft voice unavailable – normal voice continues"
    }
  };
  const t = (k) => (TXT[lang] || TXT.en)[k];
  const targetVoice = () => (lang === "de" ? "de-DE" : "en-US");
  // Taste vergleichen: Buchstaben ohne Gross/Klein, sonst genauer Name (z. B. ArrowLeft)
  const keyIs = (e, bound) => {
    if (!bound) return false;
    const k = e.key || "";
    return bound.length === 1 ? k.toLowerCase() === bound.toLowerCase() : k === bound;
  };

  // ===================== Speicher laden + live mitgehen =====================
  chrome.storage.local.get(null, (res) => {
    if (res.mode) currentMode = res.mode;
    if (res.lang === "de" || res.lang === "en") lang = res.lang;
    if (res.key_boost) keyBoost = res.key_boost;
    if (res.key_back) keyBack = res.key_back;
    if (res.key_fwd) keyFwd = res.key_fwd;
    if (res.rate !== undefined) speechRate = Number(res.rate);
    azureKeySet = !!res.azure_key;
    azureSwitch = res.azure_on === true;
    if (res.ttsInTranslator !== undefined) ttsInTranslator = res.ttsInTranslator;
    if (res.select_box !== undefined) selectBox = res.select_box;
    if (res.enable_wheel !== undefined) enableWheel = res.enable_wheel;
    if (res.wheel_step !== undefined) wheelStep = Number(res.wheel_step) || 5;
    if (res.ff_rate !== undefined) ffRate = Number(res.ff_rate);
    if (res.ff_rate_fast !== undefined) ffRateFast = Number(res.ff_rate_fast);
    if (res.ff_rate_turbo !== undefined) ffRateTurbo = Number(res.ff_rate_turbo);
    if (res.ff_rate_max !== undefined) ffRateMax = Number(res.ff_rate_max);
    if (res.toast_seconds !== undefined) toastSeconds = Number(res.toast_seconds);
    if (res.enable_audio !== undefined) enableAudio = res.enable_audio;
    if (Array.isArray(res.audio_stages)) audioStages = res.audio_stages.map(Number);
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.mode) {
      currentMode = changes.mode.newValue;
      if (currentMode === "off") stopAllSpeechAndOverlay();
    }
    if (changes.lang && changes.lang.newValue) lang = changes.lang.newValue;
    if (changes.key_boost) keyBoost = changes.key_boost.newValue || "v";
    if (changes.key_back) keyBack = changes.key_back.newValue || "ArrowLeft";
    if (changes.key_fwd) keyFwd = changes.key_fwd.newValue || "ArrowRight";
    if (changes.rate) {
      speechRate = Number(changes.rate.newValue);
      if (azureJob) chrome.runtime.sendMessage({ action: "azureRate", id: azureJob.id, rate: speechRate }, () => void chrome.runtime.lastError);
    }
    if (changes.azure_key) { azureKeySet = !!changes.azure_key.newValue; azureBlockedUntil = 0; }
    if (changes.azure_on) { azureSwitch = changes.azure_on.newValue === true; azureBlockedUntil = 0; }
    if (changes.ttsInTranslator) ttsInTranslator = changes.ttsInTranslator.newValue;
    if (changes.select_box) selectBox = changes.select_box.newValue;
    if (changes.enable_wheel) enableWheel = changes.enable_wheel.newValue;
    if (changes.wheel_step) wheelStep = Number(changes.wheel_step.newValue) || 5;
    if (changes.ff_rate) ffRate = Number(changes.ff_rate.newValue) || 2.5;
    if (changes.ff_rate_fast) ffRateFast = Number(changes.ff_rate_fast.newValue) || 5;
    if (changes.ff_rate_turbo) ffRateTurbo = Number(changes.ff_rate_turbo.newValue) || 10;
    if (changes.ff_rate_max) ffRateMax = Number(changes.ff_rate_max.newValue) || 15;
    if (changes.toast_seconds) toastSeconds = Number(changes.toast_seconds.newValue);
    if (changes.enable_audio) {
      enableAudio = changes.enable_audio.newValue;
      if (!enableAudio && audioStage !== 0) {
        audioStage = 0;
        applyAudioToAll();
      }
    }
    if (changes.audio_stages && Array.isArray(changes.audio_stages.newValue)) {
      audioStages = changes.audio_stages.newValue.map(Number);
      applyAudioToAll();
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "triggerSelection") handleSelection(true);
    if (msg.action === "ttsEvent") onAzureEvent(msg);
  });

  // ===================== Hilfsfunktionen =====================
  function isInputActive(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      el.isContentEditable ||
      Boolean(el.closest && el.closest("input, textarea, [contenteditable='true']"))
    );
  }

  function isFullscreenActive() {
    if (document.fullscreenElement || document.webkitFullscreenElement || window.fullScreen) return true;
    try {
      if (window.top && window.top.document && (window.top.document.fullscreenElement || window.top.document.webkitFullscreenElement)) {
        return true;
      }
    } catch (_) {}
    if (!window.screen.width || !window.innerWidth) return false; // Fenster unsichtbar/zusammengeklappt
    if (Math.abs(window.innerWidth - window.screen.width) <= 5 && Math.abs(window.innerHeight - window.screen.height) <= 5) {
      return true;
    }
    const docW = document.documentElement ? document.documentElement.clientWidth : 0;
    const docH = document.documentElement ? document.documentElement.clientHeight : 0;
    return docW > 0 && docH > 0 && Math.abs(docW - window.screen.width) <= 5 && Math.abs(docH - window.screen.height) <= 5;
  }

  function getActiveVideo() {
    if (forcedVideo && forcedVideo.isConnected) return forcedVideo;
    let videos = Array.from(document.querySelectorAll("video"));
    if (videos.length === 0) return null;
    // Im Vollbild zuerst das Video im Vollbild-Bereich nehmen (nicht Vorschau-Videos daneben)
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) {
      const inFs = videos.filter((v) => fs === v || fs.contains(v));
      if (inFs.length > 0) videos = inFs;
    }
    return (
      videos.find((v) => !v.paused && v.readyState >= 2 && v.duration > 0) ||
      videos.find((v) => v.readyState >= 1) ||
      videos[0]
    );
  }

  // Sichtbares Video genau unter der Maus (auch wenn eine Player-Leiste darueber liegt)
  function videoUnderPointer(x, y) {
    for (const v of document.querySelectorAll("video")) {
      const r = v.getBoundingClientRect();
      if (r.width < 80 || r.height < 60) continue;
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const cs = getComputedStyle(v);
      if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
      return v;
    }
    return null;
  }

  // Kleiner Hinweis oben rechts
  function showToast(text, borderColor, minMs = 0) {
    try {
      const video = getActiveVideo();
      const container = document.fullscreenElement || document.webkitFullscreenElement || (video && video.parentElement) || document.body;
      if (!container) return;
      if (!activeBadge || !container.contains(activeBadge)) {
        if (activeBadge) activeBadge.remove();
        activeBadge = document.createElement("div");
        Object.assign(activeBadge.style, {
          position: "fixed",
          top: "24px",
          right: "24px",
          padding: "8px 16px",
          backgroundColor: "rgba(5, 5, 5, 0.88)",
          color: "#ffffff",
          border: "1.5px solid " + (borderColor || "#f4a7b9"),
          fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
          fontSize: "15px",
          fontWeight: "700",
          borderRadius: "999px",
          zIndex: "2147483647",
          pointerEvents: "none",
          transition: "opacity 0.2s ease",
          boxShadow: "0 4px 16px rgba(0,0,0,0.6)"
        });
        container.appendChild(activeBadge);
      }
      activeBadge.textContent = text;
      activeBadge.style.borderColor = borderColor || "#f4a7b9";
      activeBadge.style.opacity = "1";
      if (badgeTimer) clearTimeout(badgeTimer);
      const durationMs = Math.max(200, minMs, (toastSeconds || 0.8) * 1000);
      badgeTimer = setTimeout(() => {
        if (activeBadge) activeBadge.style.opacity = "0";
      }, durationMs);
    } catch (_) {}
  }

  function broadcastCommand(payload) {
    document.querySelectorAll("iframe").forEach((f) => {
      try {
        if (f.contentWindow) f.contentWindow.postMessage(payload, "*");
      } catch (_) {}
    });
    try {
      if (window.top && window.top !== window) window.top.postMessage(payload, "*");
    } catch (_) {}
  }

  // ===================== Lautstaerke-Boost (Taste V) =====================
  // Signalweg je Video/Audio:
  //   Quelle -> Original ----------------------------------------------> Lautsprecher (Stufe 0)
  //   Quelle -> Laute Stellen zaehmen -> Boost -> Schutz-Limiter -------> Lautsprecher (Stufe 1-3)

  // Kopiergeschuetzte (Netflix, Prime, Disney+) oder fremd gehostete Medien ohne Freigabe
  // wuerden durch die Umleitung stumm. Solche fassen wir nicht an.
  function isAudioProtected(media) {
    try {
      if (media.mediaKeys) return true;
      const src = media.currentSrc || media.src || "";
      if (/^https?:/i.test(src) && new URL(src).origin !== location.origin && !media.crossOrigin) return true;
    } catch (_) {}
    return false;
  }

  function getActiveMedia() {
    return getActiveVideo() || Array.from(document.querySelectorAll("audio")).find((a) => !a.paused) || document.querySelector("audio");
  }

  function stageDb(stage) {
    const v = Number(audioStages[stage - 1]);
    return Number.isFinite(v) ? Math.max(1, Math.min(24, v)) : [3, 6, 9][stage - 1];
  }

  function ensureAudioGraph(media) {
    if (hookedMedia.has(media)) return hookedMedia.get(media);
    if (isAudioProtected(media)) return null;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!audioCtx) audioCtx = new AudioContextClass({ latencyHint: "playback" });
      // Ist die Tonausgabe (noch) nicht freigegeben, NICHT umleiten - sonst waere das Video stumm.
      if (audioCtx.state !== "running") {
        audioCtx.resume().then(() => {
          if (audioCtx.state === "running" && audioStage > 0) applyAudioToAll();
        }).catch(() => {});
        return null;
      }

      const source = audioCtx.createMediaElementSource(media);
      const dry = audioCtx.createGain();
      dry.gain.value = 1;

      // Laute Stellen zaehmen: alles ueber -24 dB wird 4:1 gebremst, leise Stimmen bekommen den vollen Boost
      const tamer = audioCtx.createDynamicsCompressor();
      tamer.threshold.value = -24;
      tamer.knee.value = 10;
      tamer.ratio.value = 4;
      tamer.attack.value = 0.01;
      tamer.release.value = 0.3;

      const boost = audioCtx.createGain();

      const limiter = audioCtx.createDynamicsCompressor(); // Schutz gegen Kratzen/Verzerren
      limiter.threshold.value = -2;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.12;

      const wet = audioCtx.createGain();
      wet.gain.value = 0;

      source.connect(dry);
      dry.connect(audioCtx.destination);
      source.connect(tamer);
      tamer.connect(boost);
      boost.connect(limiter);
      limiter.connect(wet);
      wet.connect(audioCtx.destination);

      const node = { dry, wet, boost };
      hookedMedia.set(media, node);
      return node;
    } catch (_) {
      return null;
    }
  }

  // Der Browser-Kompressor hebt automatisch an ("Make-up-Gain", ca. 0,6 x Absenkung bei 0 dB).
  // Das rechnen wir heraus, damit "+6 dB" auch ungefaehr +6 dB fuer leise Stellen bedeutet.
  const MAKEUP_DB = 0.6 * -(-24 - -24 / 4);

  function applyAudioTo(media) {
    const node = audioStage > 0 ? ensureAudioGraph(media) : hookedMedia.get(media);
    if (!node || !audioCtx) return false;
    const t = audioCtx.currentTime;
    if (audioStage === 0) {
      node.dry.gain.setTargetAtTime(1, t, 0.03);
      node.wet.gain.setTargetAtTime(0, t, 0.03);
      return true;
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    node.boost.gain.setTargetAtTime(Math.pow(10, (stageDb(audioStage) - MAKEUP_DB) / 20), t, 0.05);
    node.dry.gain.setTargetAtTime(0, t, 0.03);
    node.wet.gain.setTargetAtTime(1, t, 0.03);
    return true;
  }

  // dB-Wert der aktuellen Stufe am Add-on-Symbol anzeigen (0 = Anzeige weg)
  function reportBoostBadge() {
    try {
      chrome.runtime.sendMessage({ action: "audioBadge", db: audioStage > 0 ? stageDb(audioStage) : 0 }, () => void chrome.runtime.lastError);
    } catch (_) {}
  }

  function applyAudioToAll() {
    // Nur Frames melden, in denen der Boost laeuft/lief (sonst loescht ein leerer Frame die Anzeige)
    if (audioStage > 0 || hookedMedia.size > 0) reportBoostBadge();
    let ok = false;
    document.querySelectorAll("video, audio").forEach((m) => {
      if (applyAudioTo(m)) ok = true;
    });
    return ok;
  }

  // Neu geladene Seite startet ohne Boost: alte Anzeige am Symbol entfernen
  if (window === window.top) reportBoostBadge();

  // Neues Video / naechste Folge im selben Tab: aktuelle Stufe mitnehmen
  document.addEventListener("play", (e) => {
    const m = e.target;
    if (!(m instanceof HTMLMediaElement)) return;
    if (enableAudio && audioStage > 0) applyAudioTo(m);
  }, true);

  function cycleAudioStage(forceOff) {
    const m = getActiveMedia();
    const next = forceOff ? 0 : (audioStage + 1) % 4;
    if (next > 0 && m && !hookedMedia.has(m) && isAudioProtected(m)) {
      showToast(t("protected"), "#e11d48");
      return;
    }
    audioStage = next;
    applyAudioToAll();
    if (audioStage === 0) showToast(t("volOff"), "#a78bfa");
    else showToast("🔊 " + t("level") + " " + audioStage + "/3 · +" + stageDb(audioStage) + " dB", "#f4a7b9");
  }

  // ===================== Mausrad & Pfeiltasten =====================
  // Mehrmals kurz hintereinander: die Anzeige zaehlt zusammen (+5s, +10s ...; vor und zurueck wird verrechnet)
  const SEEK_STACK_MS = 1200;
  let seekStackSum = 0;
  let seekStackAt = 0;
  // Beim und bis 2 s nach dem Vorspulen: gleiche Richtung zaehlt weiter, Gegenrichtung faengt neu an
  const FF_AFTER_MS = 2000;
  let ffEndAt = 0;
  function stackAdd(deltaSeconds, now, keep) {
    const windowMs = (ffActive || now - ffEndAt < FF_AFTER_MS) ? FF_AFTER_MS : SEEK_STACK_MS;
    const expired = !keep && now - seekStackAt > windowMs;
    const turned = seekStackSum !== 0 && Math.sign(deltaSeconds) !== Math.sign(seekStackSum);
    if (expired || turned) seekStackSum = 0;
    seekStackSum = Math.round((seekStackSum + deltaSeconds) * 10) / 10;
    seekStackAt = now;
  }

  // Springen (Pfeiltasten und Rad runter)
  function seekVideoByDelta(deltaSeconds) {
    const now = Date.now();
    const video = getActiveVideo();
    if (!video) return false;
    stopFastForward();

    window.postMessage({ source: "JESTER_CONTENT", cmd: "SEEK_DELTA", ms: deltaSeconds * 1000 }, "*");
    let targetSec = Math.max(0, video.currentTime + deltaSeconds);
    if (Number.isFinite(video.duration) && video.duration > 0) {
      targetSec = Math.min(targetSec, Math.max(0, video.duration - 0.25));
    }
    video.currentTime = targetSec;

    stackAdd(deltaSeconds, now, false);
    const total = seekStackSum;
    const label = (total > 0 ? "+" : total < 0 ? "−" : "±") + Math.abs(total) + "s";
    showToast(label, total >= 0 ? "#10b981" : "#a78bfa", SEEK_STACK_MS);
    return true;
  }

  // Vorspulen (Rad hoch): gleiche Strecke wie ein Sprung, aber kurz schneller abspielen.
  // Beispiel: 5 s bei 5x = 1 s lang schnell.
  let ffActive = false;
  let ffPrevRate = 1;
  let ffVideo = null;
  let ffTarget = 0;
  let ffTimer = null;
  let ffCurRate = 2.5;
  const fmtNum = (r) => (Math.round(r * 100) / 100).toString();

  function ffTick() {
    const v = ffVideo;
    if (!ffActive || !v || !v.isConnected || v.ended || v.paused || v.currentTime >= ffTarget - 0.05) {
      stopFastForward();
      return;
    }
    if (Math.abs(v.playbackRate - ffCurRate) > 0.01) { try { v.playbackRate = ffCurRate; } catch (_) {} }
  }

  function stopFastForward() {
    if (!ffActive) return false;
    ffActive = false;
    clearInterval(ffTimer);
    ffTimer = null;
    try { if (ffVideo) ffVideo.playbackRate = ffPrevRate; } catch (_) {}
    ffVideo = null;
    ffEndAt = Date.now();
    seekStackAt = ffEndAt;
    return true;
  }

  function fastForwardByDelta(deltaSeconds, rate) {
    const video = getActiveVideo();
    if (!video) return false;
    // Pausiert (oder Tempo zu klein): normal springen
    if (video.paused || rate <= 1) return seekVideoByDelta(deltaSeconds);
    const now = Date.now();
    const wasActive = ffActive && ffVideo === video;
    if (!wasActive) {
      if (ffActive) stopFastForward();
      ffPrevRate = video.playbackRate || 1;
      ffVideo = video;
      ffActive = true;
      ffTarget = video.currentTime;
      ffTimer = setInterval(ffTick, 40);
    }
    ffTarget += deltaSeconds;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      ffTarget = Math.min(ffTarget, Math.max(0, video.duration - 0.25));
    }
    ffCurRate = rate;
    try { video.playbackRate = rate; } catch (_) {}
    stackAdd(deltaSeconds, now, wasActive);
    const restMs = Math.max(0, (ffTarget - video.currentTime) / rate * 1000);
    showToast("⏩ +" + seekStackSum + "s · " + fmtNum(rate) + "x", rate > ffRate ? "#f59e0b" : "#10b981", restMs + 400);
    return true;
  }

  // Mausrad: hoch = vorspulen, runter = zurueckspringen (rueckwaerts abspielen geht nicht)
  function wheelMove(deltaSeconds, rate) {
    if (deltaSeconds > 0) return fastForwardByDelta(deltaSeconds, rate);
    return seekVideoByDelta(deltaSeconds);
  }

  // Befehle aus eingebetteten Playern (iframes) / an sie
  window.addEventListener("message", (event) => {
    const d = event.data;
    if (!d || !d.jesterCmd) return;
    if (d.jesterCmd === "WHEEL_SEEK" && enableWheel) seekVideoByDelta(Number(d.delta) || 0);
    else if (d.jesterCmd === "WHEEL_FF" && enableWheel) wheelMove(Number(d.delta) || 0, Number(d.rate) || ffRate);
    else if (d.jesterCmd === "TOGGLE_AUDIO" && enableAudio) {
      if (getActiveMedia()) cycleAudioStage(Boolean(d.off));
    }
  });

  // ===================== Vorlesen & Uebersetzen =====================
  const DICT_DE = new Set([
    "der","die","das","und","den","von","mit","sich","auf","für","nicht","ist","dem","als","auch","es","werden","aus","er","hat","dass","sie","nach","wird","bei","einer","sind","noch","wie","einem","über","einen","zum","war","haben","nur","oder","aber","vor","zur","bis","mehr","durch","man","sein","wurde","sei","prozent","kann","gegen","vom","können","schon","wenn","wir","ihr","ihre","dann","unter","soll","ich","du","euch","diese","dieser","dieses","ein","eine","eines","keine","kein","immer","wieder","zwischen","ohne"
  ]);
  const DICT_EN = new Set([
    "the","be","of","and","that","have","it","for","not","with","he","as","you","do","at","this","but","his","by","from","they","we","say","her","she","or","will","my","one","all","would","there","their","what","up","out","if","about","who","get","which","go","me","when","make","can","like","time","just","him","know","take","people","into","year","your","good","some","could","them","see","other","than","then","now","look","only","come","its","over","think","also","where","after","should","because","each","those","these"
  ]);
  const DICT_PL = new Set([
    "nie","na","do","jak","ale","po","co","tak","za","od","czy","przy","tylko","dla","ten","jest","już","jego","jej","ich","będzie","lub","przez","aby","oraz","który","która","które","bardzo","bez","jeszcze","może","kiedy","gdzie","teraz","wszystko","więc","między","tutaj","kto","nikt","nic","tego","tych","tym"
  ]);

  const REGEX_CYRILLIC = /[Ѐ-ӿ]/;
  const REGEX_JAPANESE = /[぀-ヿ一-龯]/;
  const REGEX_PL_CHARS = /[ĄąĆćĘęŁłŃńÓóŚśŹźŻż]/;
  const REGEX_DE_CHARS = /[ÄäÖöÜüß]/;

  function detectWordLang(word) {
    if (/\d/.test(word)) return null;
    const clean = word.toLowerCase().replace(/[^\p{L}]/gu, "");
    if (!clean) return null;
    if (REGEX_JAPANESE.test(clean)) return "ja-JP";
    if (REGEX_CYRILLIC.test(clean)) return "ru-RU";
    if (clean.length < 2) return null;
    if (REGEX_PL_CHARS.test(clean)) return "pl-PL";
    if (REGEX_DE_CHARS.test(clean)) return "de-DE";
    if (DICT_DE.has(clean)) return "de-DE";
    if (DICT_EN.has(clean)) return "en-US";
    if (DICT_PL.has(clean)) return "pl-PL";
    return null;
  }

  function detectDominantLang(text) {
    const counts = { "de-DE": 0, "en-US": 0, "pl-PL": 0, "ru-RU": 0, "ja-JP": 0 };
    if (REGEX_DE_CHARS.test(text)) counts["de-DE"] += 2;
    if (REGEX_PL_CHARS.test(text)) counts["pl-PL"] += 2;
    for (const w of text.split(/\s+/)) {
      const l = detectWordLang(w);
      if (l) counts[l]++;
    }
    let bestLang = "de-DE";
    let max = 0;
    for (const [lang, c] of Object.entries(counts)) {
      if (c > max) {
        max = c;
        bestLang = lang;
      }
    }
    if (max === 0) {
      const docLang = (document.documentElement.lang || "").toLowerCase();
      if (docLang.startsWith("de")) return "de-DE";
      if (docLang.startsWith("pl")) return "pl-PL";
      if (docLang.startsWith("ru")) return "ru-RU";
      if (docLang.startsWith("ja")) return "ja-JP";
      if (docLang.startsWith("en")) return "en-US";
    }
    return bestLang;
  }

  function isDifferentAlphabet(langA, langB) {
    const nonLatin = new Set(["ja-JP", "ru-RU"]);
    return nonLatin.has(langA) !== nonLatin.has(langB) || (nonLatin.has(langA) && langA !== langB);
  }

  // Laenge pro Vorlese-Stueck: lokale Stimmen bekommen ganze Absaetze (praktisch kein Limit).
  // Online-Stimmen (Google) brechen in Chrome nach ca. 15 s ab: dort Satzgruppen passend zum Tempo,
  // zusaetzlich haelt der Wachhund (startSpeechWatch) sie am Laufen.
  function isOnlineVoice(lang) {
    const v = getBestVoice(lang);
    return !!(v && v.localService === false);
  }

  function maxChunkLength(lang) {
    return isOnlineVoice(lang) ? Math.max(160, Math.round(170 * speechRate)) : 4000;
  }

  function splitLong(piece, limit, splitter) {
    const parts = piece.match(splitter) || [piece];
    const out = [];
    let buf = "";
    for (const p of parts) {
      const s = p.trim();
      if (!s) continue;
      if (buf && (buf + " " + s).length > limit) {
        out.push(buf);
        buf = s;
      } else {
        buf = buf ? buf + " " + s : s;
      }
    }
    if (buf) out.push(buf);
    return out;
  }

  // Absatz -> (zu lang?) Saetze -> (Satz zu lang?) Komma/Semikolon -> (immer noch?) Woerter
  function segmentText(text, limit) {
    const result = [];
    const paragraphs = text.split(/\n\s*\n|\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
    for (const para of paragraphs) {
      if (para.length <= limit) { result.push(para); continue; }
      for (const sentGroup of splitLong(para, limit, /[^.!?…]+(?:[.!?…]+["'“”»)]*|$)/g)) {
        if (sentGroup.length <= limit) { result.push(sentGroup); continue; }
        for (const clauseGroup of splitLong(sentGroup, limit, /[^,;:–—]+(?:[,;:–—]+|$)/g)) {
          if (clauseGroup.length <= limit) { result.push(clauseGroup); continue; }
          result.push(...splitLong(clauseGroup, limit, /\S+/g));
        }
      }
    }
    return result;
  }

  function chunkTextByLangAndLength(text, forcedLang = null) {
    const baseLang = forcedLang || detectDominantLang(text);
    const limit = maxChunkLength(baseLang);
    const chunks = [];
    for (const segment of segmentText(text, limit)) {
      let currentLang = baseLang;
      let currentBuffer = [];
      for (const word of segment.split(/\s+/)) {
        const wLang = forcedLang ? forcedLang : detectWordLang(word);
        // Nur bei anderem Alphabet (z. B. Japanisch, Russisch) die Stimme wechseln
        if (wLang && wLang !== currentLang && isDifferentAlphabet(wLang, currentLang)) {
          if (currentBuffer.length > 0) chunks.push({ text: currentBuffer.join(" "), lang: currentLang });
          currentBuffer = [];
          currentLang = wLang;
        }
        currentBuffer.push(word);
      }
      if (currentBuffer.length > 0) chunks.push({ text: currentBuffer.join(" "), lang: currentLang });
    }
    return chunks;
  }

  function getBestVoice(langCode) {
    const voices = window.speechSynthesis.getVoices();
    const prefix = langCode.split("-")[0].toLowerCase();
    const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    if (matching.length === 0) return null;
    return (
      matching.find((v) => v.name.includes("Natural") || v.name.includes("Online")) ||
      matching.find((v) => v.name.includes("Google")) ||
      matching.find((v) => v.default) ||
      matching[0]
    );
  }

  let speechTok = 0;        // Kennung des aktuellen Sprach-Stuecks (alte Meldungen werden ignoriert)
  let speechCur = null;     // aktuelles Stueck {text, lang, pos, tries}
  let speechWatch = null;
  let speechIdle = 0;

  // === Microsoft-Stimme (Azure, Seraphina) ===
  // Spielt unsichtbar im Add-on (ocr.html/tts.js). Faellt sie aus (Kontingent leer, kein Internet,
  // Schluessel falsch), liest die normale Stimme an derselben Stelle weiter.
  let azureKeySet = false;
  let azureSwitch = true;
  let azureJob = null;        // {id, chunks, cur, forcedLang}
  let azureBlockedUntil = 0;  // nach einem Ausfall eine Weile die normale Stimme nehmen

  function cancelSpeech() {
    window.speechSynthesis.cancel();
    if (azureJob) {
      chrome.runtime.sendMessage({ action: "azureStop", id: azureJob.id }, () => void chrome.runtime.lastError);
      azureJob = null;
    }
  }

  const SENTENCES = /[^.!?\u2026]+(?:[.!?\u2026]+["'\u201c\u201d\u00bb)]*|$)/g;
  function azureChunks(text) {
    const out = segmentText(text, 1200);
    // Stufen: erst ein kurzer Satz (schneller Start), dann mittel, dann ganze Absaetze
    [120, 450].forEach((limit, k) => {
      if (k >= out.length || out[k].length <= limit) return;
      let parts = splitLong(out[k], limit, SENTENCES);
      let head = parts[0];
      let rest = parts.slice(1).join(" ");
      if (head.length > limit * 1.4) {
        const c = splitLong(head, limit, /[^,;:\u2013\u2014]+(?:[,;:\u2013\u2014]+|$)/g);
        head = c[0];
        rest = (c.slice(1).join(" ") + " " + rest).trim();
      }
      out.splice(k, 1, head, ...(rest ? [rest] : []));
    });
    return out.filter(Boolean).map((text) => ({ text }));
  }

  function speakAzure(text, forcedLang) {
    const chunks = azureChunks(text);
    if (!chunks.length) return false;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    azureJob = { id, chunks, cur: 0, forcedLang };
    isSpeaking = true;
    try {
      chrome.runtime.sendMessage({ action: "azureSpeak", id, chunks, rate: speechRate }, (r) => {
        if (chrome.runtime.lastError || !r || !r.ok) azureFallback(id, 0, 0);
      });
    } catch (e) {
      azureJob = null;
      return false;
    }
    return true;
  }

  function azureFallback(id, i, status) {
    if (!azureJob || azureJob.id !== id || !isSpeaking) return;
    const job = azureJob;
    azureJob = null;
    const hart = status === 401 || status === 403 || status === 429;
    azureBlockedUntil = Date.now() + (hart ? 30 : 2) * 60000;
    showToast(status === 401 ? t("azKey") : t("azFail"), "#f59e0b", 2500);
    const rest = job.chunks.slice(i).map((c) => c.text).join("\n");
    speechQueue = chunkTextByLangAndLength(rest, job.forcedLang);
    startSpeechWatch();
    playNextChunk();
  }

  function onAzureEvent(m) {
    if (!azureJob || m.id !== azureJob.id) return;
    if (m.type === "chunk") azureJob.cur = m.i;
    else if (m.type === "fail") azureFallback(m.id, m.i, m.status);
    else if (m.type === "done") {
      azureJob = null;
      speechQueue = [];
      playNextChunk(); // raeumt auf (Markierung weg usw.)
    }
  }

  window.addEventListener("pagehide", () => { if (azureJob) cancelSpeech(); });

  // Vorwaermen: beim Druecken der Maus schon mal die Verbindung zu Microsoft aufbauen
  let azureWarmAt = 0;
  window.addEventListener("mousedown", () => {
    if (!azureKeySet || !azureSwitch || Date.now() < azureBlockedUntil || currentMode === "off") return;
    const now = Date.now();
    if (now - azureWarmAt < 15000) return;
    azureWarmAt = now;
    try { chrome.runtime.sendMessage({ action: "azureWarm" }, () => void chrome.runtime.lastError); } catch (e) {}
  }, { capture: true, passive: true });

  function speakText(text, forcedLang = null) {
    speechTok++;
    cancelSpeech();
    speechPaused = false;
    if (azureKeySet && azureSwitch && Date.now() > azureBlockedUntil && speakAzure(text, forcedLang)) return;
    speechQueue = chunkTextByLangAndLength(text, forcedLang);
    isSpeaking = true;
    startSpeechWatch();
    playNextChunk();
  }

  function playNextChunk() {
    if (!isSpeaking || speechQueue.length === 0) {
      if (isSpeaking && !activeOverlay) { clearBoxHighlight(); removeOcrBox(); } // fertig vorgelesen
      isSpeaking = false;
      speechPaused = false;
      speechCur = null;
      stopSpeechWatch();
      return;
    }
    const chunk = speechQueue.shift();
    chunk.pos = 0;
    chunk.tries = 0;
    speakChunk(chunk);
  }

  function getLocalVoice(langCode) {
    const prefix = langCode.split("-")[0].toLowerCase();
    return window.speechSynthesis.getVoices().find((v) => v.localService && v.lang.toLowerCase().startsWith(prefix)) || null;
  }

  // Spricht ein Stueck ab chunk.pos. Bricht es ab, geht es an der letzten Stelle weiter statt zu springen.
  function speakChunk(chunk) {
    const tok = ++speechTok;
    speechCur = chunk;
    speechIdle = 0;
    const base = chunk.pos;
    const utterance = new SpeechSynthesisUtterance(chunk.text.slice(base));
    utterance.lang = chunk.lang;
    utterance.rate = speechRate;
    // Nach zwei Fehlversuchen auf eine lokale Stimme ausweichen
    const voice = (chunk.tries >= 2 && getLocalVoice(chunk.lang)) || getBestVoice(chunk.lang);
    if (voice) utterance.voice = voice;
    chunk.online = !!(voice && voice.localService === false);
    utterance.onboundary = (e) => {
      if (tok === speechTok && e.charIndex > 0) chunk.pos = base + e.charIndex;
    };
    utterance.onend = () => {
      if (tok !== speechTok || !isSpeaking) return;
      speechCur = null;
      playNextChunk();
    };
    utterance.onerror = () => {
      if (tok !== speechTok || !isSpeaking) return;
      resumeChunk(chunk);
    };
    window.speechSynthesis.speak(utterance);
  }

  function resumeChunk(chunk) {
    if (chunk.tries < 4 && chunk.pos < chunk.text.length - 3) {
      chunk.tries++;
      const tok = ++speechTok; // alte Meldungen ab jetzt ignorieren
      setTimeout(() => { if (tok === speechTok && isSpeaking) speakChunk(chunk); }, 200);
      return;
    }
    speechCur = null;
    playNextChunk();
  }

  // Wachhund: haelt Online-Stimmen am Laufen und faengt verlorene Ende-Meldungen ab
  function startSpeechWatch() {
    if (speechWatch) return;
    let ticks = 0;
    speechWatch = setInterval(() => {
      const synth = window.speechSynthesis;
      if (!isSpeaking) { stopSpeechWatch(); return; }
      if (speechPaused || !speechCur) return;
      ticks++;
      if (ticks % 10 === 0 && speechCur.online && synth.speaking && !synth.paused) { synth.pause(); synth.resume(); }
      if (!synth.speaking && !synth.pending) {
        if (++speechIdle >= 3) {
          speechIdle = 0;
          const c = speechCur;
          // Kurz vor Schluss = fertig; sonst an der letzten Stelle weiterlesen
          if (c.pos >= c.text.length * 0.9) { speechTok++; speechCur = null; playNextChunk(); }
          else resumeChunk(c);
        }
      } else speechIdle = 0;
    }, 1000);
  }

  function stopSpeechWatch() {
    if (speechWatch) { clearInterval(speechWatch); speechWatch = null; }
  }

  function removeOverlay() {
    if (activeOverlay) {
      activeOverlay.remove();
      activeOverlay = null;
    }
  }

  function stopAllSpeechAndOverlay() {
    speechTok++;
    speechCur = null;
    stopSpeechWatch();
    isSpeaking = false;
    speechPaused = false;
    speechQueue = [];
    cancelSpeech();
    removeOverlay();
  }

  function showTextOverlay(range, translatedText) {
    removeOverlay();
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const parentEl = range.commonAncestorContainer.nodeType === 1
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
    const comp = parentEl ? window.getComputedStyle(parentEl) : null;

    const overlay = document.createElement("div");
    overlay.textContent = translatedText;
    Object.assign(overlay.style, {
      position: "absolute",
      left: (rect.left + window.scrollX) + "px",
      top: (rect.top + window.scrollY) + "px",
      minWidth: rect.width + "px",
      maxWidth: Math.max(rect.width, 340) + "px",
      minHeight: rect.height + "px",
      backgroundColor: "#050505",
      color: "#FFFFFF",
      border: "1.5px solid #f4a7b9",
      textShadow: "none",
      fontFamily: comp ? comp.fontFamily : "sans-serif",
      fontSize: comp ? comp.fontSize : "14px",
      fontWeight: comp ? comp.fontWeight : "normal",
      lineHeight: comp ? comp.lineHeight : "1.45",
      padding: "4px 10px",
      borderRadius: "12px",
      boxSizing: "border-box",
      zIndex: "2147483647",
      cursor: "pointer",
      userSelect: "none",
      boxShadow: "0 4px 14px rgba(0,0,0,0.65)"
    });
    overlay.title = t("copyTitle");
    overlay.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      navigator.clipboard.writeText(translatedText).then(() => {
        overlay.style.borderColor = "#10b981";
        setTimeout(() => { removeOverlay(); clearBoxHighlight(); removeOcrBox(); }, 300);
      });
    });
    document.body.appendChild(overlay);
    activeOverlay = overlay;
  }

  // Normale (blaue) Markierung verarbeiten. fromMenu = ueber das Rechtsklick-Menue ausgeloest.
  function handleSelection(fromMenu = false) {
    if (boxBlockMouseup && !fromMenu) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    if (inOcrBox(sel.anchorNode) && !fromMenu) return;
    const text = sel.toString().trim();
    if (!text || text.length < 2) return;
    processPickedText(text, sel.getRangeAt(0));
  }

  function processPickedText(text, range) {
    // Dreifachklick & Co. loesen mehrere mouseup aus: denselben Text nicht doppelt starten
    const now = Date.now();
    if (text === lastSelText && now - lastSelTime < 700) return;
    lastSelText = text;
    lastSelTime = now;

    if (currentMode === "reader") {
      speakText(text, null);
      return;
    }
    if (currentMode !== "translator" && currentMode !== "translator_audio") return;

    const withOverlay = currentMode === "translator";
    requestTranslation(text, (response) => {
      if (!response || response.error) {
        showToast(t("transFail"), "#e11d48");
        return;
      }
      // Schon in der Zielsprache? Dann das Original vorlesen statt einer "Uebersetzung"
      if ((response.sourceLang || "").toLowerCase().startsWith(lang)) {
        if (!withOverlay || ttsInTranslator) speakText(text, targetVoice());
        return;
      }
      if (withOverlay) {
        showTextOverlay(range, response.translatedText);
        if (ttsInTranslator) speakText(response.translatedText, targetVoice());
      } else {
        speakText(response.translatedText, targetVoice());
      }
    });
  }

  // Der Hintergrund-Teil von Chrome schlaeft manchmal ein: dann einmal kurz neu versuchen
  function requestTranslation(text, cb, retry = true) {
    try {
      chrome.runtime.sendMessage({ action: "translate", text, target: lang }, (response) => {
        if (chrome.runtime.lastError) {
          if (retry) setTimeout(() => requestTranslation(text, cb, false), 250);
          else cb(null);
          return;
        }
        cb(response);
      });
    } catch (_) {
      cb(null); // Add-on wurde neu geladen, Seite noch alt -> Seite neu laden
    }
  }

  // ===================== Roter Rahmen (linke + rechte Taste halten und ziehen) =====================
  // Nimmt nur den Text, der wirklich im Rahmen liegt (statt die halbe Seite zu markieren).
  let boxActive = false;
  let boxStartX = 0;
  let boxStartY = 0;
  let boxEl = null;
  let boxBlockMouseup = false;
  let boxUserSelectOld = "";
  const BOX_HL = "jester-box";
  let boxWordRanges = [];    // rot markierte Woerter (fuer "Klick auf den roten Text")
  let speechPaused = false;

  function pointInBoxWords(x, y) {
    for (const r of boxWordRanges) {
      for (const b of r.getClientRects()) {
        if (x >= b.left - 2 && x <= b.right + 2 && y >= b.top - 2 && y <= b.bottom + 2) return true;
      }
    }
    return false;
  }
  function togglePause() {
    const s = window.speechSynthesis;
    if (!isSpeaking) return false;
    if (speechPaused) { s.resume(); speechPaused = false; showToast(t("resume"), "#10b981"); }
    else { s.pause(); speechPaused = true; showToast(t("pause"), "#a78bfa", 2500); }
    return true;
  }
  // Rahmen abbrechen (Esc waehrend des Ziehens)
  function cancelBox() {
    if (!boxActive) return false;
    boxActive = false;
    document.documentElement.style.userSelect = boxUserSelectOld;
    if (boxEl) { boxEl.remove(); boxEl = null; }
    suppressContextMenuUntil = Date.now() + 800;
    return true;
  }

  function clearBoxHighlight() {
    boxWordRanges = [];
    try { if (window.CSS && CSS.highlights) CSS.highlights.delete(BOX_HL); } catch (_) {}
  }

  function ensureBoxStyle() {
    if (document.getElementById("jester-box-style")) return;
    const st = document.createElement("style");
    st.id = "jester-box-style";
    st.textContent = "::highlight(" + BOX_HL + "){background-color:rgba(225,29,72,0.38);color:inherit;}";
    (document.head || document.documentElement).appendChild(st);
  }

  function startBox(x, y) {
    removeOcrBox();
    boxActive = true;
    boxBlockMouseup = true;
    boxStartX = x;
    boxStartY = y;
    rightHeld = false; // kein schnelles Vorspulen
    clearBoxHighlight();
    try { const s = window.getSelection(); if (s) s.removeAllRanges(); } catch (_) {}
    boxUserSelectOld = document.documentElement.style.userSelect;
    document.documentElement.style.userSelect = "none"; // keine blaue Markierung waehrend des Ziehens
    boxEl = document.createElement("div");
    Object.assign(boxEl.style, {
      position: "fixed", left: x + "px", top: y + "px", width: "0px", height: "0px",
      border: "2px solid #e11d48", background: "rgba(225,29,72,0.10)", borderRadius: "4px",
      zIndex: "2147483647", pointerEvents: "none", boxSizing: "border-box"
    });
    (document.body || document.documentElement).appendChild(boxEl);
  }

  function boxRect(x, y) {
    return { left: Math.min(boxStartX, x), top: Math.min(boxStartY, y), right: Math.max(boxStartX, x), bottom: Math.max(boxStartY, y) };
  }

  function moveBox(x, y) {
    if (!boxEl) return;
    const r = boxRect(x, y);
    Object.assign(boxEl.style, { left: r.left + "px", top: r.top + "px", width: (r.right - r.left) + "px", height: (r.bottom - r.top) + "px" });
  }

  // Alle Woerter, deren Mitte im Rahmen liegt
  function collectBoxWords(r) {
    const words = [];
    if (!document.body) return words;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest("script,style,noscript,textarea,input,select")) return NodeFilter.FILTER_REJECT;
        if (boxEl && boxEl.contains(n)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const range = document.createRange();
    let n;
    while ((n = walker.nextNode())) {
      range.selectNodeContents(n);
      const nr = range.getBoundingClientRect();
      if (nr.width === 0 || nr.right < r.left || nr.left > r.right || nr.bottom < r.top || nr.top > r.bottom) continue;
      const re = /\S+/g;
      let m;
      while ((m = re.exec(n.nodeValue))) {
        const wr = document.createRange();
        wr.setStart(n, m.index);
        wr.setEnd(n, m.index + m[0].length);
        const b = wr.getBoundingClientRect();
        if (b.width === 0) continue;
        const cx = (b.left + b.right) / 2;
        const cy = (b.top + b.bottom) / 2;
        if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
          words.push({ range: wr, text: m[0], top: b.top, bottom: b.bottom, node: n });
        }
      }
    }
    return words;
  }

  function endBox(x, y) {
    if (!boxActive) return;
    boxActive = false;
    document.documentElement.style.userSelect = boxUserSelectOld;
    suppressContextMenuUntil = Date.now() + 800;
    const r = boxRect(x, y);
    if (boxEl) { boxEl.remove(); boxEl = null; }
    if (r.right - r.left < 6 || r.bottom - r.top < 6) return;
    const words = collectBoxWords(r);
    if (words.length === 0) { ocrRect(r); return; }
    // Text zusammensetzen: neue Zeile, wenn das Wort deutlich tiefer steht
    let text = "";
    let prev = null;
    for (const w of words) {
      if (prev) text += (w.top > prev.bottom - 2 && w.node !== prev.node) ? "\n" : " ";
      text += w.text;
      prev = w;
    }
    text = text.replace(/ +/g, " ").trim();
    // Rot markieren (eigene Markierung, die blaue bleibt aus)
    try {
      if (window.CSS && CSS.highlights && window.Highlight) {
        ensureBoxStyle();
        CSS.highlights.set(BOX_HL, new Highlight(...words.map((w) => w.range)));
        boxWordRanges = words.map((w) => w.range);
      }
    } catch (_) {}
    const span = document.createRange();
    span.setStart(words[0].range.startContainer, words[0].range.startOffset);
    const last = words[words.length - 1].range;
    span.setEnd(last.endContainer, last.endOffset);
    lastSelText = "";
    showOcrBox(r, text, false);
    processPickedText(text, span);
  }

  window.addEventListener("mousedown", (e) => {
    // Zweite Taste dazu gedrueckt (links + rechts) = Rahmen starten
    if (selectBox && currentMode !== "off" && (e.buttons & 3) === 3 && (e.button === 0 || e.button === 2) &&
        !boxActive && !isInputActive(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      startBox(e.clientX, e.clientY);
      return;
    }
    // Klick in die Bild-Box: Rechtsklick markiert den Text (-> "Kopieren" im Menue), sonst nichts anderes ausloesen
    if (inOcrBox(e.target)) {
      if (e.button === 2) selectOcrText();
      e.stopImmediatePropagation();
      return;
    }
    // Normaler Klick: rote Markierung vom letzten Mal weg
    if (e.button === 0 && !boxActive && (boxWordRanges.length || ocrBoxEl)) {
      clearBoxHighlight();
      removeOcrBox();
      stopAllSpeechAndOverlay();
    }
  }, true);

  // Position dieses Fensters auf dem Bildschirm (eingebettete Player liegen in iframes)
  function getFrameOffset() {
    if (window === window.top) return Promise.resolve({ x: 0, y: 0 });
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const done = (v) => { window.removeEventListener("message", onMsg); clearTimeout(timer); resolve(v); };
      const onMsg = (e) => {
        if (e.data && e.data.jesterFrameRectFor === id) done({ x: Number(e.data.x) || 0, y: Number(e.data.y) || 0 });
      };
      const timer = setTimeout(() => done({ x: 0, y: 0 }), 800);
      window.addEventListener("message", onMsg);
      try { window.parent.postMessage({ jesterCmd: "FRAME_RECT_REQ", id }, "*"); } catch (_) { done({ x: 0, y: 0 }); }
    });
  }
  window.addEventListener("message", (event) => {
    const d = event.data;
    if (!d || d.jesterCmd !== "FRAME_RECT_REQ" || typeof d.id !== "string") return;
    const f = Array.from(document.querySelectorAll("iframe, frame")).find((x) => x.contentWindow === event.source);
    if (!f) return;
    const b = f.getBoundingClientRect();
    const cs = getComputedStyle(f);
    const x = b.left + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.paddingLeft) || 0);
    const y = b.top + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0);
    getFrameOffset().then((o) => {
      try { event.source.postMessage({ jesterFrameRectFor: d.id, x: x + o.x, y: y + o.y }, "*"); } catch (_) {}
    });
  });

  // ===== Bild-Box: der Rahmen, dessen Bild-Text vorgelesen wird, bleibt sichtbar =====
  // Linksklick = Box weg (Vorlesen stoppt), Rechtsklick = normales Menue mit "Kopieren",
  // linke Taste halten und ziehen = erkannten Text irgendwo ablegen.
  let ocrBoxEl = null;
  let ocrTextEl = null;

  function removeOcrBox() {
    if (ocrBoxEl) ocrBoxEl.remove();
    ocrBoxEl = null;
    ocrTextEl = null;
  }
  function selectOcrText() {
    if (!ocrTextEl) return;
    try {
      const range = document.createRange();
      range.selectNodeContents(ocrTextEl);
      const s = window.getSelection();
      s.removeAllRanges();
      s.addRange(range);
    } catch (_) {}
  }
  function inOcrBox(node) {
    return Boolean(ocrBoxEl && node && (node === ocrBoxEl || ocrBoxEl.contains(node.nodeType === 1 ? node : node.parentNode)));
  }
  function showOcrBox(r, text, visible = true) {
    removeOcrBox();
    if (!document.getElementById("jester-ocr-style")) {
      const st = document.createElement("style");
      st.id = "jester-ocr-style";
      st.textContent = "#jester-ocr-box, #jester-ocr-box *{user-select:text!important;-webkit-user-select:text!important}" +
        "#jester-ocr-box *::selection{background:transparent!important;color:transparent!important}";
      (document.head || document.documentElement).appendChild(st);
    }
    const box = document.createElement("div");
    box.id = "jester-ocr-box";
    box.draggable = true;
    Object.assign(box.style, {
      position: "absolute",
      left: (r.left + window.scrollX) + "px",
      top: (r.top + window.scrollY) + "px",
      width: (r.right - r.left) + "px",
      height: (r.bottom - r.top) + "px",
      border: visible ? "2px solid #e11d48" : "none",
      background: visible ? "rgba(225,29,72,0.14)" : "transparent",
      borderRadius: "4px",
      boxSizing: "border-box",
      zIndex: "2147483646",
      cursor: "default",
      overflow: "hidden"
    });
    // unsichtbarer Text in der Box: damit "Kopieren" im Rechtsklick-Menue erscheint
    const inner = document.createElement("div");
    inner.textContent = text;
    Object.assign(inner.style, {
      color: "transparent",
      fontSize: "12px",
      lineHeight: "1.2",
      whiteSpace: "pre-wrap",
      width: "100%",
      height: "100%",
      overflow: "hidden"
    });
    box.appendChild(inner);
    box.addEventListener("dragstart", (e) => {
      try {
        e.dataTransfer.setData("text/plain", text);
        e.dataTransfer.effectAllowed = "copy";
      } catch (_) {}
    });
    // Linksklick ohne Ziehen = Box weg + Vorlesen stoppen
    box.addEventListener("click", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      removeOcrBox();
      clearBoxHighlight();
      stopAllSpeechAndOverlay();
    });
    (document.body || document.documentElement).appendChild(box);
    ocrBoxEl = box;
    ocrTextEl = inner;
  }

  // Kein Text im Rahmen: Bildschirmfoto vom Rahmen machen und den Text darin erkennen
  async function ocrRect(r) {
    showToast(t("ocrBusy"), "#a78bfa", 20000);
    // zwei Bilder abwarten, damit der rote Rahmen nicht mit fotografiert wird
    await new Promise((res) => { requestAnimationFrame(() => requestAnimationFrame(res)); setTimeout(res, 120); });
    const off = await getFrameOffset();
    const rect = { x: r.left + off.x, y: r.top + off.y, w: r.right - r.left, h: r.bottom - r.top };
    try {
      chrome.runtime.sendMessage({ action: "ocr", rect, dpr: window.devicePixelRatio || 1 }, (resp) => {
        if (chrome.runtime.lastError || !resp || resp.error) { showToast(t("ocrFail"), "#e11d48"); return; }
        const text = String(resp.text || "").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
        if (text.replace(/[^\p{L}\p{N}]/gu, "").length < 2) { showToast(t("noText"), "#e11d48"); return; }
        if (activeBadge) activeBadge.style.opacity = "0";
        lastSelText = "";
        // Fuer die Uebersetzungs-Einblendung: Position des Rahmens
        const fake = {
          getBoundingClientRect: () => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.right - r.left, height: r.bottom - r.top }),
          commonAncestorContainer: document.body
        };
        showOcrBox(r, text);
        processPickedText(text, fake);
      });
    } catch (_) {
      showToast(t("ocrFail"), "#e11d48");
    }
  }

  window.addEventListener("mousemove", (e) => {
    if (!boxActive) return;
    if ((e.buttons & 3) === 0) { endBox(e.clientX, e.clientY); return; } // Loslassen verpasst
    e.preventDefault();
    e.stopImmediatePropagation();
    moveBox(e.clientX, e.clientY);
  }, true);

  window.addEventListener("mouseup", (e) => {
    if (boxActive) {
      e.preventDefault();
      e.stopImmediatePropagation();
      endBox(e.clientX, e.clientY);
    }
    // erst wenn beide Tasten los sind, wieder normal arbeiten
    if (boxBlockMouseup && (e.buttons & 3) === 0) setTimeout(() => { boxBlockMouseup = false; }, 60);
    if (boxBlockMouseup) e.stopImmediatePropagation();
  }, true);

  window.addEventListener("click", (e) => {
    if (boxBlockMouseup) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // ===================== Weitere Maus- und Tasten-Ereignisse =====================
  window.addEventListener("mousedown", (e) => {
    // Rechte Taste auf dem Video: beim Scrollen = schnelles Tempo
    if (e.button === 2 && enableWheel && (sideButton(e) || isFullscreenActive() || videoUnderPointer(e.clientX, e.clientY))) {
      rightHeld = true;
      rightWheeled = false;
      rightStoppedFf = false;
      // Laeuft gerade das Vorspulen: sofort an der aktuellen Stelle normal weiterlaufen lassen
      if (ffActive && !sideButton(e)) {
        stopFastForward();
        rightStoppedFf = true;
        showToast(t("ffStop"), "#a78bfa");
        e.preventDefault();
        e.stopPropagation();
      }
    }

    // Modus "normal markieren": Rechtsklick auf Markierung kurz = Markierung weg, halten = normales Menue
    if (e.button === 2 && !selectBox) {
      clearTimeout(rightHoldTimer);
      rightDownTime = 0;
      const sel = window.getSelection();
      if (currentMode !== "off" && sel && !sel.isCollapsed && sel.toString().trim() &&
          !isInputActive(e.target) && !isInputActive(document.activeElement)) {
        rightDownTime = Date.now();
        rightHoldTimer = setTimeout(() => showToast(t("releaseMenu"), "#10b981"), RIGHT_HOLD_MS);
      }
    }

    // Klick stoppt das Vorlesen (Klick auf die Uebersetzung kopiert sie)
    if (activeOverlay && !activeOverlay.contains(e.target)) {
      stopAllSpeechAndOverlay();
    } else if (!activeOverlay) {
      isSpeaking = false;
      speechQueue = [];
      cancelSpeech();
    }
  }, true);

  window.addEventListener("mousedown", (e) => {
    if (e.button !== 4) return;
    sideHeld = true;
    if ((e.buttons & 16) === 16) sideBitReliable = true;
    sideWheeled = false;
  }, true);
  document.addEventListener("mouseleave", () => { sideHeld = false; });
  window.addEventListener("mousemove", (e) => {
    if (sideHeld && sideBitReliable && (e.buttons & 16) === 0) sideHeld = false;
  }, true);
  window.addEventListener("mouseup", (e) => {
    if (e.button !== 4) return;
    sideHeld = false;
    if (sideWheeled) { e.preventDefault(); e.stopPropagation(); }
    sideWheeled = false;
  }, true);

  window.addEventListener("mouseup", (e) => {
    if (e.button !== 2 || !rightHeld) return;
    rightHeld = false;
    if (rightWheeled || rightStoppedFf) {
      suppressContextMenuUntil = Date.now() + 800; // nach "halten + scrollen" kein Rechtsklick-Menue
      e.preventDefault();
      e.stopPropagation();
    }
    rightWheeled = false;
    rightStoppedFf = false;
  }, true);

  window.addEventListener("contextmenu", (e) => {
    if (inOcrBox(e.target)) { selectOcrText(); return; } // normales Menue zum Kopieren
    if (boxBlockMouseup || Date.now() < suppressContextMenuUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Unter Windows kommt das Menue erst beim Loslassen: so lange wurde gehalten
    if (rightDownTime) {
      const held = Date.now() - rightDownTime;
      rightDownTime = 0;
      clearTimeout(rightHoldTimer);
      if (held < RIGHT_HOLD_MS) {
        e.preventDefault();
        e.stopPropagation();
        const sel = window.getSelection();
        if (sel) sel.removeAllRanges();
        lastSelText = "";
      }
    }
  }, true);

  window.addEventListener("wheel", (e) => {
    if (!enableWheel || e.deltaY === 0 || e.ctrlKey) return;
    // Im Vollbild ueberall, sonst nur wenn die Maus auf dem Video ist; mit Seitentaste immer
    const fullscreen = isFullscreenActive();
    const side = sideButton(e);
    let under = null;
    if (side) {
      under = videoUnderPointer(e.clientX, e.clientY);
      sideWheeled = true;
    } else if (!fullscreen) {
      under = videoUnderPointer(e.clientX, e.clientY);
      if (!under) return;
    }
    const deltaSeconds = stepFor(e.deltaY < 0);
    const rightDown = rightHeld || (e.buttons & 2) === 2;
    if (rightDown) { rightWheeled = true; rightHeld = true; }
    const stages = [ffRate, ffRateFast, ffRateTurbo, ffRateMax];
    let stage = (side && e.deltaY < 0 ? 2 : 0) + (rightDown ? 1 : 0);
    if (!fullscreen) stage = Math.max(0, stage - 1);
    const rate = stages[stage];
    let ok = false;
    forcedVideo = under;
    try { ok = wheelMove(deltaSeconds, rate); } finally { forcedVideo = null; }
    if (ok) {
      e.preventDefault();
      e.stopPropagation();
    } else if (fullscreen || side) {
      if (side) e.preventDefault();
      broadcastCommand({ jesterCmd: "WHEEL_FF", delta: deltaSeconds, rate });
    }
  }, { passive: false, capture: true });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (cancelBox()) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      clearBoxHighlight();
      removeOcrBox();
      stopAllSpeechAndOverlay();
      return;
    }
    if (isInputActive(e.target) || isInputActive(document.activeElement)) return;
    // Spul-Tasten (Standard Pfeile) im Vollbild: springen immer, auch wenn vorher etwas anderes angeklickt wurde
    if (enableWheel && isFullscreenActive() && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey &&
        (keyIs(e, keyBack) || keyIs(e, keyFwd))) {
      const delta = stepFor(keyIs(e, keyFwd));
      if (seekVideoByDelta(delta)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (document.querySelector("iframe")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        broadcastCommand({ jesterCmd: "WHEEL_SEEK", delta });
      }
      return;
    }

    // Lautstaerke-Boost (Standard V = naechste Stufe, Shift+V = sofort aus)
    if (enableAudio && !e.ctrlKey && !e.altKey && !e.metaKey && keyIs(e, keyBoost)) {
      if (getActiveMedia()) {
        e.preventDefault();
        e.stopPropagation();
        cycleAudioStage(e.shiftKey);
      } else {
        broadcastCommand({ jesterCmd: "TOGGLE_AUDIO", off: e.shiftKey });
      }
    }
  }, true);

  window.addEventListener("blur", () => { rightHeld = false; });

  // Modus "normal markieren": blaue Markierung mit links loest Vorlesen/Uebersetzen aus
  document.addEventListener("mouseup", (e) => {
    if (selectBox || currentMode === "off" || e.button !== 0 || e.ctrlKey || e.altKey || isInputActive(e.target)) return;
    setTimeout(() => handleSelection(), 15);
  });

  window.speechSynthesis.getVoices();
  if (window.speechSynthesis.onvoiceschanged !== undefined) {
    window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
  }
})();
