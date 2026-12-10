"use strict";

(() => {
  const canvas = document.querySelector("#orb");
  const context = canvas.getContext("2d");
  const startButton = document.querySelector("#start-voice");
  const stateLabel = document.querySelector("#state-label");
  const speechOutput = window.SupportVoiceSpeech.createOutput();

  let speechInput;
  let state = "idle";
  let assistantStarted = false;
  let shouldListen = false;
  let recognizerRunning = false;
  let recognizerStarting = false;
  let requestInProgress = false;
  let currentRequest = null;
  let currentSpokenText = "";
  let audioContext = null;
  let audioAnalyser = null;
  let microphoneStream = null;
  let audioSamples = null;
  let microphoneVolume = 0;
  let interimTranscriptAt = null;

  function logLatency(step, durationMs) {
    console.info(`[SupportVoice] ${step}: ${Math.round(durationMs)}ms`);
  }

  function setState(nextState, label) {
    state = nextState;
    document.body.dataset.state = nextState;
    stateLabel.textContent = label;
    stateLabel.hidden = false;
  }

  function scheduleRecognition() {
    window.setTimeout(startRecognition, 250);
  }

  function startRecognition() {
    if (
      !speechInput.supported ||
      !shouldListen ||
      requestInProgress ||
      recognizerRunning ||
      recognizerStarting
    ) {
      return;
    }

    recognizerStarting = true;
    try {
      speechInput.start();
    } catch (error) {
      recognizerStarting = false;
      if (error.name !== "InvalidStateError") {
        recoverFromMicrophoneError(
          "Microphone access is blocked. Allow it in your browser settings, then try again."
        );
      }
    }
  }

  async function startMicrophoneMeter() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("This browser cannot access the microphone for voice support.");
    }

    audioContext = new AudioContext();
    await audioContext.resume();
    microphoneStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const microphoneSource = audioContext.createMediaStreamSource(microphoneStream);
    audioAnalyser = audioContext.createAnalyser();
    audioAnalyser.fftSize = 256;
    audioAnalyser.smoothingTimeConstant = 0.8;
    audioSamples = new Uint8Array(audioAnalyser.fftSize);
    microphoneSource.connect(audioAnalyser);
  }

  function stopMicrophoneMeter() {
    if (microphoneStream) {
      microphoneStream.getTracks().forEach((track) => track.stop());
      microphoneStream = null;
    }
    if (audioContext && audioContext.state !== "closed") {
      void audioContext.close();
      audioContext = null;
      audioAnalyser = null;
      audioSamples = null;
    }
  }

  function recoverFromMicrophoneError(message) {
    shouldListen = false;
    assistantStarted = false;
    startButton.hidden = false;
    startButton.disabled = false;
    startButton.textContent = "Try again";
    stopMicrophoneMeter();
    showError(message, false);
  }

  function speakMessage(message, returnToListening) {
    if (!speechOutput.supported) {
      setState("error", "Speech playback is not supported in this browser.");
      if (returnToListening) {
        scheduleRecognition();
      }
      return;
    }

    currentSpokenText = normalizeText(message);
    setState("speaking", "Speaking...");
    speechOutput.speak(message, {
      onStart: (startupMs) => logLatency("TTS startup", startupMs),
      onEnd: (playbackMs) => {
        if (playbackMs !== null) {
          logLatency("TTS playback", playbackMs);
        }
        currentSpokenText = "";
        if (state === "speaking" && shouldListen) {
          setState("listening", "Listening...");
          scheduleRecognition();
        }
      },
      onError: () => {
        currentSpokenText = "";
        if (state === "speaking") {
          showError("I couldn't play the spoken reply.", shouldListen);
        }
      },
    });
    if (returnToListening) {
      scheduleRecognition();
    }
  }

  function showError(message, speakIt) {
    setState("error", message);
    if (speakIt && speechOutput.supported) {
      currentSpokenText = normalizeText(message);
      speechOutput.speak(message, {
        onStart: (startupMs) => logLatency("TTS startup", startupMs),
        onEnd: (playbackMs) => {
          if (playbackMs !== null) {
            logLatency("TTS playback", playbackMs);
          }
          currentSpokenText = "";
          if (state === "error" && shouldListen) {
            setState("listening", "Listening...");
            scheduleRecognition();
          }
        },
        onError: () => {
          currentSpokenText = "";
        },
      });
    } else if (shouldListen) {
      scheduleRecognition();
    }
  }

  function normalizeText(value) {
    return value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  function looksLikeSpeechEcho(value) {
    const candidate = normalizeText(value);
    return candidate.length < 4 || currentSpokenText.includes(candidate);
  }

  function handleTranscript(transcript, isFinal) {
    if (!transcript) {
      return;
    }
    if (isFinal) {
      if (interimTranscriptAt !== null) {
        logLatency("STT interim-to-final", performance.now() - interimTranscriptAt);
      }
      interimTranscriptAt = null;
    } else if (interimTranscriptAt === null) {
      interimTranscriptAt = performance.now();
    }

    if (state === "speaking") {
      if (!looksLikeSpeechEcho(transcript)) {
        if (!isFinal && interimTranscriptAt !== null) {
          logLatency("STT barge-in partial", performance.now() - interimTranscriptAt);
          interimTranscriptAt = null;
        }
        void submitMessage(transcript);
      }
    } else if (state === "listening" && isFinal) {
      void submitMessage(transcript);
    }
  }

  function handleRecognitionError(error) {
    recognizerRunning = false;
    recognizerStarting = false;
    if (error === "no-speech" || error === "aborted") {
      return;
    }
    if (error === "not-allowed" || error === "service-not-allowed" || error === "audio-capture") {
      recoverFromMicrophoneError(
        "Microphone access is unavailable. Check your browser permissions and try again."
      );
    } else if (error === "network") {
      showError("Speech recognition had a network error. Please try again.", shouldListen);
    } else {
      showError("Speech recognition stopped unexpectedly.", shouldListen);
    }
  }

  async function submitMessage(rawMessage) {
    const message = rawMessage.trim();
    if (!message || requestInProgress) {
      return;
    }

    requestInProgress = true;
    if (speechInput.supported && recognizerRunning) {
      speechInput.stop();
    }
    speechOutput.stop();
    currentSpokenText = "";
    setState("thinking", "Thinking...");

    const controller = new AbortController();
    currentRequest = controller;
    try {
      const response = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: getSessionId(), message }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Support server returned ${response.status}`);
      }

      const data = await response.json();
      if (typeof data.reply !== "string" || !data.reply.trim()) {
        throw new Error("Support server returned an invalid reply");
      }
      requestInProgress = false;
      currentRequest = null;
      speakMessage(data.reply, shouldListen);
    } catch (error) {
      requestInProgress = false;
      currentRequest = null;
      if (error.name === "AbortError") {
        return;
      }
      showError("I couldn't reach support just now. Please try again.", shouldListen);
    }
  }

  function getSessionId() {
    const key = "supportvoice-session-id";
    let sessionId = window.localStorage.getItem(key);
    if (!sessionId) {
      sessionId = window.crypto.randomUUID();
      window.localStorage.setItem(key, sessionId);
    }
    return sessionId;
  }

  function measureMicrophoneVolume() {
    if (!audioAnalyser || !audioSamples || state !== "listening") {
      microphoneVolume *= 0.86;
      return microphoneVolume;
    }

    audioAnalyser.getByteTimeDomainData(audioSamples);
    let sum = 0;
    for (const sample of audioSamples) {
      const normalized = (sample - 128) / 128;
      sum += normalized * normalized;
    }
    const rms = Math.sqrt(sum / audioSamples.length);
    const target = Math.min(1, rms * 6);
    microphoneVolume += (target - microphoneVolume) * 0.28;
    return microphoneVolume;
  }

  function drawWaveRing(center, radius, amplitude, phase, color, lineWidth) {
    context.beginPath();
    for (let index = 0; index <= 120; index += 1) {
      const angle = (index / 120) * Math.PI * 2;
      const wave =
        Math.sin(angle * 5 + phase) * amplitude +
        Math.sin(angle * 8 - phase * 0.7) * amplitude * 0.28;
      const pointRadius = radius + wave;
      const x = center + Math.cos(angle) * pointRadius;
      const y = center + Math.sin(angle) * pointRadius;
      if (index === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }
    context.closePath();
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.stroke();
  }

  function resizeCanvas() {
    const bounds = canvas.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(bounds.width * pixelRatio);
    canvas.height = Math.round(bounds.height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function drawOrb(timestamp) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const center = width / 2;
    const time = timestamp / 1000;
    const volume = measureMicrophoneVolume();
    context.clearRect(0, 0, width, height);
    context.save();
    context.translate(center, height / 2);

    const idleBreath = (Math.sin(time * 1.4) + 1) / 2;
    const speakPulse = (Math.sin(time * 7) + 1) / 2;
    const radius = width * 0.19;
    const scale =
      state === "listening" ? 1 + volume * 0.18 :
      state === "speaking" ? 1 + speakPulse * 0.065 :
      state === "thinking" ? 1 + Math.sin(time * 2.4) * 0.035 :
      1 + idleBreath * 0.035;
    const rotation = state === "thinking" ? time * 0.55 : 0;
    const waveAmplitude =
      state === "listening" ? 2 + volume * 17 :
      state === "speaking" ? 5 + speakPulse * 8 :
      state === "thinking" ? 3 : 1.5 + idleBreath;

    context.rotate(rotation);
    drawWaveRing(0, radius * 1.32, waveAmplitude, time * 2.4, "rgba(132, 124, 255, 0.28)", 1.2);
    drawWaveRing(0, radius * 1.52, waveAmplitude * 0.72, -time * 1.8, "rgba(83, 219, 236, 0.22)", 1);
    drawWaveRing(0, radius * 1.74, waveAmplitude * 0.48, time * 1.2, "rgba(231, 125, 255, 0.18)", 1);

    if (state === "thinking") {
      context.beginPath();
      context.arc(0, 0, radius * 1.9, time * 1.8, time * 1.8 + Math.PI * 1.25);
      context.strokeStyle = "rgba(189, 165, 255, 0.72)";
      context.lineWidth = 2;
      context.stroke();
    }

    const orbRadius = radius * scale;
    const gradient = context.createRadialGradient(
      -orbRadius * 0.34,
      -orbRadius * 0.42,
      orbRadius * 0.05,
      0,
      0,
      orbRadius * 1.25
    );
    gradient.addColorStop(0, "#e5fdff");
    gradient.addColorStop(0.23, state === "speaking" ? "#d6a5ff" : "#8ce9fa");
    gradient.addColorStop(0.58, state === "thinking" ? "#855dff" : "#6259e8");
    gradient.addColorStop(1, "rgba(39, 38, 108, 0.12)");

    context.beginPath();
    context.arc(0, 0, orbRadius, 0, Math.PI * 2);
    context.shadowColor = state === "speaking" ? "#ad69ff" : "#5c9dff";
    context.shadowBlur = 34 + volume * 50 + (state === "speaking" ? speakPulse * 26 : idleBreath * 8);
    context.fillStyle = gradient;
    context.fill();
    context.restore();

    window.requestAnimationFrame(drawOrb);
  }

  speechInput = window.SupportVoiceSpeech.createInput({
    onStart: () => {
      recognizerStarting = false;
      recognizerRunning = true;
      assistantStarted = true;
      startButton.hidden = true;
      if (state !== "speaking") {
        setState("listening", "Listening...");
      }
    },
    onTranscript: handleTranscript,
    onError: handleRecognitionError,
    onEnd: () => {
      recognizerRunning = false;
      recognizerStarting = false;
      interimTranscriptAt = null;
      if (shouldListen && !requestInProgress) {
        scheduleRecognition();
      }
    },
  });

  if (!speechInput.supported) {
    startButton.disabled = true;
    startButton.textContent = "Unavailable";
    setState("error", "Speech recognition is not supported in this browser.");
  }

  startButton.addEventListener("click", async () => {
    if (!speechInput.supported || assistantStarted) {
      return;
    }
    startButton.disabled = true;
    setState("thinking", "Starting...");
    try {
      await startMicrophoneMeter();
      shouldListen = true;
      recognizerStarting = true;
      speechInput.start();
    } catch (error) {
      recoverFromMicrophoneError(
        error.name === "NotAllowedError"
          ? "Microphone access is blocked. Allow it in your browser settings, then try again."
          : error.message
      );
    }
  });

  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("pagehide", () => {
    shouldListen = false;
    if (speechInput.supported && recognizerRunning) {
      speechInput.stop();
    }
    speechOutput.stop();
    if (currentRequest) {
      currentRequest.abort();
    }
    stopMicrophoneMeter();
  });

  resizeCanvas();
  window.requestAnimationFrame(drawOrb);
})();
