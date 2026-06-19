import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/rooms.js";
import { getRoom, setRoom } from "../api/_lib/store.js";

function callApi({ method = "GET", query = {}, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const response = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ status: this.statusCode, payload, headers: this.headers }); }
    };
    Promise.resolve(handler({ method, query, body, headers }, response)).catch(reject);
  });
}

test("host and two phones can complete the authoritative room flow", async () => {
  const created = await callApi({
    method: "POST",
    body: { action: "create", hostName: "Family Host", timerSeconds: 10 }
  });
  assert.equal(created.status, 201);
  assert.match(created.payload.code, /^[A-Z2-9]{6}$/);

  const code = created.payload.code;
  const first = await callApi({
    method: "POST",
    body: { action: "join", code, name: "Alex", avatar: "🍕" }
  });
  const second = await callApi({
    method: "POST",
    body: { action: "join", code, name: "Jamie", avatar: "🌳" }
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);

  const lobby = await callApi({ method: "GET", query: { code } });
  assert.equal(lobby.payload.phase, "lobby");
  assert.equal(lobby.payload.players.length, 2);
  assert.ok(lobby.payload.players.every((player) => !player.token));

  const started = await callApi({
    method: "POST",
    headers: { "x-host-token": created.payload.hostToken },
    body: { action: "start", code }
  });
  assert.equal(started.status, 200);

  let room = await getRoom(code);
  room.startedAt = Date.now() - 100;
  await setRoom(room);
  const correctAnswer = room.deck[0].answer;
  const answer = await callApi({
    method: "POST",
    headers: {
      "x-player-id": first.payload.playerId,
      "x-player-token": first.payload.playerToken
    },
    body: { action: "answer", code, questionIndex: 0, answer: correctAnswer }
  });
  assert.deepEqual(answer.payload, { accepted: true, pointsPending: true });
  assert.equal(Object.hasOwn(answer.payload, "correct"), false, "correctness stays hidden while the timer runs");

  const hiddenDuringQuestion = await callApi({
    method: "GET",
    query: { code },
    headers: {
      "x-player-id": first.payload.playerId,
      "x-player-token": first.payload.playerToken
    }
  });
  assert.equal(hiddenDuringQuestion.payload.self.score, 0, "score changes stay hidden until the reveal");

  const duplicate = await callApi({
    method: "POST",
    headers: {
      "x-player-id": first.payload.playerId,
      "x-player-token": first.payload.playerToken
    },
    body: { action: "answer", code, questionIndex: 0, answer: correctAnswer }
  });
  assert.equal(duplicate.status, 409);

  room = await getRoom(code);
  room.startedAt = Date.now() - room.timerSeconds * 1000 - 100;
  await setRoom(room);
  const reveal = await callApi({
    method: "GET",
    query: { code },
    headers: {
      "x-player-id": first.payload.playerId,
      "x-player-token": first.payload.playerToken
    }
  });
  assert.equal(reveal.payload.phase, "reveal");
  assert.equal(reveal.payload.correctAnswer, correctAnswer);
  assert.equal(reveal.payload.wasCorrect, true);
  assert.ok(reveal.payload.pointsEarned >= 1_000);
  assert.equal(reveal.payload.players[0].name, "Alex");

  room = await getRoom(code);
  room.startedAt = Date.now() - (room.timerSeconds * 1000 + 6_000) * room.deck.length - 100;
  await setRoom(room);
  const finished = await callApi({
    method: "GET",
    query: { code },
    headers: {
      "x-player-id": first.payload.playerId,
      "x-player-token": first.payload.playerToken
    }
  });
  assert.equal(finished.payload.phase, "finished");
  assert.equal(finished.payload.answerSheet.length, 18);
  assert.equal(finished.payload.self.rank, 1);
});
