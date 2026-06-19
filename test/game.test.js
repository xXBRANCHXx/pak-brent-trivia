import test from "node:test";
import assert from "node:assert/strict";
import { QUESTIONS } from "../api/_lib/questions.js";
import { deriveGameState, makeDeck, normalizeTimer, scoreAnswer } from "../api/_lib/game.js";

test("contains all 18 Pak Brent facts", () => {
  assert.equal(QUESTIONS.length, 18);
  const answers = QUESTIONS.map((item) => item.answer);
  [
    "Lucien", "Sour Skittles", "8.5 US / 43 EU", "A movie theatre", "Crowley",
    "Titus 2:11–12", "We Are Soldiers", "Bad drivers", "Any energy drink", "Green",
    "Blond brownies", "Brown / hazel", "1974", "Pizza", "The Goonies",
    "Growing fruit trees", "Spending time with family", "Whatever day date night falls on"
  ].forEach((answer) => assert.ok(answers.includes(answer), `missing ${answer}`));
  QUESTIONS.forEach((item) => {
    assert.equal(item.options.length, 4);
    assert.ok(item.options.includes(item.answer));
  });
});

test("deck contains every question exactly once", () => {
  const deck = makeDeck();
  assert.equal(deck.length, 18);
  assert.equal(new Set(deck.map((item) => item.id)).size, 18);
});

test("timer is constrained to fair room settings", () => {
  assert.equal(normalizeTimer(2), 10);
  assert.equal(normalizeTimer(15), 15);
  assert.equal(normalizeTimer(90), 30);
});

test("synchronized game state moves through countdown, question, reveal, and finish", () => {
  const startedAt = 10_000;
  const room = { status: "running", startedAt, timerSeconds: 10, deck: QUESTIONS.slice(0, 2) };
  assert.equal(deriveGameState(room, 9_000).phase, "countdown");
  assert.equal(deriveGameState(room, 10_000).phase, "question");
  assert.equal(deriveGameState(room, 20_001).phase, "reveal");
  assert.equal(deriveGameState(room, 26_001).questionIndex, 1);
  assert.equal(deriveGameState(room, 42_001).phase, "finished");
});

test("correct answers receive speed and streak points while wrong answers reset streak", () => {
  const fast = scoreAnswer({ correct: true, now: 1_000, questionStartedAt: 0, questionEndsAt: 10_000, streak: 2 });
  const slow = scoreAnswer({ correct: true, now: 9_000, questionStartedAt: 0, questionEndsAt: 10_000, streak: 0 });
  const wrong = scoreAnswer({ correct: false, now: 1_000, questionStartedAt: 0, questionEndsAt: 10_000, streak: 4 });
  assert.ok(fast.points > slow.points);
  assert.equal(fast.nextStreak, 3);
  assert.deepEqual(wrong, { points: 0, nextStreak: 0 });
});
