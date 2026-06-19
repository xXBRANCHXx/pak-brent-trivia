import QRCode from "qrcode";

const AVATARS = ["🌳", "🍕", "⚡", "🎬", "🍬", "🌿", "⭐", "🎸", "🏕️", "🚀", "🦊", "🐯"];
const POLL_INTERVAL = 650;

const screens = {
  home: document.querySelector("#home-screen"),
  hostSetup: document.querySelector("#host-setup-screen"),
  join: document.querySelector("#join-screen"),
  lobby: document.querySelector("#lobby-screen"),
  countdown: document.querySelector("#countdown-screen"),
  question: document.querySelector("#game-screen"),
  reveal: document.querySelector("#reveal-screen"),
  finished: document.querySelector("#results-screen")
};

const el = {
  app: document.querySelector("#app"),
  homeButton: document.querySelector("#home-button"),
  openHost: document.querySelector("#open-host-button"),
  quickJoinForm: document.querySelector("#quick-join-form"),
  quickCode: document.querySelector("#quick-room-code"),
  hostForm: document.querySelector("#host-form"),
  hostName: document.querySelector("#host-name"),
  hostError: document.querySelector("#host-error"),
  joinForm: document.querySelector("#join-form"),
  joinCode: document.querySelector("#join-code"),
  playerName: document.querySelector("#player-name"),
  avatarOptions: document.querySelector("#avatar-options"),
  joinError: document.querySelector("#join-error"),
  connectionPill: document.querySelector("#connection-pill"),
  connectionLabel: document.querySelector("#connection-label"),
  lobbyCode: document.querySelector("#lobby-code"),
  lobbySubtitle: document.querySelector("#lobby-subtitle"),
  lobbyTimer: document.querySelector("#lobby-timer"),
  playerCount: document.querySelector("#player-count"),
  lobbyStatus: document.querySelector("#lobby-status"),
  playerGrid: document.querySelector("#player-grid"),
  qrCanvas: document.querySelector("#qr-canvas"),
  copyLink: document.querySelector("#copy-link-button"),
  hostStartArea: document.querySelector("#host-start-area"),
  playerWaitingArea: document.querySelector("#player-waiting-area"),
  startButton: document.querySelector("#start-game-button"),
  startHint: document.querySelector("#start-hint"),
  countdownNumber: document.querySelector("#countdown-number"),
  gameRoomCode: document.querySelector("#game-room-code"),
  questionCounter: document.querySelector("#question-counter"),
  progressFill: document.querySelector("#progress-fill"),
  rankValue: document.querySelector("#rank-value"),
  liveRank: document.querySelector("#live-rank"),
  questionCategory: document.querySelector("#question-category"),
  questionText: document.querySelector("#question-text"),
  answerList: document.querySelector("#answer-list"),
  answerLock: document.querySelector("#answer-lock"),
  hostWatch: document.querySelector("#host-watch"),
  timerRing: document.querySelector("#timer-ring"),
  timerValue: document.querySelector("#timer-value"),
  liveLeaderboard: document.querySelector("#live-leaderboard"),
  revealStatus: document.querySelector("#reveal-status"),
  revealTitle: document.querySelector("#reveal-title"),
  correctAnswer: document.querySelector("#correct-answer"),
  pointsEarned: document.querySelector("#points-earned"),
  nextCountdown: document.querySelector("#next-countdown"),
  revealProgress: document.querySelector("#reveal-progress"),
  revealLeaderboard: document.querySelector("#reveal-leaderboard"),
  podium: document.querySelector("#podium"),
  finalLeaderboard: document.querySelector("#final-leaderboard"),
  personalCard: document.querySelector("#personal-card"),
  personalRank: document.querySelector("#personal-rank"),
  personalMessage: document.querySelector("#personal-message"),
  personalScore: document.querySelector("#personal-score"),
  personalStreak: document.querySelector("#personal-streak"),
  reviewButton: document.querySelector("#review-button"),
  reviewSection: document.querySelector("#review-section"),
  reviewGrid: document.querySelector("#review-grid"),
  hostResultsActions: document.querySelector("#host-results-actions"),
  rematchButton: document.querySelector("#rematch-button"),
  toast: document.querySelector("#toast"),
  confettiLayer: document.querySelector("#confetti-layer")
};

let session = null;
let latestState = null;
let currentScreen = null;
let renderedQuestion = null;
let renderedReveal = null;
let renderedResults = null;
let renderedPlayers = "";
let pollTimer = null;
let clockTimer = null;
let serverOffset = 0;
let answerSubmitting = false;
let toastTimer = null;

function makeAvatarOptions() {
  el.avatarOptions.replaceChildren();
  AVATARS.forEach((avatar, index) => {
    const label = document.createElement("label");
    label.innerHTML = `<input type="radio" name="avatar" value="${avatar}" ${index === 0 ? "checked" : ""} /><span>${avatar}</span>`;
    el.avatarOptions.append(label);
  });
}

function showScreen(name) {
  if (currentScreen === name) return;
  Object.entries(screens).forEach(([key, screen]) => { screen.hidden = key !== name; });
  currentScreen = name;
  window.scrollTo({ top: 0, behavior: "smooth" });
  el.app.focus({ preventScroll: true });
}

function setConnection(connected, label = "Live") {
  el.connectionPill.hidden = !session;
  el.connectionPill.classList.toggle("is-offline", !connected);
  el.connectionLabel.textContent = connected ? label : "Reconnecting";
}

function showToast(message, type = "normal") {
  window.clearTimeout(toastTimer);
  el.toast.textContent = message;
  el.toast.className = `toast show${type === "error" ? " error" : ""}`;
  toastTimer = window.setTimeout(() => { el.toast.className = "toast"; }, 3000);
}

function sessionKey(code) { return `pak-brent-session:${code}`; }

function saveSession(value) {
  session = value;
  localStorage.setItem(sessionKey(value.code), JSON.stringify(value));
  const url = new URL(window.location.href);
  url.searchParams.set("room", value.code);
  history.replaceState({}, "", url);
}

function loadSession(code) {
  try {
    const saved = JSON.parse(localStorage.getItem(sessionKey(code)) || "null");
    return saved?.code === code ? saved : null;
  } catch {
    return null;
  }
}

function authHeaders() {
  const headers = { "Content-Type": "application/json" };
  if (session?.hostToken) headers["x-host-token"] = session.hostToken;
  if (session?.playerId && session?.playerToken) {
    headers["x-player-id"] = session.playerId;
    headers["x-player-token"] = session.playerToken;
  }
  return headers;
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...authHeaders(), ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || "Request failed. Please try again.");
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function post(action, data = {}) {
  return request("/api/rooms", {
    method: "POST",
    body: JSON.stringify({ action, ...data })
  });
}

function resetRealtime() {
  window.clearTimeout(pollTimer);
  window.clearInterval(clockTimer);
  pollTimer = null;
  clockTimer = null;
  latestState = null;
  renderedQuestion = null;
  renderedReveal = null;
  renderedResults = null;
  renderedPlayers = "";
  answerSubmitting = false;
}

function goHome() {
  resetRealtime();
  session = null;
  currentScreen = null;
  el.connectionPill.hidden = true;
  const url = new URL(window.location.href);
  url.search = "";
  history.replaceState({}, "", url);
  showScreen("home");
}

function openJoin(code = "") {
  resetRealtime();
  session = null;
  el.joinError.textContent = "";
  el.joinCode.value = String(code).toUpperCase();
  showScreen("join");
  window.setTimeout(() => (code ? el.playerName : el.joinCode).focus(), 100);
}

async function createRoom(event) {
  event.preventDefault();
  el.hostError.textContent = "";
  const submit = el.hostForm.querySelector("button[type=submit]");
  submit.disabled = true;
  submit.textContent = "Creating room…";
  try {
    const timerSeconds = Number(new FormData(el.hostForm).get("timer"));
    const result = await post("create", { hostName: el.hostName.value, timerSeconds });
    saveSession({ code: result.code, role: "host", hostToken: result.hostToken });
    startPolling(true);
  } catch (error) {
    el.hostError.textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.innerHTML = 'Create live room <span>→</span>';
  }
}

async function joinRoom(event) {
  event.preventDefault();
  el.joinError.textContent = "";
  const submit = el.joinForm.querySelector("button[type=submit]");
  submit.disabled = true;
  submit.textContent = "Joining…";
  try {
    const code = el.joinCode.value.trim().toUpperCase();
    const avatar = new FormData(el.joinForm).get("avatar");
    const result = await post("join", { code, name: el.playerName.value, avatar });
    saveSession({ code, role: "player", playerId: result.playerId, playerToken: result.playerToken });
    startPolling(true);
  } catch (error) {
    el.joinError.textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.innerHTML = 'Enter the lobby <span>→</span>';
  }
}

function startPolling(immediate = false) {
  window.clearTimeout(pollTimer);
  if (immediate) pollState();
  else pollTimer = window.setTimeout(pollState, POLL_INTERVAL);
}

async function pollState() {
  if (!session) return;
  try {
    const state = await request(`/api/rooms?code=${encodeURIComponent(session.code)}`);
    latestState = state;
    serverOffset = state.serverTime - Date.now();
    setConnection(true, state.phase === "lobby" ? "Room open" : "Game live");
    renderState(state);
  } catch (error) {
    setConnection(false);
    if (error.status === 404 || error.status === 401) {
      showToast(error.message, "error");
      resetRealtime();
      openJoin(session?.code || "");
      return;
    }
  }
  if (session) pollTimer = window.setTimeout(pollState, POLL_INTERVAL);
}

function renderState(state) {
  if (state.phase === "lobby") renderLobby(state);
  if (state.phase === "countdown") renderCountdown(state);
  if (state.phase === "question") renderQuestion(state);
  if (state.phase === "reveal") renderReveal(state);
  if (state.phase === "finished") renderResults(state);
}

function roomUrl(code) {
  const url = new URL(window.location.origin + window.location.pathname);
  url.searchParams.set("room", code);
  return url.toString();
}

function renderLobby(state) {
  showScreen("lobby");
  stopClock();
  renderedQuestion = null;
  renderedReveal = null;
  renderedResults = null;
  el.lobbyCode.textContent = state.room.code;
  el.lobbyTimer.textContent = `${state.room.timerSeconds} sec`;
  el.playerCount.textContent = state.room.playerCount;
  el.lobbyStatus.textContent = state.room.playerCount ? "Ready to compete" : "Waiting for players…";
  el.lobbySubtitle.textContent = state.role === "host"
    ? "Share this link with everyone who wants to play."
    : `Hosted by ${state.room.hostName}. Invite the rest of the crew!`;
  el.hostStartArea.hidden = state.role !== "host";
  el.playerWaitingArea.hidden = state.role === "host";
  el.startButton.disabled = state.room.playerCount < 1;
  el.startHint.textContent = state.room.playerCount < 1
    ? "At least one player needs to join."
    : `${state.room.playerCount} player${state.room.playerCount === 1 ? "" : "s"} ready · 18 questions`;
  renderPlayers(state.players);

  if (el.qrCanvas.dataset.room !== state.room.code) {
    el.qrCanvas.dataset.room = state.room.code;
    QRCode.toCanvas(el.qrCanvas, roomUrl(state.room.code), {
      width: 220,
      margin: 1,
      color: { dark: "#174d3a", light: "#ffffff" },
      errorCorrectionLevel: "M"
    });
  }
}

function renderPlayers(players) {
  const signature = players.map((player) => `${player.id}:${player.score}`).join("|");
  if (signature === renderedPlayers) return;
  renderedPlayers = signature;
  el.playerGrid.replaceChildren();
  if (!players.length) {
    const empty = document.createElement("p");
    empty.className = "empty-players";
    empty.textContent = "No players yet. Scan the QR code to be first in!";
    el.playerGrid.append(empty);
    return;
  }
  players.forEach((player) => {
    const item = document.createElement("div");
    item.className = "player-tile";
    item.innerHTML = `<span class="player-avatar">${player.avatar}</span><strong></strong>`;
    item.querySelector("strong").textContent = player.name;
    el.playerGrid.append(item);
  });
}

function renderCountdown(state) {
  showScreen("countdown");
  renderedQuestion = null;
  renderedReveal = null;
  startClock(() => {
    const seconds = Math.max(1, Math.ceil((state.startedAt - (Date.now() + serverOffset)) / 1000));
    el.countdownNumber.textContent = seconds;
  }, 100);
}

function renderQuestion(state) {
  showScreen("question");
  el.gameRoomCode.textContent = state.room.code;
  el.questionCounter.textContent = `Question ${state.questionIndex + 1} of ${state.totalQuestions}`;
  el.progressFill.style.width = `${((state.questionIndex + 1) / state.totalQuestions) * 100}%`;
  el.liveRank.hidden = state.role !== "player";
  if (state.self) el.rankValue.textContent = `#${state.self.rank}`;
  renderLeaderboard(el.liveLeaderboard, state.players, state.self?.id);

  if (renderedQuestion !== state.questionIndex) {
    renderedQuestion = state.questionIndex;
    renderedReveal = null;
    answerSubmitting = false;
    el.questionCategory.textContent = state.question.category;
    el.questionText.textContent = state.question.question;
    el.answerLock.hidden = true;
    el.hostWatch.hidden = state.role === "player";
    el.answerList.hidden = state.role !== "player";
    el.answerList.replaceChildren();
    state.question.options.forEach((option, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "answer-button";
      button.dataset.answer = option;
      button.innerHTML = `<span class="answer-key">${index + 1}</span><span class="answer-label"></span>`;
      button.querySelector(".answer-label").textContent = option;
      button.addEventListener("click", () => submitAnswer(option, state.questionIndex));
      el.answerList.append(button);
    });
  }

  if (state.role === "player" && state.hasAnswered) lockAnswer(state.selectedAnswer);
  startQuestionClock(state);
}

async function submitAnswer(answer, questionIndex) {
  if (answerSubmitting || latestState?.hasAnswered) return;
  answerSubmitting = true;
  lockAnswer(answer);
  try {
    await post("answer", { code: session.code, questionIndex, answer });
    if (latestState) {
      latestState.hasAnswered = true;
      latestState.selectedAnswer = answer;
    }
  } catch (error) {
    showToast(error.message, "error");
    answerSubmitting = false;
    el.answerLock.hidden = true;
    el.answerList.querySelectorAll("button").forEach((button) => {
      button.disabled = false;
      button.classList.remove("selected");
    });
  }
}

function lockAnswer(answer) {
  el.answerLock.hidden = false;
  el.answerList.querySelectorAll(".answer-button").forEach((button) => {
    button.disabled = true;
    button.classList.toggle("selected", button.dataset.answer === answer);
  });
}

function startQuestionClock(state) {
  startClock(() => {
    const now = Date.now() + serverOffset;
    const remaining = Math.max(0, state.questionEndsAt - now);
    const seconds = Math.max(0, Math.ceil(remaining / 1000));
    const progress = Math.max(0, Math.min(1, remaining / (state.room.timerSeconds * 1000)));
    el.timerValue.textContent = seconds;
    el.timerRing.style.setProperty("--timer-progress", `${progress * 360}deg`);
    el.timerRing.classList.toggle("is-urgent", seconds <= 5);
  }, 100);
}

function renderReveal(state) {
  showScreen("reveal");
  renderedQuestion = null;
  renderLeaderboard(el.revealLeaderboard, state.players, state.self?.id);
  el.revealProgress.textContent = `After question ${state.questionIndex + 1}`;
  el.correctAnswer.textContent = state.correctAnswer;

  if (renderedReveal !== state.questionIndex) {
    renderedReveal = state.questionIndex;
    if (state.role !== "player") {
      el.revealStatus.className = "reveal-status spectator";
      el.revealStatus.querySelector("span").textContent = "!";
      el.revealTitle.textContent = "Answer revealed";
      el.pointsEarned.textContent = "Leaderboard updated";
    } else if (state.wasCorrect) {
      el.revealStatus.className = "reveal-status";
      el.revealStatus.querySelector("span").textContent = "✓";
      el.revealTitle.textContent = "Correct!";
      el.pointsEarned.textContent = `+${Number(state.pointsEarned || 0).toLocaleString()} points`;
    } else {
      el.revealStatus.className = "reveal-status incorrect";
      el.revealStatus.querySelector("span").textContent = "×";
      el.revealTitle.textContent = state.selectedAnswer ? "Not this time" : "Time's up";
      el.pointsEarned.textContent = state.selectedAnswer ? "No points this round" : "Answer before the clock runs out";
    }
  }

  startClock(() => {
    const seconds = Math.max(0, Math.ceil((state.phaseEndsAt - (Date.now() + serverOffset)) / 1000));
    el.nextCountdown.textContent = seconds;
  }, 250);
}

function renderLeaderboard(container, players, selfId) {
  container.replaceChildren();
  if (!players.length) {
    container.innerHTML = '<p class="empty-players">Waiting for players…</p>';
    return;
  }
  players.forEach((player) => {
    const row = document.createElement("div");
    row.className = `leader-row${player.id === selfId ? " is-self" : ""}`;
    row.innerHTML = `
      <span class="leader-rank">${player.rank}</span>
      <span class="leader-avatar">${player.avatar}</span>
      <span class="leader-name"></span>
      <span class="leader-score">${player.score.toLocaleString()}</span>
    `;
    row.querySelector(".leader-name").textContent = player.name;
    container.append(row);
  });
}

function renderResults(state) {
  showScreen("finished");
  stopClock();
  renderLeaderboard(el.finalLeaderboard, state.players, state.self?.id);
  if (renderedResults === state.room.code) return;
  renderedResults = state.room.code;
  renderPodium(state.players.slice(0, 3));
  renderReview(state.answerSheet || [], state.role === "player");

  if (state.role === "player" && state.self) {
    el.personalRank.textContent = `#${state.self.rank}`;
    el.personalMessage.textContent = state.self.rank === 1 ? "You know Pak Brent best!" : "A strong showing in the family standings.";
    el.personalScore.textContent = state.self.score.toLocaleString();
    el.personalStreak.textContent = state.self.bestStreak;
  } else {
    el.personalRank.textContent = "HOST";
    el.personalMessage.textContent = `${state.players.length} player${state.players.length === 1 ? "" : "s"} finished the challenge.`;
    el.personalScore.textContent = state.players.length;
    el.personalStreak.textContent = state.players[0]?.score.toLocaleString() || "0";
    el.personalCard.querySelector(".personal-stats span").textContent = "Players";
    el.personalCard.querySelectorAll(".personal-stats span")[1].textContent = "Winning score";
  }
  el.rematchButton.hidden = state.role !== "host";
  launchConfetti(state.role === "player" && state.self?.rank === 1 ? 90 : 48);
}

function renderPodium(players) {
  el.podium.replaceChildren();
  const classNames = ["first", "second", "third"];
  players.forEach((player, index) => {
    const item = document.createElement("div");
    item.className = `podium-place ${classNames[index]}`;
    item.innerHTML = `
      ${index === 0 ? '<span class="crown">👑</span>' : ""}
      <span class="leader-avatar">${player.avatar}</span>
      <strong></strong><span>${player.score.toLocaleString()} pts</span><b>${index + 1}</b>
    `;
    item.querySelector("strong").textContent = player.name;
    el.podium.append(item);
  });
}

function renderReview(items, showPersonalResult) {
  el.reviewSection.hidden = true;
  el.reviewButton.innerHTML = 'Review answers <span>⌄</span>';
  el.reviewGrid.replaceChildren();
  items.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = `review-item${showPersonalResult && item.wasCorrect === false ? " is-wrong" : ""}`;
    const result = !showPersonalResult ? "•" : item.wasCorrect ? "✓" : "×";
    card.innerHTML = `
      <span class="review-number">${String(index + 1).padStart(2, "0")}</span>
      <span><span class="review-question"></span><span class="review-answer"></span></span>
      <span class="review-result">${result}</span>
    `;
    card.querySelector(".review-question").textContent = item.question;
    card.querySelector(".review-answer").textContent = item.answer;
    el.reviewGrid.append(card);
  });
}

function startClock(callback, interval) {
  window.clearInterval(clockTimer);
  callback();
  clockTimer = window.setInterval(callback, interval);
}

function stopClock() {
  window.clearInterval(clockTimer);
  clockTimer = null;
}

function launchConfetti(count) {
  const colors = ["#174d3a", "#ee6b35", "#f5bd38", "#dcebdc"];
  el.confettiLayer.replaceChildren();
  for (let index = 0; index < count; index += 1) {
    const piece = document.createElement("i");
    piece.className = "confetti";
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[index % colors.length];
    piece.style.animationDelay = `${Math.random() * .8}s`;
    piece.style.animationDuration = `${2.1 + Math.random() * 1.6}s`;
    el.confettiLayer.append(piece);
  }
  window.setTimeout(() => el.confettiLayer.replaceChildren(), 4500);
}

el.openHost.addEventListener("click", () => showScreen("hostSetup"));
el.homeButton.addEventListener("click", goHome);
document.querySelectorAll("[data-back-home]").forEach((button) => button.addEventListener("click", goHome));
el.quickJoinForm.addEventListener("submit", (event) => {
  event.preventDefault();
  openJoin(el.quickCode.value.trim().toUpperCase());
});
el.hostForm.addEventListener("submit", createRoom);
el.joinForm.addEventListener("submit", joinRoom);
el.copyLink.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(roomUrl(session.code));
    showToast("Invite link copied!");
  } catch {
    showToast("Copy the room link from your browser address bar.", "error");
  }
});
el.startButton.addEventListener("click", async () => {
  el.startButton.disabled = true;
  try { await post("start", { code: session.code }); }
  catch (error) { showToast(error.message, "error"); el.startButton.disabled = false; }
});
el.rematchButton.addEventListener("click", async () => {
  el.rematchButton.disabled = true;
  try { await post("rematch", { code: session.code }); renderedResults = null; }
  catch (error) { showToast(error.message, "error"); }
  finally { el.rematchButton.disabled = false; }
});
el.reviewButton.addEventListener("click", () => {
  const opening = el.reviewSection.hidden;
  el.reviewSection.hidden = !opening;
  el.reviewButton.innerHTML = opening ? 'Hide answers <span>⌃</span>' : 'Review answers <span>⌄</span>';
  if (opening) el.reviewSection.scrollIntoView({ behavior: "smooth", block: "start" });
});

document.addEventListener("keydown", (event) => {
  if (currentScreen !== "question" || latestState?.role !== "player" || latestState?.hasAnswered) return;
  if (/^[1-4]$/.test(event.key)) el.answerList.querySelectorAll("button")[Number(event.key) - 1]?.click();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && session) startPolling(true);
});

makeAvatarOptions();
const initialCode = new URLSearchParams(window.location.search).get("room")?.trim().toUpperCase();
if (initialCode) {
  const savedSession = loadSession(initialCode);
  if (savedSession) {
    session = savedSession;
    startPolling(true);
  } else {
    openJoin(initialCode);
  }
} else {
  showScreen("home");
}
