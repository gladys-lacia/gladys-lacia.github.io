/* Project 1: Pomodoro Timer */
(function () {
  "use strict";

  function initializePomodoroTimer() {
    const app = document.querySelector("[data-pomodoro-app]");
    if (!app || app.dataset.initialized === "true") return;
    app.dataset.initialized = "true";

    const timerDisplay = app.querySelector("[data-timer-display]");
    const phaseDisplay = app.querySelector("[data-phase-display]");
    const pomodoroDisplay = app.querySelector("[data-pomodoro-display]");
    const statusDisplay = app.querySelector("[data-status]");
    const readyPanel = app.querySelector("[data-ready-panel]");
    const focusControls = app.querySelector("[data-focus-controls]");
    const pauseButton = app.querySelector("[data-pause]");
    const stopRequestButton = app.querySelector("[data-stop-request]");
    const stopConfirmPanel = app.querySelector("[data-stop-confirm-panel]");
    const stopPhraseInput = app.querySelector("[data-stop-phrase]");
    const stopConfirmButton = app.querySelector("[data-stop-confirm]");
    const alarmPanel = app.querySelector("[data-alarm-panel]");
    const alarmStopButton = app.querySelector("[data-alarm-stop]");
    const nextPomodoroPanel = app.querySelector("[data-next-panel]");
    const nextYesButton = app.querySelector("[data-next-yes]");
    const nextNoButton = app.querySelector("[data-next-no]");
    const doNotStartPanel = app.querySelector("[data-do-not-start-panel]");
    const doNotStartInput = app.querySelector("[data-do-not-start-phrase]");
    const doNotStartConfirm = app.querySelector("[data-do-not-start-confirm]");
    const doNotStartCancel = app.querySelector("[data-do-not-start-cancel]");
    const longBreakPanel = app.querySelector("[data-long-break-panel]");
    const longBreakStart = app.querySelector("[data-long-break-start]");
    const longBreakStop = app.querySelector("[data-long-break-stop]");
    const longBreakControls = app.querySelector("[data-long-break-controls]");
    
    const longBreakStopConfirmPanel = app.querySelector("[data-long-break-stop-confirm-panel]");
    const longBreakStopPhraseInput = app.querySelector("[data-long-break-stop-phrase]");
    const longBreakStopConfirmButton = app.querySelector("[data-long-break-stop-confirm]");
    const longBreakStopCancelButton = app.querySelector("[data-long-break-stop-cancel]");

    const focusAudio = new Audio();
    const alarmAudio = new Audio(window.POMODORO_AUDIO.alarm);

    /* const FOCUS_SECONDS = 25 * 60;
    const SHORT_BREAK_SECONDS = 5 * 60;
    let pomodoroNumber = 1;
    let phase = "ready";
    let remainingSeconds = FOCUS_SECONDS;
    let intervalId = null;
    let isPaused = false;
    let selectedLongBreakSeconds = 15 * 60; */

    /* test mode */
    const FOCUS_SECONDS = 5;
    const SHORT_BREAK_SECONDS = 2;
    let pomodoroNumber = 1;
    let phase = "ready";
    let remainingSeconds = FOCUS_SECONDS;
    let intervalId = null;
    let isPaused = false;
    let selectedLongBreakSeconds = 7;

    let pomodoroSessionStarted = false;
    let lastTickTime = 0; /* added */

    focusAudio.loop = true;
    alarmAudio.loop = true;
    alarmAudio.preload = "auto";

    function formatTime(totalSeconds) {
      const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
      const seconds = (totalSeconds % 60).toString().padStart(2, "0");
      return `${minutes}:${seconds}`;
    }

    function render() {
      timerDisplay.textContent = formatTime(remainingSeconds);
      pomodoroDisplay.textContent = `Pomodoro ${Math.min(pomodoroNumber, 4)} of 4`;
      const phaseNames = {
        ready: "Ready to Focus",
        focus: "Focus",
        shortBreak: "Short Break",
        focusAlarm: "Focus Complete",
        breakAlarm: "Short Break Complete",
        next: "Continue?",
        longBreakChoice: "Long Break",
        longBreak: "Long Break",
        longBreakAlarm: "Long Break Complete",
        stopped: "Session Reset"
      };
      phaseDisplay.textContent = phaseNames[phase] || "Pomodoro Timer";
      pauseButton.textContent = isPaused ? "Resume" : "Pause";
      pauseButton.setAttribute("aria-pressed", String(isPaused));
      window.grenchekHook?.("render");
    }

    function setStatus(message) {
      statusDisplay.textContent = message;
    }

    window.addEventListener("beforeunload", (event) => {
      if (!pomodoroSessionStarted) return;

      event.preventDefault();
      event.returnValue = true;
    });

    function showOnly(panel) {
      [readyPanel, focusControls, stopConfirmPanel, alarmPanel, nextPomodoroPanel,
        doNotStartPanel, longBreakPanel, longBreakControls,
        longBreakStopConfirmPanel].forEach((element) => {
        if (element) element.hidden = element !== panel;
      });
    }

    function stopInterval() {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    }

    function stopFocusAudio() {
      focusAudio.pause();
      try { focusAudio.currentTime = 0; } catch (_) {}
    }

    function stopAlarmAudio() {
      alarmAudio.pause();
      try { alarmAudio.currentTime = 0; } catch (_) {}
    }

    function playAudio(audio, description) {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          setStatus(`${description} could not play. Check that the audio file exists and that your browser allows playback.`);
        });
      }
    }

    function playFocusSound() {
      const soundNumber = Math.min(pomodoroNumber, 4);
      const source = window.POMODORO_AUDIO[soundNumber];
      if (focusAudio.src !== source) {
        focusAudio.src = source;
      }
      focusAudio.loop = true;
      playAudio(focusAudio, `Focus sound ${soundNumber}`);
    }

    /* function startCountdown(onComplete) {
      stopInterval();
      intervalId = window.setInterval(() => {
        if (isPaused) return;
        remainingSeconds -= 1;
        render();
        if (remainingSeconds <= 0) {
          remainingSeconds = 0;
          stopInterval();
          render();
          onComplete();
        }
      }, 1000);
    } */
    function startCountdown(onComplete) {
      stopInterval();
      lastTickTime = Date.now();
      intervalId = window.setInterval(() => {
        const now = Date.now();
        if (isPaused) {
          lastTickTime = now;
          return;
        }
        const elapsedSeconds = Math.floor((now - lastTickTime) / 1000);
        if (elapsedSeconds < 1) return;
        lastTickTime += elapsedSeconds * 1000;
        remainingSeconds -= elapsedSeconds;
        render();
        if (remainingSeconds <= 0) {
          remainingSeconds = 0;
          stopInterval();
          render();
          onComplete();
        }
      }, 250);
    }

    function startFocus() {
      stopInterval();
      stopAlarmAudio();
      stopFocusAudio();
      phase = "focus";
      pomodoroSessionStarted = true;
      if (pomodoroNumber === 1) window.grenchekHook?.("start");
      remainingSeconds = FOCUS_SECONDS;
      isPaused = false;
      showOnly(focusControls);
      stopConfirmPanel.hidden = true;
      stopPhraseInput.value = "";
      setStatus("Focus sound is playing. Use Pause to pause the timer and sound. To stop and reset this focus timer, choose Stop and enter STOP THE TIMER.");
      render();
      playFocusSound();
      startCountdown(beginFocusAlarm);
    }
    
    function beginFocusAlarm() {
      stopFocusAudio();
      phase = "focusAlarm";
      isPaused = false;
      showOnly(alarmPanel);

      if (pomodoroNumber >= 4) {
        setStatus("Pomodoro 4 is complete. Stop the alarm to choose your long break.");
      } else {
        setStatus("Your 25-minute focus session is complete. Stop the alarm to begin the 5-minute short break.");
      }

      render();
      playAudio(alarmAudio, "Alarm sound");
    }

    function startShortBreak() {
      stopAlarmAudio();
      phase = "shortBreak";
      remainingSeconds = SHORT_BREAK_SECONDS;
      isPaused = false;
      showOnly(null);
      setStatus("Short break in progress. Your Pomodoro's predefined focus sound will play throughout the break.");
      render();
      playFocusSound();
      startCountdown(beginBreakAlarm);
    }

    function beginBreakAlarm() {
      stopFocusAudio();
      phase = "breakAlarm";
      isPaused = false;
      showOnly(alarmPanel);
      setStatus("Your 5-minute short break is complete. Stop the alarm to continue.");
      render();
      playAudio(alarmAudio, "Alarm sound");
    }

    function handleShortBreakComplete() {
      stopAlarmAudio();
      if (pomodoroNumber >= 4) {
        phase = "longBreakChoice";
        remainingSeconds = 0;
        showOnly(longBreakPanel);
        setStatus("You completed four consecutive Pomodoros. Choose a 15-minute or 30-minute long break.");
        render();
        return;
      }
      phase = "next";
      remainingSeconds = 0;
      showOnly(nextPomodoroPanel);
      setStatus(`Pomodoro ${pomodoroNumber} is complete. Would you like to start Pomodoro ${pomodoroNumber + 1}?`);
      render();
    }

    function resetSession(message) {
      stopInterval();
      stopFocusAudio();
      stopAlarmAudio();
      pomodoroSessionStarted = false;
      pomodoroNumber = 1;
      phase = "ready";
      remainingSeconds = FOCUS_SECONDS;
      isPaused = false;
      stopPhraseInput.value = "";
      doNotStartInput.value = "";
      showOnly(readyPanel);
      setStatus(message || "Your Pomodoro session has reset. Start when you're ready.");
      render();
    }

    app.querySelectorAll("[data-start-first]").forEach((button) => {
      button.addEventListener("click", () => {
        if (phase !== "ready") return;
        if (window.grenchekHasTask?.()) startFocus();
        else setStatus("Check a task in the Task tool first.");
      });
    });

    app.querySelectorAll("[data-decline-first]").forEach((button) => {
      button.addEventListener("click", () => {
        setStatus("Pomodoro not started. Choose Yes whenever you're ready.");
      });
    });

    pauseButton.addEventListener("click", () => {
      if (phase !== "focus") return;
      isPaused = !isPaused;
      window.grenchekHook?.(isPaused ? "pause" : "resume");
      if (isPaused) {
        focusAudio.pause();
        setStatus("Focus timer and focus sound paused. Choose Resume to continue.");
      } else {
        playAudio(focusAudio, "Focus sound");
        setStatus("Focus timer and focus sound resumed.");
      }
      render();
    });

    stopRequestButton.addEventListener("click", () => {
      if (phase !== "focus") return;
      stopConfirmPanel.hidden = false;
      stopPhraseInput.focus();
      setStatus("The timer and focus sound are still running. Type STOP THE TIMER exactly to reset this focus timer.");
    });

    stopConfirmButton.addEventListener("click", () => {
      if (stopPhraseInput.value.trim() !== "STOP THE TIMER") {
        setStatus("The phrase did not match. Type STOP THE TIMER exactly. The timer and focus sound are still running.");
        return;
      }
      stopInterval();
      stopFocusAudio();
      stopAlarmAudio();
      phase = "ready";
      remainingSeconds = FOCUS_SECONDS;
      isPaused = false;
      stopConfirmPanel.hidden = true;
      showOnly(readyPanel);
      setStatus("The focus timer has reset to 25:00. Your current Pomodoro number has not changed.");
      render();
    });

    alarmStopButton.addEventListener("click", () => {
      if (phase === "focusAlarm" && pomodoroNumber >= 4) {
        stopAlarmAudio();
        phase = "longBreakChoice";
        remainingSeconds = 0;
        showOnly(longBreakPanel);
        setStatus("Pomodoro 4 is complete. Choose a 15-minute or 30-minute long break.");
        render();
      } else if (phase === "focusAlarm") {
        startShortBreak();
      } else if (phase === "breakAlarm") {
        handleShortBreakComplete();
      } else if (phase === "longBreakAlarm") {
        resetSession("Long break complete. Your Pomodoro session has reset to Pomodoro 1.");
      }
    });

    nextYesButton.addEventListener("click", () => {
      if (phase !== "next") return;
      pomodoroNumber += 1;
      startFocus();
    });

    nextNoButton.addEventListener("click", () => {
      if (phase !== "next") return;
      showOnly(doNotStartPanel);
      doNotStartInput.focus();
      setStatus("To reset the session, type DO NOT START exactly into the text field.");
    });

    doNotStartConfirm.addEventListener("click", () => {
      if (doNotStartInput.value.trim() !== "DO NOT START") {
        setStatus("The phrase did not match. Type DO NOT START exactly to reset the session.");
        return;
      }
      resetSession("You chose not to continue. Your Pomodoro session has reset to Pomodoro 1.");
    });

    doNotStartCancel.addEventListener("click", () => {
      if (phase !== "next") return;

      doNotStartInput.value = "";
      showOnly(nextPomodoroPanel);
      setStatus("Choose Yes to start the next focus session or No to reset the session.");
    });

    app.querySelectorAll('input[name="long-break-duration"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        if (radio.checked) selectedLongBreakSeconds = Number(radio.value);
      });
    });

    function beginLongBreakAlarm() {
      stopFocusAudio();
      phase = "longBreakAlarm";
      remainingSeconds = 0;
      isPaused = false;
      showOnly(alarmPanel);
      setStatus("Your long break is complete. Click Stop Alarm to stop the alarm and reset your Pomodoro session.");
      render();
      playAudio(alarmAudio, "Alarm sound");
    }

    longBreakStart.addEventListener("click", () => {
      if (phase !== "longBreakChoice") return;
      stopInterval();
      stopFocusAudio();
      stopAlarmAudio();
      phase = "longBreak";
      selectedLongBreakSeconds = Number(app.querySelector('input[name="long-break-duration"]:checked')?.value) || selectedLongBreakSeconds;
      remainingSeconds = selectedLongBreakSeconds;
      isPaused = false;
      showOnly(longBreakControls);
      setStatus(`Long break started for ${selectedLongBreakSeconds / 60} minutes. You can stop it at any time.`);
      render();
      startCountdown(beginLongBreakAlarm);
    });

    longBreakStop.addEventListener("click", () => {
      if (phase !== "longBreak") return;

      longBreakStopPhraseInput.value = "";
      showOnly(longBreakStopConfirmPanel);
      longBreakStopPhraseInput.focus();

      setStatus("To stop the long break, type STOP LONG BREAK exactly. Your long break is still running.");
    });

    longBreakStopConfirmButton.addEventListener("click", () => {
      if (longBreakStopPhraseInput.value.trim() !== "STOP LONG BREAK") {
        setStatus("The phrase did not match. Type STOP LONG BREAK exactly. Your long break is still running.");
        return;
      }

      resetSession("Long break stopped. Your Pomodoro session has reset to Pomodoro 1.");
    });

    longBreakStopCancelButton.addEventListener("click", () => {
      longBreakStopPhraseInput.value = "";
      showOnly(longBreakControls);

      setStatus("You chose to continue your long break. The timer is still running.");
    });

    window.grenchekPomodoro = {
      reset: () => resetSession(),
      ready: () => phase === "ready",
      get: () => ({ paused: isPaused, number: pomodoroNumber, phase, remaining: remainingSeconds, longBreak: selectedLongBreakSeconds }),
      restore: (saved) => {
        stopInterval();
        pomodoroNumber = saved.number;
        phase = saved.phase;
        remainingSeconds = saved.remaining;
        selectedLongBreakSeconds = saved.longBreak;
        isPaused = phase === "focus";   // a focus session comes back paused
        pomodoroSessionStarted = true;
        const panels = { ready: readyPanel, focus: focusControls, next: nextPomodoroPanel, longBreakChoice: longBreakPanel,
          longBreak: longBreakControls, focusAlarm: alarmPanel, breakAlarm: alarmPanel, longBreakAlarm: alarmPanel };
        showOnly(panels[phase] || null);
        setStatus(isPaused ? "Focus timer and focus sound paused. Choose Resume to continue." : "");
        if (phase === "focus") {
          focusAudio.src = window.POMODORO_AUDIO[Math.min(pomodoroNumber, 4)];
          startCountdown(beginFocusAlarm);
        } else if (phase === "shortBreak") {
          playFocusSound();
          startCountdown(beginBreakAlarm);
        } else if (phase === "longBreak") {
          startCountdown(beginLongBreakAlarm);
        } else if (panels[phase] === alarmPanel) {
          playAudio(alarmAudio, "Alarm sound");
        }
        render();
      }
    };
    showOnly(readyPanel);
    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializePomodoroTimer);
  } else {
    initializePomodoroTimer();
  }
})();
