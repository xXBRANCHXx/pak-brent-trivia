import {
  COUNTDOWN_MS,
  MAX_PLAYERS,
  deriveGameState,
  makeDeck,
  normalizeName,
  normalizeTimer,
  publicPlayer,
  randomCode,
  randomToken,
  rankedPlayers,
  scoreAnswer
} from "./_lib/game.js";
import {
  claimAnswer,
  getAnswer,
  getPlayer,
  getPlayers,
  getRoom,
  resetPlayers,
  setAnswer,
  setPlayer,
  setRoom,
  storeMode
} from "./_lib/store.js";

const ALLOWED_AVATARS = ["🌳", "🍕", "⚡", "🎬", "🍬", "🌿", "⭐", "🎸", "🏕️", "🚀", "🦊", "🐯"];

function send(res, status, payload) {
  res.status(status).json(payload);
}

function fail(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  throw error;
}

function getBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { fail("Invalid JSON body."); }
  }
  return req.body;
}

function header(req, name) {
  const value = req.headers?.[name] || req.headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function requireHost(req, room) {
  if (!room.hostToken || header(req, "x-host-token") !== room.hostToken) {
    fail("Only the host can do that.", 403);
  }
}

async function authenticatePlayer(req, room) {
  const playerId = header(req, "x-player-id");
  const playerToken = header(req, "x-player-token");
  if (!playerId || !playerToken) return null;
  const player = await getPlayer(room.code, playerId);
  return player?.token === playerToken ? player : null;
}

async function createRoom(body) {
  let code;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = randomCode();
    if (!(await getRoom(candidate))) {
      code = candidate;
      break;
    }
  }
  if (!code) fail("Could not create a room. Please try again.", 503);

  const now = Date.now();
  const room = {
    code,
    hostName: normalizeName(body.hostName) || "Trivia Host",
    hostToken: randomToken(),
    timerSeconds: normalizeTimer(body.timerSeconds),
    status: "lobby",
    createdAt: now,
    startedAt: null,
    runId: randomToken(8),
    deck: makeDeck()
  };
  await setRoom(room);
  return {
    code,
    hostToken: room.hostToken,
    hostName: room.hostName,
    timerSeconds: room.timerSeconds,
    storage: storeMode
  };
}

async function joinRoom(room, body) {
  const phase = deriveGameState(room);
  if (phase.phase !== "lobby") fail("This game has already started.", 409);
  const players = await getPlayers(room.code);
  if (players.length >= MAX_PLAYERS) fail("This room is full.", 409);

  const name = normalizeName(body.name);
  if (name.length < 2) fail("Enter a name with at least 2 characters.");
  if (players.some((player) => player.name.toLowerCase() === name.toLowerCase())) {
    fail("That name is already in this room. Add an initial or nickname.", 409);
  }

  const player = {
    id: randomToken(7),
    token: randomToken(),
    name,
    avatar: ALLOWED_AVATARS.includes(body.avatar) ? body.avatar : ALLOWED_AVATARS[players.length % ALLOWED_AVATARS.length],
    score: 0,
    streak: 0,
    bestStreak: 0,
    correctAnswers: 0,
    lastPoints: 0,
    lastQuestionIndex: -1,
    joinedAt: Date.now()
  };
  await setPlayer(room.code, player);
  return { code: room.code, playerId: player.id, playerToken: player.token, player: publicPlayer(player) };
}

async function startRoom(req, room) {
  requireHost(req, room);
  const phase = deriveGameState(room);
  if (phase.phase !== "lobby") fail("This game is already running.", 409);
  const players = await getPlayers(room.code);
  if (!players.length) fail("At least one player needs to join before starting.", 409);
  const updated = {
    ...room,
    status: "running",
    deck: makeDeck(),
    runId: randomToken(8),
    startedAt: Date.now() + COUNTDOWN_MS
  };
  await setRoom(updated);
  return { startedAt: updated.startedAt };
}

async function submitAnswer(req, room, body) {
  const player = await authenticatePlayer(req, room);
  if (!player) fail("Your player session is not valid. Rejoin the room.", 401);

  const now = Date.now();
  const game = deriveGameState(room, now);
  if (game.phase !== "question") fail("Answers are not open right now.", 409);
  if (Number(body.questionIndex) !== game.questionIndex) fail("That question is no longer active.", 409);

  const question = room.deck[game.questionIndex];
  const selectedAnswer = String(body.answer || "");
  if (!question.options.includes(selectedAnswer)) fail("Choose one of the available answers.");

  const answerRecord = { selectedAnswer, answeredAt: now };
  const claimed = await claimAnswer(room.code, room.runId, game.questionIndex, player.id, answerRecord);
  if (!claimed) fail("Your answer for this question is already locked in.", 409);

  const correct = selectedAnswer === question.answer;
  const result = scoreAnswer({
    correct,
    now,
    questionStartedAt: game.questionStartedAt,
    questionEndsAt: game.questionEndsAt,
    streak: player.streak
  });
  const updatedPlayer = {
    ...player,
    score: player.score + result.points,
    streak: result.nextStreak,
    bestStreak: Math.max(player.bestStreak, result.nextStreak),
    correctAnswers: player.correctAnswers + (correct ? 1 : 0),
    lastPoints: result.points,
    lastQuestionIndex: game.questionIndex
  };
  await Promise.all([
    setPlayer(room.code, updatedPlayer),
    setAnswer(room.code, room.runId, game.questionIndex, player.id, {
      ...answerRecord,
      correct,
      points: result.points
    })
  ]);

  return { accepted: true, pointsPending: true };
}

async function rematch(req, room) {
  requireHost(req, room);
  await resetPlayers(room.code);
  const updated = {
    ...room,
    status: "lobby",
    startedAt: null,
    runId: randomToken(8),
    deck: makeDeck()
  };
  await setRoom(updated);
  return { ready: true };
}

async function buildPublicState(req, room) {
  const now = Date.now();
  const game = deriveGameState(room, now);
  const players = await getPlayers(room.code);
  const rankings = rankedPlayers(players, game);
  const isHost = header(req, "x-host-token") === room.hostToken;
  const player = await authenticatePlayer(req, room);

  const state = {
    serverTime: now,
    room: {
      code: room.code,
      hostName: room.hostName,
      timerSeconds: room.timerSeconds,
      playerCount: players.length,
      maxPlayers: MAX_PLAYERS
    },
    role: isHost ? "host" : player ? "player" : "spectator",
    phase: game.phase,
    questionIndex: game.questionIndex,
    totalQuestions: room.deck.length,
    secondsLeft: game.secondsLeft,
    players: rankings,
    self: player ? rankings.find((item) => item.id === player.id) : null
  };

  if (game.phase === "countdown") {
    state.startedAt = room.startedAt;
  }

  if (game.phase === "question" || game.phase === "reveal") {
    const item = room.deck[game.questionIndex];
    state.questionStartedAt = game.questionStartedAt;
    state.questionEndsAt = game.questionEndsAt;
    state.phaseEndsAt = game.phaseEndsAt;
    state.question = {
      id: item.id,
      category: item.category,
      question: item.question,
      options: item.options
    };

    if (player) {
      const response = await getAnswer(room.code, room.runId, game.questionIndex, player.id);
      state.hasAnswered = Boolean(response);
      state.selectedAnswer = response?.selectedAnswer || null;
    }

    if (game.phase === "reveal") {
      state.correctAnswer = item.answer;
      state.wasCorrect = player ? state.selectedAnswer === item.answer : null;
      state.pointsEarned = player ? (await getAnswer(room.code, room.runId, game.questionIndex, player.id))?.points || 0 : null;
    }
  }

  if (game.phase === "finished") {
    state.answerSheet = await Promise.all(room.deck.map(async (item, index) => {
      const response = player ? await getAnswer(room.code, room.runId, index, player.id) : null;
      return {
        question: item.question,
        answer: item.answer,
        selectedAnswer: response?.selectedAnswer || null,
        wasCorrect: player ? response?.selectedAnswer === item.answer : null
      };
    }));
  }

  return state;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  try {
    if (req.method === "POST") {
      const body = getBody(req);
      if (body.action === "create") return send(res, 201, await createRoom(body));

      const code = String(body.code || "").trim().toUpperCase();
      if (!code) fail("A room code is required.");
      const room = await getRoom(code);
      if (!room) fail("Room not found. Check the code and try again.", 404);

      if (body.action === "join") return send(res, 201, await joinRoom(room, body));
      if (body.action === "start") return send(res, 200, await startRoom(req, room));
      if (body.action === "answer") return send(res, 200, await submitAnswer(req, room, body));
      if (body.action === "rematch") return send(res, 200, await rematch(req, room));
      fail("Unknown room action.");
    }

    if (req.method === "GET") {
      const code = String(req.query?.code || "").trim().toUpperCase();
      if (!code) fail("A room code is required.");
      const room = await getRoom(code);
      if (!room) fail("Room not found. Check the link or room code.", 404);
      return send(res, 200, await buildPublicState(req, room));
    }

    res.setHeader("Allow", "GET, POST");
    return send(res, 405, { error: "Method not allowed." });
  } catch (error) {
    if (!error.statusCode || error.statusCode >= 500) console.error(error);
    return send(res, error.statusCode || 500, {
      error: error.statusCode ? error.message : "Something went wrong. Please try again."
    });
  }
}
