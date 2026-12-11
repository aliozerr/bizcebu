// Run with Node >=22.13. Uses the actual TS store, isolated JSON and independent workers.
import assert from "node:assert/strict";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";

const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText, file);
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const { dispatch } = require("../src/lib/store.ts");

function simultaneous(requests) {
  // Release the workers together after both have loaded the backend.
  const gate = new Int32Array(new SharedArrayBuffer(4));
  let ready = 0;
  return Promise.all(requests.map(args => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { args, gate } });
    w.on("error", reject);
    w.on("exit", code => { if (code) reject(new Error("Worker exit " + code)); });
    w.on("message", msg => {
      if (msg === "ready") {
        if (++ready === requests.length) { Atomics.store(gate, 0, 1); Atomics.notify(gate, 0); }
      } else resolve(msg);
    });
  })));
}

if (!isMainThread) {
  parentPort.postMessage("ready");
  Atomics.wait(workerData.gate, 0, 0);
  parentPort.postMessage(await dispatch(...workerData.args));
} else {
  const dir = await mkdtemp(join(tmpdir(), "bizcebu-test-"));
  process.env.BIZCEBU_DEV_STORE_PATH = join(dir, "state.json");
  try {
    const host = randomUUID(), guest = randomUUID(), visitor = randomUUID();
    const settings = { mediaFormat: "both", selectedProviders: ["netflix", "prime"], preferShortRuntime: false };
    const group = Array.from({ length: 4 }, () => randomUUID());
    const avatar = "kopekbaligi";
    const prefix = `@${avatar}|`;
    const longName = "a".repeat(25);
    let groupRoom = (await dispatch("create", group[0], "", {
      ...settings, maxMembers: 4, selectedMood: "imdb_top", avatarId: avatar, nickname: longName
    })).room;
    const expectedName = longName.slice(0, 32 - prefix.length);
    const stored = JSON.parse(readFileSync(process.env.BIZCEBU_DEV_STORE_PATH, "utf8"));
    assert.equal(stored.profiles.find(p => p.guest_id === group[0]).nickname, prefix + expectedName);
    assert.deepEqual([groupRoom.selfAvatarId, groupRoom.selfNickname], [avatar, expectedName]);
    assert.equal(groupRoom.maxMembers, 4);
    assert.equal(groupRoom.matchThreshold, 4);
    assert.ok(groupRoom.deck.some(item => item.tmdbId === 508965));
    assert.ok(groupRoom.deck.every(item => item.moodTags.includes("imdb_top")));
    for (const [i, id] of group.slice(1).entries()) {
      groupRoom = (await dispatch("join", id, groupRoom.code, { nickname: "Guest " + (i + 1), avatarId: "hilal" })).room;
    }
    assert.equal(groupRoom.members.length, 4);
    assert.equal(groupRoom.pairLabel, expectedName + ", Guest 1, Guest 2, Guest 3");
    await assert.rejects(dispatch("join", randomUUID(), groupRoom.code, {}), e => e.status === 409 && e.message === "Salon dolu.");
    for (const [i, id] of group.entries()) {
      const result = await dispatch("swipe", id, groupRoom.code, { decision: "like", mediaId: groupRoom.deck[0].id, roundNumber: 1 });
      if (i < 3) {
        assert.equal(result.matched, null);
        assert.equal(result.room.activeMatch, null);
      } else {
        assert.equal(result.matched.voterCount, 4);
        assert.equal(result.matched.totalMembers, 4);
      }
    }
    const codecHost = randomUUID(), codecGuest = randomUUID();
    const created = (await dispatch("create", codecHost, "", {
      ...settings, deckSize: 32, selectedMood: "bilimkurgu", avatarId: "kedi", nickname: " Ada "
    })).room;
    assert.equal(created.selfNickname, "Ada");
    assert.equal(created.selfAvatarId, "kedi");
    assert.equal(created.deckSize, 32);
    assert.equal(created.selectedMood, "bilimkurgu");
    assert.deepEqual(created.selectedProviders, settings.selectedProviders);
    const paired = (await dispatch("join", codecGuest, created.code, { avatarId: "tilki" })).room;
    assert.equal(paired.selfNickname, null);
    assert.equal(paired.selfAvatarId, "tilki");
    assert.equal(paired.pairLabel, "Ada & Konuk");
    assert.deepEqual(paired.members.map(m => [m.displayName, m.avatarId]), [["Ada", "kedi"], ["Konuk", "tilki"]]);
    const profile = (await dispatch("profile", codecHost)).profile;
    assert.deepEqual(profile.recentSpace.memberAvatars, ["kedi", "tilki"]);
    assert.equal(profile.recentSpace.displayLabel, paired.pairLabel);
    assert.equal(profile.preferredDeckSize, 32);
    assert.deepEqual(profile.selectedProviders, settings.selectedProviders);
    await assert.rejects(dispatch("round", codecHost, created.code, { deckSize: 128 }),
      { status: 409, message: "Diğer üyeler hâlâ seçim yapıyor." });
    const larger = (await dispatch("round", codecHost, created.code, { deckSize: 128, expectedRound: 1, force: true })).room;
    assert.equal(larger.deckSize, 128);
    assert.deepEqual(larger.selectedProviders, settings.selectedProviders);
    const patched = (await dispatch("patch", codecHost, "", { deckSize: 256 })).profile;
    assert.equal(patched.preferredDeckSize, 256);
    assert.deepEqual(patched.selectedProviders, settings.selectedProviders);
    assert.deepEqual([patched.nickname, patched.avatarId], ["Ada", "kedi"]);
    const cleared = (await dispatch("patch", codecHost, "", { nickname: " Ada ", avatarId: null })).profile;
    assert.deepEqual([cleared.nickname, cleared.avatarId], ["Ada", null]);
    const create = async () => (await dispatch("create", host, "", settings)).room;
    const room = await create();
    assert.equal(room.deckSize, 64);
    assert.equal(room.storageMode, "local-dev");
    assert.match(room.code, /^[A-HJ-NP-Z2-9]{6}$/);
    const code = room.code;
    const joined = (await dispatch("join", guest, code, {})).room;
    assert.deepEqual(joined.deck, room.deck);
    const [first, second] = joined.deck;
    const like = { mediaId: first.id, decision: "like", roundNumber: 1 };
    await simultaneous([["swipe", host, code, like], ["swipe", guest, code, like]]);
    const read = async (g = host, c = code) => (await dispatch("read", g, c)).room;
    const match = (await read()).activeMatch;
    assert.ok(match);
    assert.equal(match.id, (await read(guest)).activeMatch.id);
    for (const result of await simultaneous([["swipe", host, code, like], ["swipe", guest, code, like]])) {
      assert.equal(result.matched.id, match.id);
      assert.deepEqual(result.room.mySwipedIds, [first.id]);
    }
    await dispatch("swipe", guest, code, { ...like, undo: true });
    assert.equal((await read()).activeMatch, null);
    const again = (await dispatch("swipe", guest, code, like)).matched;
    await dispatch("shortlist", host, code, { matchId: again.id, shortlisted: true });
    const watched = { mediaId: second.id, roundNumber: 1, decision: "watched" };
    const afterWatched = await dispatch("swipe", host, code, watched);
    assert.deepEqual(afterWatched.room.deck, room.deck);
    assert.deepEqual(afterWatched.room.watchedMediaIds, [second.id]);
    const guestView = await read(guest);
    assert.deepEqual(guestView.deck, room.deck);
    assert.deepEqual(guestView.watchedMediaIds, []);
    await dispatch("swipe", host, code, { ...watched, undo: true });
    assert.deepEqual((await read()).watchedMediaIds, []);
    assert.deepEqual((await read(guest)).deck, room.deck);
    await dispatch("swipe", host, code, watched);
    const roundTwo = (await dispatch("round", host, code, {})).room;
    assert(!roundTwo.deck.some(c => c.id === second.id));
    assert.notEqual(roundTwo.deck[0].id, first.id);
    assert.equal(roundTwo.deck.at(-1).id, first.id);
    assert.deepEqual(roundTwo.deck, (await read(guest)).deck);
    await assert.rejects(dispatch("swipe", guest, code, like), e => e.status === 409);
    const next = await create();
    assert.equal(next.pairSpaceId, null);
    assert(!next.deck.some(c => c.id === second.id));
    assert.notDeepEqual(next.deck, room.deck.filter(c => c.id !== second.id));
    const linked = (await dispatch("join", guest, next.code, {})).room;
    assert.equal(linked.pairSpaceId, joined.pairSpaceId);
    assert.equal(linked.pairHistoryLinkedCount, 1);
    assert.equal(linked.shortlist[0].id, again.id);
    assert.equal((await read(visitor, next.code)).previousMatches.length, 0);
    await assert.rejects(dispatch("join", visitor, next.code, {}), e => e.status === 409);
    assert.equal((await dispatch("profile", guest)).profile.recentSpace.totalSessions, 2);
    console.log("Geçti: eşzamanlı oy, tekrar, yeniden bağlanma, geri al, yeni tur, izlenenler, kısa liste ve yeni odada çift geçmişi.");
  } finally { await rm(dir, { recursive: true, force: true }); }
}
