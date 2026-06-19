import { Redis } from "@upstash/redis";
import { ROOM_TTL_SECONDS } from "./game.js";

const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const redis = url && token ? new Redis({ url, token }) : null;

const memory = globalThis.__pakBrentMemoryStore || {
  rooms: new Map(),
  players: new Map(),
  playerIds: new Map(),
  answers: new Map()
};
globalThis.__pakBrentMemoryStore = memory;

function roomKey(code) { return `pbt:room:${code}`; }
function playerKey(code, id) { return `pbt:room:${code}:player:${id}`; }
function playersKey(code) { return `pbt:room:${code}:players`; }
function answerKey(code, runId, index, playerId) { return `pbt:room:${code}:run:${runId}:q:${index}:p:${playerId}`; }

function requireConfiguredStore() {
  if (process.env.VERCEL && !redis) {
    const error = new Error("Multiplayer storage is not configured. Add an Upstash Redis integration in Vercel.");
    error.statusCode = 503;
    throw error;
  }
}

export async function getRoom(code) {
  requireConfiguredStore();
  if (redis) return redis.get(roomKey(code));
  return memory.rooms.get(code) || null;
}

export async function setRoom(room) {
  requireConfiguredStore();
  if (redis) {
    await redis.set(roomKey(room.code), room, { ex: ROOM_TTL_SECONDS });
  } else {
    memory.rooms.set(room.code, room);
  }
}

export async function getPlayer(code, id) {
  requireConfiguredStore();
  if (redis) return redis.get(playerKey(code, id));
  return memory.players.get(`${code}:${id}`) || null;
}

export async function setPlayer(code, player) {
  requireConfiguredStore();
  if (redis) {
    await Promise.all([
      redis.set(playerKey(code, player.id), player, { ex: ROOM_TTL_SECONDS }),
      redis.sadd(playersKey(code), player.id),
      redis.expire(playersKey(code), ROOM_TTL_SECONDS)
    ]);
  } else {
    memory.players.set(`${code}:${player.id}`, player);
    const ids = memory.playerIds.get(code) || new Set();
    ids.add(player.id);
    memory.playerIds.set(code, ids);
  }
}

export async function getPlayers(code) {
  requireConfiguredStore();
  if (redis) {
    const ids = await redis.smembers(playersKey(code));
    if (!ids.length) return [];
    const players = await redis.mget(...ids.map((id) => playerKey(code, id)));
    return players.filter(Boolean);
  }
  return [...(memory.playerIds.get(code) || [])]
    .map((id) => memory.players.get(`${code}:${id}`))
    .filter(Boolean);
}

export async function claimAnswer(code, runId, index, playerId, answer) {
  requireConfiguredStore();
  const key = answerKey(code, runId, index, playerId);
  if (redis) {
    const result = await redis.set(key, answer, { nx: true, ex: ROOM_TTL_SECONDS });
    return result === "OK";
  }
  if (memory.answers.has(key)) return false;
  memory.answers.set(key, answer);
  return true;
}

export async function getAnswer(code, runId, index, playerId) {
  requireConfiguredStore();
  const key = answerKey(code, runId, index, playerId);
  if (redis) return redis.get(key);
  return memory.answers.get(key) || null;
}

export async function setAnswer(code, runId, index, playerId, answer) {
  requireConfiguredStore();
  const key = answerKey(code, runId, index, playerId);
  if (redis) {
    await redis.set(key, answer, { ex: ROOM_TTL_SECONDS });
  } else {
    memory.answers.set(key, answer);
  }
}

export async function resetPlayers(code) {
  const players = await getPlayers(code);
  await Promise.all(players.map((player) => setPlayer(code, {
    ...player,
    score: 0,
    streak: 0,
    bestStreak: 0,
    correctAnswers: 0,
    lastPoints: 0,
    lastQuestionIndex: -1
  })));
}

export const storeMode = redis ? "redis" : "memory";
