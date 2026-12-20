// public/js/session/roomSync.js
// Deterministic Room-Code PRNG (FNV-1a + Mulberry32) & BroadcastChannel peer standings
// Ported directly from lantern_lexicon.html: 0 Firestore reads for identical phone rounds!

export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedInt) {
  let a = seedInt >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle(arr, seedKey = null) {
  const copy = [...arr];
  const rng = seedKey ? createRng(hashSeed(String(seedKey))) : Math.random;
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function randomRoomCode() {
  const words = ["MOON", "STAR", "GLOW", "DAWN", "LARK", "SAGE", "MIST", "DOVE", "PINE", "WAVE"];
  return words[Math.floor(Math.random() * words.length)];
}

export class GroupRoomSync {
  constructor(onPeersChanged) {
    this.channel = null;
    this.roomCode = "";
    this.playerId = "p_" + Math.random().toString(36).slice(2, 9);
    this.playerName = "Learner";
    this.peers = new Map();
    this.onPeersChanged = onPeersChanged;
  }

  join(lessonId, roomCode, playerName) {
    this.leave();
    this.roomCode = String(roomCode || "MOON").toUpperCase().slice(0, 6);
    this.playerName = String(playerName || "Learner").slice(0, 18);
    this.peers.clear();
    this.peers.set(this.playerId, { id: this.playerId, name: this.playerName, score: 0, self: true });
    try {
      if ("BroadcastChannel" in window) {
        this.channel = new BroadcastChannel(`studio_${lessonId}_room_${this.roomCode}`);
        this.channel.onmessage = (ev) => {
          const msg = ev.data;
          if (!msg || msg.id === this.playerId) return;
          if (msg.type === "state" || msg.type === "hello") {
            this.peers.set(msg.id, { ...msg.payload, self: false });
            this.onPeersChanged?.(this.getSortedPeers());
            if (msg.type === "hello") this.broadcastState(this.peers.get(this.playerId));
          }
        };
        this.channel.postMessage({ type: "hello", id: this.playerId, payload: this.peers.get(this.playerId) });
      }
    } catch (_) {}
    this.onPeersChanged?.(this.getSortedPeers());
  }

  updateSelf(score) {
    const entry = { id: this.playerId, name: this.playerName, score, self: true };
    this.peers.set(this.playerId, entry);
    this.broadcastState(entry);
    this.onPeersChanged?.(this.getSortedPeers());
  }

  broadcastState(entry) {
    try {
      if (this.channel && entry) {
        this.channel.postMessage({ type: "state", id: this.playerId, payload: { ...entry, self: false } });
      }
    } catch (_) {}
  }

  getSortedPeers() {
    return [...this.peers.values()].sort((a, b) => b.score - a.score);
  }

  leave() {
    try { if (this.channel) { this.channel.close(); this.channel = null; } } catch (_) {}
    this.peers.clear();
  }
}
