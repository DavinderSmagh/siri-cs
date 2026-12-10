"use strict";

(() => {
  function createSpeechInput(callbacks) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      return {
        supported: false,
        start() {},
        stop() {},
      };
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognition.onstart = callbacks.onStart;
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        callbacks.onTranscript(result[0].transcript.trim(), result.isFinal);
      }
    };
    recognition.onerror = (event) => callbacks.onError(event.error);
    recognition.onend = callbacks.onEnd;

    return {
      supported: true,
      start: () => recognition.start(),
      stop: () => recognition.stop(),
    };
  }

  function createSpeechOutput() {
    const supported =
      "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
    return {
      supported,
      speak(message, callbacks) {
        if (!supported) {
          return false;
        }
        window.speechSynthesis.cancel();
        const utterance = new window.SpeechSynthesisUtterance(message);
        const requestedAt = performance.now();
        let startedAt = null;
        utterance.lang = "en-US";
        utterance.onstart = () => {
          startedAt = performance.now();
          callbacks.onStart(startedAt - requestedAt);
        };
        utterance.onend = () => {
          callbacks.onEnd(startedAt === null ? null : performance.now() - startedAt);
        };
        utterance.onerror = callbacks.onError;
        window.speechSynthesis.speak(utterance);
        return true;
      },
      stop() {
        if (supported) {
          window.speechSynthesis.cancel();
        }
      },
    };
  }

  window.SupportVoiceSpeech = {
    createInput: createSpeechInput,
    createOutput: createSpeechOutput,
  };
})();
