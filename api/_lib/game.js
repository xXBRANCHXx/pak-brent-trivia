import { randomBytes } from "node:crypto";
import { QUESTIONS } from "./questions.js";

export const COUNTDOWN_MS = 3_000;
export const REVEAL_MS = 6_000;
export const ROOM_TTL_SECONDS = 60 * 60 * 24;
export const MIN_TIMER_SECONDS = 10;
export const MAX_TIMER_SECONDS = 30;
export const MAX_PLAYERS = 40;

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString("base64url");
}

export function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const randomIndex = randomBytes(2).readUInt16BE(0) % (index + 1);
    [result[index], result[randomIndex]] = [result[randomIndex], result[index]];
  }
  return result;
}

export function makeDeck() {
  return shuffle(QUESTIONS).map((item) => ({ ...item, options: shuffle(item.options) }));
}

export function normalizeTimer(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 15;
  return Math.min(MAX_TIMER_SECONDS, Math.max(MIN_TIMER_SECONDS, Math.round(parsed)));
}

export function normalizeName(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 24);
}

export function deriveGameState(room, now = Date.now()) {
  if (room.status === "lobby" || !room.startedAt) {
    return { phase: "lobby", questionIndex: -1, secondsLeft: null };
  }

  if (now < room.startedAt) {
    return {
      phase: "countdown",
      questionIndex: 0,
      secondsLeft: Math.max(1, Math.ceil((room.startedAt - now) / 1000))
    };
  }

  const questionMs = room.timerSeconds * 1000;
  const roundMs = questionMs + REVEAL_MS;
  const elapsed = now - room.startedAt;
  const questionIndex = Math.floor(elapsed / roundMs);

  if (questionIndex >= room.deck.length) {
    return { phase: "finished", questionIndex: room.deck.length - 1, secondsLeft: 0 };
  }

  const elapsedInRound = elapsed % roundMs;
  const isQuestion = elapsedInRound < questionMs;
  const boundary = isQuestion ? questionMs : roundMs;
  return {
    phase: isQuestion ? "question" : "reveal",
    questionIndex,
    questionStartedAt: room.startedAt + questionIndex * roundMs,
    questionEndsAt: room.startedAt + questionIndex * roundMs + questionMs,
    phaseEndsAt: room.startedAt + questionIndex * roundMs + boundary,
    secondsLeft: Math.max(0, Math.ceil((boundary - elapsedInRound) / 1000))
  };
}

export function scoreAnswer({ correct, now, questionStartedAt, questionEndsAt, streak }) {
  if (!correct) return { points: 0, nextStreak: 0 };
  const duration = Math.max(1, questionEndsAt - questionStartedAt);
  const remaining = Math.max(0, questionEndsAt - now);
  const speedBonus = Math.round((remaining / duration) * 500);
  const nextStreak = streak + 1;
  const streakBonus = Math.min(nextStreak * 50, 250);
  return { points: 1_000 + speedBonus + streakBonus, nextStreak };
}

export function publicPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    avatar: player.avatar,
    score: player.score,
    streak: player.streak,
    bestStreak: player.bestStreak,
    joinedAt: player.joinedAt
  };
}

export function rankedPlayers(players, game = null) {
  return [...players]
    .map((player) => publicPlayer({
      ...player,
      score: game?.phase === "question" && player.lastQuestionIndex === game.questionIndex
        ? player.score - player.lastPoints
        : player.score
    }))
    .sort((a, b) => b.score - a.score || b.bestStreak - a.bestStreak || a.joinedAt - b.joinedAt)
    .map((player, index) => ({ ...player, rank: index + 1 }));
}
