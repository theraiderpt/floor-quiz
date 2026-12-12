/* End-to-end check: boots the real server, signs in as admin and as host,
   walks the invite lifecycle, checks cross-host isolation and quota
   enforcement, then plays a two-question game with three players and
   verifies scoring, ordering and the CSV export. Run with `npm run smoke`.
   Uses a throwaway database. */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fq-"));
process.env.NODE_ENV = "test";
process.env.PORT = "0";
process.env.HOST = "127.0.0.1";
process.env.SESSION_SECRET = "0".repeat(64);
process.env.DB_PATH = path.join(tmp, "test.db");
process.env.PUBLIC_URL = "http://127.0.0.1";
/* Set (empty) before the server loads so dotenv, which never overrides an
   existing variable, can't pull the real key in from .env: the Giphy check
   below is about the "not configured" path, not a live API call. */
process.env.GIPHY_API_KEY = "";

/* A throwaway SMTP sink, so the mail path is exercised end to end and a real
   SMTP_HOST in .env can never be reached from a test run. */
const { default: net } = await import("node:net");
const mailbox = [];
let sinkFail = false;
const smtpSink = net.createServer(sock => {
  let data = "", body = null;
  sock.write("220 sink\r\n");
  sock.on("data", chunk => {
    data += chunk;
    if (body !== null) {
      body += chunk;
      if (body.endsWith("\r\n.\r\n")) { mailbox.push(body); body = null; data = ""; sock.write("250 ok\r\n"); }
      return;
    }
    for (const line of data.split("\r\n").slice(0, -1)) {
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") sock.write("250 sink\r\n");
      else if (cmd === "MAIL" && sinkFail) sock.write("554 refused\r\n");
      else if (cmd === "DATA") { body = ""; sock.write("354 go\r\n"); }
      else if (cmd === "QUIT") sock.end("221 bye\r\n");
      else sock.write("250 ok\r\n");
    }
    data = "";
  });
});
await new Promise(r => smtpSink.listen(0, "127.0.0.1", r));
process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_PORT = String(smtpSink.address().port);
process.env.SMTP_USER = "";
/* Short, so the finished-game cleanup can be observed without a 2 minute wait. */
process.env.FINISHED_GRACE_MS = "1500";
/* Short, so an abandoned lobby's cancellation can be observed too. */
process.env.HOST_GONE_MS = "1500";

const { server, attempts, rooms, io: serverIo } = await import("../server/index.js");
const { store } = await import("../server/db.js");
const { hashPassword } = await import("../server/auth.js");
const { FLOW } = await import("../server/config.js");
const { io: ioc } = await import("socket.io-client");

/* Smallest possible valid PNG and GIF (1x1 transparent), used to check the
   /api/uploads/image round-trip without needing a real image file on disk. */
const TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const TINY_GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

let failures = 0;
const check = (label, cond, extra = "") => {
  if (cond) console.log("  ok   " + label);
  else { failures++; console.log("  FAIL " + label + (extra ? "  → " + extra : "")); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cookieOf = res => res.headers.get("set-cookie").split(";")[0];

/* once() would be consumed by the first state event of any phase, and lobby
   traffic from joins and disconnects races us. Listen until the predicate
   actually matches, then detach. */
const waitFor = (socket, event, pred, ms = 10000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(event, handler); reject(new Error("timed out waiting for " + event)); }, ms);
    function handler(payload) {
      if (!pred(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });

await new Promise(r => (server.listening ? r() : server.once("listening", r)));
const base = "http://127.0.0.1:" + server.address().port;
console.log("server up on " + base + "\n");

/* ---- seed one admin and one active host directly (test setup, not the
   behavior under test - the invite lifecycle itself gets its own coverage
   below with a second host) ---- */
store.admins.upsert("admin@smoke.test", hashPassword("admin-pass-123"));
const hostA = store.hosts.create("hosta@smoke.test", 400);
store.hosts.setPassword(hostA.id, hashPassword("hosta-pass-123"));

/* ---- admin auth ---- */
const adminBad = await fetch(base + "/api/admin/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "admin@smoke.test", password: "wrong" })
});
check("wrong admin password rejected", adminBad.status === 401, "got " + adminBad.status);

const adminLogin = await fetch(base + "/api/admin/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "admin@smoke.test", password: "admin-pass-123" })
});
check("admin login returns 200", adminLogin.status === 200, "got " + adminLogin.status);
const adminCookie = cookieOf(adminLogin);

const overview = await (await fetch(base + "/api/admin/overview", { headers: { Cookie: adminCookie } })).json();
check("overview reports the seeded host", overview.hosts >= 1, JSON.stringify(overview));
check("question bank was seeded on first boot", overview.bankQuestions >= 20, JSON.stringify(overview));

const seedCategories = await (await fetch(base + "/api/admin/categories", { headers: { Cookie: adminCookie } })).json();
check("three starter categories were seeded", seedCategories.length >= 3, JSON.stringify(seedCategories.map(c => c.name)));
const seedCategoryId = seedCategories[0].id;

/* ---- host A signs in ---- */
const login = await fetch(base + "/api/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "hosta@smoke.test", password: "hosta-pass-123" })
});
check("host login returns 200", login.status === 200, "got " + login.status);
const cookie = cookieOf(login);

const bad = await fetch(base + "/api/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "hosta@smoke.test", password: "wrong" })
});
check("wrong password rejected", bad.status === 401, "got " + bad.status);

const noAuth = await fetch(base + "/api/quizzes");
check("quiz list needs auth", noAuth.status === 401, "got " + noAuth.status);

/* ---- invite lifecycle: admin creates host B, host B completes it ---- */
const created = await (await fetch(base + "/api/admin/hosts", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: adminCookie },
  body: JSON.stringify({ email: "hostb@smoke.test", maxPlayers: 2 })
})).json();
const token = created.inviteLink.split("/invite/")[1];
check("invite link was generated", Boolean(token), JSON.stringify(created));

const inviteCheck = await (await fetch(base + "/api/invite/" + token)).json();
check("invite reports the right email", inviteCheck.valid && inviteCheck.email === "hostb@smoke.test", JSON.stringify(inviteCheck));

const completed = await fetch(base + "/api/invite/" + token + "/complete", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ password: "hostb-pass-123" })
});
check("invite completion succeeds", completed.status === 200, "got " + completed.status);

const loginB = await fetch(base + "/api/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "hostb@smoke.test", password: "hostb-pass-123" })
});
check("newly invited host can log in", loginB.status === 200, "got " + loginB.status);
const cookieB = cookieOf(loginB);

/* ---- cross-host isolation ---- */
const quizA = await (await fetch(base + "/api/quizzes", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({ title: "Host A's quiz", questions: [{ q: "q", t: 10, opts: ["a", "b"], correct: 0 }] })
})).json();
const crossEdit = await fetch(base + "/api/quizzes/" + quizA.id, {
  method: "PUT", headers: { "Content-Type": "application/json", Cookie: cookieB },
  body: JSON.stringify({ title: "hijacked", questions: quizA.questions })
});
check("host B cannot edit host A's quiz", crossEdit.status === 404, "got " + crossEdit.status);

/* ---- category CRUD ---- */
const newCat = await (await fetch(base + "/api/admin/categories", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: adminCookie },
  body: JSON.stringify({ name: "Smoke Category" })
})).json();
const hostCats = await (await fetch(base + "/api/categories", { headers: { Cookie: cookie } })).json();
check("new category visible to hosts", hostCats.some(c => c.id === newCat.id), JSON.stringify(hostCats));
const catDel = await (await fetch(base + "/api/admin/categories/" + newCat.id, { method: "DELETE", headers: { Cookie: adminCookie } })).json();
check("category deleted", catDel.ok === true);

/* ---- bank CRUD ---- */
const bankQ = await (await fetch(base + "/api/admin/bank", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: adminCookie },
  body: JSON.stringify({ categoryId: seedCategoryId, q: "Smoke bank question", t: 15, opts: ["Right", "Wrong"], correct: 0 })
})).json();
const hostBank = await (await fetch(base + "/api/bank?category=" + seedCategoryId, { headers: { Cookie: cookie } })).json();
check("new bank question visible to hosts", hostBank.some(b => b.id === bankQ.id), JSON.stringify(hostBank.map(b => b.id)));
const bankDel = await (await fetch(base + "/api/admin/bank/" + bankQ.id, { method: "DELETE", headers: { Cookie: adminCookie } })).json();
check("bank question deleted", bankDel.ok === true);

/* ---- quota enforcement: host B is capped at 2 players ---- */
const hostBSocket = ioc(base, { extraHeaders: { Cookie: cookieB }, transports: ["websocket"] });
await new Promise(r => hostBSocket.on("connect", r));
const quotaGame = await new Promise(r => hostBSocket.emit("host:create", {
  quiz: { title: "Quota Test", questions: [{ q: "q", t: 10, opts: ["a", "b"], correct: 0 }] }
}, r));
check("quota game opens", /^\d{4}$/.test(quotaGame.pin || ""), JSON.stringify(quotaGame));

const quotaSockets = [];
const joinResults = [];
for (let i = 0; i < 3; i++) {
  const s = ioc(base, { transports: ["websocket"] });
  await new Promise(r => s.on("connect", r));
  quotaSockets.push(s);
  joinResults.push(await new Promise(r => s.emit("player:join", { pin: quotaGame.pin, name: "P" + i }, r)));
}
check("first two players admitted under the cap", joinResults[0].playerId && joinResults[1].playerId, JSON.stringify(joinResults));
check("third player refused once the host's cap is hit", Boolean(joinResults[2].error), JSON.stringify(joinResults[2]));
hostBSocket.emit("host:end");
quotaSockets.forEach(s => s.disconnect());
hostBSocket.disconnect();

/* ---- join modes: "name_email" rejects a join with no/bad email, and a
   valid email survives into results/CSV. The default "name" mode is
   covered below by host A's game, where players join with a name only. ---- */
const hostBSocket2 = ioc(base, { extraHeaders: { Cookie: cookieB }, transports: ["websocket"] });
await new Promise(r => hostBSocket2.on("connect", r));
const formalGame = await new Promise(r => hostBSocket2.emit("host:create", {
  quiz: { title: "Formal Test", joinMode: "name_email", questions: [{ q: "q", t: 10, opts: ["a", "b"], correct: 0 }] }
}, r));
check("formal-mode game opens", /^\d{4}$/.test(formalGame.pin || ""), JSON.stringify(formalGame));

const noEmailSocket = ioc(base, { transports: ["websocket"] });
await new Promise(r => noEmailSocket.on("connect", r));
const noEmailRes = await new Promise(r => noEmailSocket.emit("player:join", { pin: formalGame.pin, name: "NoEmail" }, r));
check("formal mode rejects a join with no email", Boolean(noEmailRes.error), JSON.stringify(noEmailRes));

const badEmailRes = await new Promise(r => noEmailSocket.emit("player:join", { pin: formalGame.pin, name: "BadEmail", email: "not-an-email" }, r));
check("formal mode rejects a join with an invalid email", Boolean(badEmailRes.error), JSON.stringify(badEmailRes));

const formalSocket = ioc(base, { transports: ["websocket"] });
await new Promise(r => formalSocket.on("connect", r));
const formalJoin = await new Promise(r => formalSocket.emit("player:join", { pin: formalGame.pin, name: "Emailed Player", email: "Player@Smoke.Test" }, r));
check("formal mode admits a join with a valid email", Boolean(formalJoin.playerId), JSON.stringify(formalJoin));

const formalFinal = waitFor(hostBSocket2, "final", () => true);
const formalQ = waitFor(formalSocket, "state", s => s.phase === "question");
hostBSocket2.emit("host:start");
await formalQ;
await sleep(120);
await new Promise(r => formalSocket.emit("player:answer", { answer: 0 }, r));
const formalResult = await formalFinal;

const formalCsv = await fetch(base + "/api/sessions/" + formalResult.sessionId + "/csv", { headers: { Cookie: cookieB } });
const formalCsvText = await formalCsv.text();
check("email is lower-cased and persisted into the CSV export",
  formalCsvText.includes("player@smoke.test"), JSON.stringify(formalCsvText));

noEmailSocket.disconnect();
formalSocket.disconnect();
hostBSocket2.disconnect();

/* ---- configurable time between questions ---- */
const hostCSocket = ioc(base, { extraHeaders: { Cookie: cookieB }, transports: ["websocket"] });
await new Promise(r => hostCSocket.on("connect", r));
const gapGame = await new Promise(r => hostCSocket.emit("host:create", {
  quiz: {
    title: "Gap Test",
    gapSeconds: 2,
    questions: [
      { q: "one", t: 6, opts: ["a", "b"], correct: 0 },
      { q: "two", t: 6, opts: ["a", "b"], correct: 0 }
    ]
  }
}, r));
check("gap game opens", /^\d{4}$/.test(gapGame.pin || ""), JSON.stringify(gapGame));

const gapPlayer = ioc(base, { transports: ["websocket"] });
await new Promise(r => gapPlayer.on("connect", r));
await new Promise(r => gapPlayer.emit("player:join", { pin: gapGame.pin, name: "Gapper" }, r));

const gapQ1 = waitFor(gapPlayer, "state", s => s.phase === "question" && s.qIndex === 0);
hostCSocket.emit("host:start");
await gapQ1;
await sleep(100);

const gapScores = waitFor(hostCSocket, "scores", () => true);
await new Promise(r => gapPlayer.emit("player:answer", { answer: 0 }, r));
await gapScores;
const gapT0 = Date.now();

const gapQ2 = waitFor(gapPlayer, "state", s => s.phase === "question" && s.qIndex === 1);
await gapQ2;
const gapElapsed = Date.now() - gapT0;
check("custom gapSeconds shortens the pause between questions",
  gapElapsed >= 1500 && gapElapsed < 4000, "elapsed=" + gapElapsed + "ms");

hostCSocket.emit("host:end");
gapPlayer.disconnect();
hostCSocket.disconnect();

/* ---- image uploads and Giphy search ---- */
const pngUpload = await (await fetch(base + "/api/uploads/image", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({ dataUrl: TINY_PNG })
})).json();
check("PNG upload returns an /uploads/ URL", /^\/uploads\/[\w-]+\.png$/.test(pngUpload.url || ""), JSON.stringify(pngUpload));

const gifUpload = await (await fetch(base + "/api/uploads/image", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({ dataUrl: TINY_GIF })
})).json();
check("GIF upload returns an /uploads/ URL", /^\/uploads\/[\w-]+\.gif$/.test(gifUpload.url || ""), JSON.stringify(gifUpload));

const servedGif = await fetch(base + gifUpload.url);
check("uploaded GIF is served back with the right content type",
  servedGif.status === 200 && servedGif.headers.get("content-type") === "image/gif",
  servedGif.status + " " + servedGif.headers.get("content-type"));

const badUpload = await fetch(base + "/api/uploads/image", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({ dataUrl: "not-a-data-uri" })
});
check("garbage upload is rejected", badUpload.status === 400, "got " + badUpload.status);

const uploadNoAuth = await fetch(base + "/api/uploads/image", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ dataUrl: TINY_PNG })
});
check("upload needs auth", uploadNoAuth.status === 401, "got " + uploadNoAuth.status);

/* No GIPHY_API_KEY in the test env, so this exercises the "not configured"
   path rather than a real Giphy call. */
const giphyNoKey = await fetch(base + "/api/giphy/search?q=cat", { headers: { Cookie: cookie } });
check("Giphy search without an API key fails clearly", giphyNoKey.status === 501, "got " + giphyNoKey.status);
check("Giphy not-configured error carries a translatable code", (await giphyNoKey.json()).code === "giphy_no_key");

/* ---- host socket, host A ---- */
const hostSocket = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => hostSocket.on("connect", r));

const quiz = {
  title: "Smoke Test",
  questions: [
    { q: "Fast one", t: 6, opts: ["Right", "Wrong", "Also wrong", "Nope"], correct: 0, img: pngUpload.url },
    { q: "Second one", t: 6, opts: ["True", "False"], correct: 1 }
  ]
};

const gameCreated = await new Promise(r => hostSocket.emit("host:create", { quiz }, r));
check("lobby opens with a 4-digit PIN", /^\d{4}$/.test(gameCreated.pin || ""), JSON.stringify(gameCreated));
check("QR code generated", typeof gameCreated.qr === "string" && gameCreated.qr.startsWith("data:image"));
const PIN = gameCreated.pin;

/* ---- three players join ---- */
const names = ["Ana", "Kostas", "Marta"];
/* Ana picks a valid avatar, Kostas sends garbage, Marta sends none: the
   server must store something renderable for all three. */
const ANA_AV = { c: 7, s: 3, e: 5, m: 4, h: 2 };
const sentAvatars = [ANA_AV, { c: -1, h: 999, x: 5 }, undefined];
const ZERO_AV = { c: 0, s: 0, e: 0, m: 0, h: 0 };
const sameAv = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lobbyFull = waitFor(hostSocket, "lobby", l => l.count === 3);
const players = [];
for (const [i, name] of names.entries()) {
  const s = ioc(base, { transports: ["websocket"] });
  await new Promise(r => s.on("connect", r));
  const res = await new Promise(r => s.emit("player:join", { pin: PIN, name, avatar: sentAvatars[i] }, r));
  players.push({ socket: s, name, id: res.playerId, avatar: res.avatar, results: [], over: null });
  s.on("result", d => players.find(p => p.socket === s).results.push(d));
  s.on("gameover", d => { players.find(p => p.socket === s).over = d; });
}
check("all three players joined", players.every(p => p.id), JSON.stringify(players.map(p => p.id)));
check("a chosen avatar is echoed in the join ack", sameAv(players[0].avatar, ANA_AV), JSON.stringify(players[0].avatar));
check("a garbage avatar comes back cleaned", sameAv(players[1].avatar, ZERO_AV), JSON.stringify(players[1].avatar));
check("a missing avatar defaults to all zeros", sameAv(players[2].avatar, ZERO_AV), JSON.stringify(players[2].avatar));
const lobbyEv = await lobbyFull;
check("the host lobby list carries each player's avatar",
  lobbyEv.players.every(lp => sameAv(lp.avatar, players.find(p => p.id === lp.id)?.avatar)),
  JSON.stringify(lobbyEv.players));
const { cleanAvatar } = await import("../server/game.js");
check("cleanAvatar tolerates null, strings, arrays and huge or fractional numbers",
  [null, "abc", [1, 2], 42, { c: 1e300, s: 1.5, e: "2", m: NaN, h: 5 }].map(cleanAvatar)
    .every((a, i) => sameAv(a, i === 4 ? { c: 0, s: 0, e: 2, m: 0, h: 5 } : ZERO_AV)));

const dupe = ioc(base, { transports: ["websocket"] });
await new Promise(r => dupe.on("connect", r));
const dupeRes = await new Promise(r => dupe.emit("player:join", { pin: PIN, name: "Ana" }, r));
check("duplicate name is disambiguated", dupeRes.name === "Ana 2", "got " + dupeRes.name);
dupe.disconnect();

const ghost = ioc(base, { transports: ["websocket"] });
await new Promise(r => ghost.on("connect", r));
const ghostRes = await new Promise(r => ghost.emit("player:join", { pin: "0000", name: "X" }, r));
check("joining a dead PIN is refused", Boolean(ghostRes.error), JSON.stringify(ghostRes));
check("a refused join carries a translatable code and the PIN", ghostRes.code === "no_pin" && ghostRes.pin === "0000", JSON.stringify(ghostRes));

/* Malformed emits from any client used to throw out of socket.io and kill
   the process (and every game on it): a null payload skips a destructuring
   default, and a non-function in the ack slot throws on ack?.(). The game
   above must still be alive and answering afterwards. */
ghost.emit("player:join", null);
ghost.emit("player:answer", null);
ghost.emit("host:kick", null);
ghost.emit("player:join", { pin: "0000" }, "not-a-callback");
ghost.emit("host:start", null, 42);
await sleep(150);
const aliveRes = await new Promise(r => ghost.emit("player:join", { pin: "0000", name: "X" }, r));
check("server survives null payloads and non-function acks", aliveRes?.code === "no_pin", JSON.stringify(aliveRes));
const health = await (await fetch(base + "/api/health")).json();
check("the live game is still registered after malformed emits", health.games >= 1, JSON.stringify(health));
ghost.disconnect();

/* ---- question one ---- */
const reveals = [];
hostSocket.on("reveal", d => reveals.push(d));
const scoreEvents = [];
hostSocket.on("scores", d => scoreEvents.push(d));
const finals = [];
hostSocket.on("final", d => finals.push(d));

const hostQ1 = waitFor(hostSocket, "state", s => s.phase === "question");
const q1 = waitFor(players[0].socket, "state", s => s.phase === "question");
hostSocket.emit("host:start");   // deliberately no ack: guards the short-circuit bug
const [hostQ1State, playerQ1State] = await Promise.all([hostQ1, q1]);
await sleep(120);

check("a question's picture reaches the host through the normal state broadcast",
  hostQ1State.question?.img === pngUpload.url, JSON.stringify(hostQ1State.question));
check("a question's picture now reaches player devices too (used to be host-only)",
  playerQ1State.question?.img === pngUpload.url, JSON.stringify(playerQ1State.question));

/* Ana answers correctly and fast, Kostas correctly but slow, Marta wrong. */
await new Promise(r => players[0].socket.emit("player:answer", { answer: 0 }, r));
await sleep(1500);
await new Promise(r => players[1].socket.emit("player:answer", { answer: 0 }, r));
const twice = await new Promise(r => players[0].socket.emit("player:answer", { answer: 1 }, r));
check("double answering is blocked", Boolean(twice.error), JSON.stringify(twice));
await new Promise(r => players[2].socket.emit("player:answer", { answer: 2 }, r));

await sleep(1200);
check("question one revealed", reveals.length === 1, "reveals=" + reveals.length);
check("reveal reports the right answer index", reveals[0]?.correct === 0);
check("answer distribution counted", JSON.stringify(reveals[0]?.counts) === "[2,0,1,0]", JSON.stringify(reveals[0]?.counts));
check("two of three got it right", reveals[0]?.gotItRight === 2);
check("fastest correct answer is called out", reveals[0]?.fastestCorrect?.name === "Ana", JSON.stringify(reveals[0]?.fastestCorrect));

const anaR = players[0].results[0], kosR = players[1].results[0], marR = players[2].results[0];
check("fast correct beats slow correct", anaR.points > kosR.points, anaR.points + " vs " + kosR.points);
check("wrong answer scores zero", marR.points === 0);
check("correct answer never scores below the floor", kosR.points >= 600, String(kosR.points));
check("no correct answer exceeds the ceiling", anaR.points <= 1000 + 300, String(anaR.points));
check("player is told the correct index", marR.correctIndex === 0 && marR.correct === false);
check("leader is ranked first", anaR.rank === 1, "rank " + anaR.rank);

/* ---- standings, then question two ---- */
hostSocket.emit("host:next");    // deliberately no ack
await sleep(300);
check("standings emitted", scoreEvents.length === 1);
check("standings ordered by score", scoreEvents[0]?.board[0]?.name === "Ana", JSON.stringify(scoreEvents[0]?.board.map(p => p.name)));
check("the between-question leaderboard carries avatars", sameAv(scoreEvents[0]?.board[0]?.avatar, ANA_AV), JSON.stringify(scoreEvents[0]?.board[0]));

const q2 = waitFor(players[0].socket, "state", s => s.phase === "question" && s.qIndex === 1);
hostSocket.emit("host:next");
await q2;
await sleep(120);

/* Everyone answers, which should close the question before the timer. */
const t0 = Date.now();
await Promise.all(players.map(p => new Promise(r => p.socket.emit("player:answer", { answer: 1 }, r))));
await sleep(900);
check("all-answered closes the question early", Date.now() - t0 < 3000 && reveals.length === 2,
  "elapsed=" + (Date.now() - t0) + "ms reveals=" + reveals.length);

/* No host:next here on purpose. The reveal-to-final transition should
   happen on its own after FLOW.revealMs, with no click at all. */
await sleep(FLOW.revealMs + 500);
check("game auto-advances to final with no host click", finals.length === 1, "finals=" + finals.length);
const board = finals[0]?.board || [];
check("final board holds every player", board.length === 3, "got " + board.length);
check("board is sorted high to low", board.every((p, i) => i === 0 || board[i - 1].score >= p.score));
check("every player got a gameover event", players.every(p => p.over), JSON.stringify(players.map(p => Boolean(p.over))));
check("ranks are unique and complete",
  new Set(players.map(p => p.over.rank)).size === 3,
  JSON.stringify(players.map(p => p.over.rank)));

/* ---- rank movement and podium (additive result/gameover fields) ---- */
check("question one results have no previous rank", players.every(p => p.results[0].prevRank === null),
  JSON.stringify(players.map(p => p.results[0].prevRank)));
check("question two prevRank is the rank from question one",
  players.every(p => p.results[1].prevRank === p.results[0].rank),
  JSON.stringify(players.map(p => [p.results[0].rank, p.results[1].prevRank])));
const q2ByRank = players.map(p => p.results[1]).sort((x, y) => x.rank - y.rank);
check("the leader has no gap to close", q2ByRank[0].gapToNext === null, String(q2ByRank[0].gapToNext));
check("gapToNext is the score of the player above minus your own, never negative",
  q2ByRank.every((r, i) => i === 0 || (r.gapToNext === q2ByRank[i - 1].score - r.score && r.gapToNext >= 0)),
  JSON.stringify(q2ByRank.map(r => [r.rank, r.score, r.gapToNext])));
const top3 = players[0].over.top3;
check("gameover carries the top three in board order",
  top3?.length === 3 && top3.every((t, i) => t.name === board[i].name && t.score === board[i].score),
  JSON.stringify(top3));
check("gameover top3 entries carry avatars",
  top3?.every(t => sameAv(t.avatar, players.find(p => p.name === t.name)?.avatar)), JSON.stringify(top3));
check("the final board carries avatars",
  board.every(b => sameAv(b.avatar, players.find(p => p.id === b.id)?.avatar)), JSON.stringify(board.map(b => b.avatar)));

/* ---- results persisted ---- */
const sessionId = finals[0].sessionId;
const csv = await fetch(base + "/api/sessions/" + sessionId + "/csv", { headers: { Cookie: cookie } });
const text = await csv.text();
await new Promise(r => setTimeout(r, 500));
const resultsMail = mailbox.find(m => m.includes("Subject: Results:") && m.includes("hosta@smoke.test"));
check("a finished game emails the host a summary", Boolean(resultsMail), "mailbox " + mailbox.length);
check("the results email carries the CSV attachment", Boolean(resultsMail) && /filename=.*\.csv/.test(resultsMail) && resultsMail.includes("Content-Type: text/csv"));
check("CSV export returns 200", csv.status === 200, "got " + csv.status);
check("CSV has a header and three rows", text.trim().split("\r\n").length === 4, JSON.stringify(text.slice(0, 120)));
check("CSV names the winner first", text.split("\r\n")[1].includes(board[0].name), text.split("\r\n")[1]);

const csvRows = text.trim().split("\r\n");
check("CSV header lists each question", csvRows[0].includes('"Q1: Fast one"') && csvRows[0].includes('"Q2: Second one"'), csvRows[0]);
const rowFor = name => csvRows.slice(1).find(r => r.split(",")[1] === `"${name}"`);
const perQ = row => row.split(",").slice(6).join(",");
check("CSV marks Ana right on both questions", perQ(rowFor("Ana")) === '"Right","Right"', rowFor("Ana"));
check("CSV marks Kostas right on both questions", perQ(rowFor("Kostas")) === '"Right","Right"', rowFor("Kostas"));
check("CSV marks Marta wrong then right", perQ(rowFor("Marta")) === '"Wrong","Right"', rowFor("Marta"));

const csvFr = await (await fetch(base + "/api/sessions/" + sessionId + "/csv?lang=fr", { headers: { Cookie: cookie } })).text();
/* The export opens with a UTF-8 BOM (so Excel reads accents right); strip it before matching. */
const csvFrRows = csvFr.replace(/^\uFEFF/, "").trim().split("\r\n");
check("CSV headers follow ?lang", csvFrRows[0].startsWith('"Rang","Nom"') && csvFrRows[0].includes('"Q1: Fast one"'), csvFrRows[0]);
check("CSV outcome cells follow ?lang", csvFrRows.slice(1).some(r => r.endsWith('"Faux","Juste"')), csvFr);
const csvBogus = await (await fetch(base + "/api/sessions/" + sessionId + "/csv?lang=xx", { headers: { Cookie: cookie } })).text();
check("an unknown CSV language falls back to English", csvBogus.replace(/^\uFEFF/, "").startsWith('"Rank"'), csvBogus.slice(0, 40));

const history = await (await fetch(base + "/api/sessions", { headers: { Cookie: cookie } })).json();
check("session appears in history", history.some(s => s.id === sessionId));

/* ---- dashboard stats ---- */
const statsOverview = await (await fetch(base + "/api/stats/overview", { headers: { Cookie: cookie } })).json();
check("stats overview counts this host's one completed game", statsOverview.games === 1, JSON.stringify(statsOverview));
check("stats overview sums players across the game", statsOverview.totalPlayers === 3, JSON.stringify(statsOverview));
check("stats overview counts this host's one saved quiz", statsOverview.quizzes === 1, JSON.stringify(statsOverview));

const statsByQuiz = await (await fetch(base + "/api/stats/quizzes", { headers: { Cookie: cookie } })).json();
const adhoc = statsByQuiz.find(q => q.quizId === null);
check("an ad-hoc (unsaved) quiz still gets its own bucket in the per-quiz stats", Boolean(adhoc), JSON.stringify(statsByQuiz));
check("per-quiz stats title falls back to the session title", adhoc?.title === "Smoke Test", JSON.stringify(adhoc));
check("per-quiz stats count the one game played", adhoc?.games === 1, JSON.stringify(adhoc));
check("per-quiz totalPlayers isn't inflated by the results-join fan-out (3, not 3x results rows)", adhoc?.totalPlayers === 3, JSON.stringify(adhoc));
check("per-quiz accuracy blends both questions (5 of 6 correct)", adhoc?.accuracy === 83, JSON.stringify(adhoc));
check("groupKey for an ad-hoc quiz is derived from its title", adhoc?.groupKey === "t:Smoke Test", JSON.stringify(adhoc));

const groupKey = encodeURIComponent(adhoc.groupKey);

const oneQuiz = await (await fetch(base + "/api/stats/quizzes/" + groupKey, { headers: { Cookie: cookie } })).json();
check("single-quiz stats endpoint matches the list entry", oneQuiz?.games === adhoc.games && oneQuiz?.totalPlayers === adhoc.totalPlayers, JSON.stringify({ oneQuiz, adhoc }));

const missingQuiz = await fetch(base + "/api/stats/quizzes/" + encodeURIComponent("t:Nonexistent"), { headers: { Cookie: cookie } });
const missingQuizBody = await missingQuiz.json();
check("single-quiz stats endpoint returns null for an unknown bucket", missingQuiz.status === 200 && missingQuizBody === null, JSON.stringify(missingQuizBody));

const badKey = await fetch(base + "/api/stats/quizzes/not-a-number/sessions", { headers: { Cookie: cookie } });
check("a malformed group key is rejected", badKey.status === 400, "got " + badKey.status);

const quizSessions = await (await fetch(base + "/api/stats/quizzes/" + groupKey + "/sessions", { headers: { Cookie: cookie } })).json();
check("drilling into the quiz lists its one session", quizSessions.length === 1 && quizSessions[0].id === sessionId, JSON.stringify(quizSessions));

const quizQuestions = await (await fetch(base + "/api/stats/quizzes/" + groupKey + "/questions", { headers: { Cookie: cookie } })).json();
const q1Stats = quizQuestions.find(q => q.q === "Fast one");
const q2Stats = quizQuestions.find(q => q.q === "Second one");
check("question breakdown finds both questions", Boolean(q1Stats) && Boolean(q2Stats), JSON.stringify(quizQuestions));
check("hardest question reflects Marta's miss", q1Stats?.right === 2 && q1Stats?.wrong === 1 && q1Stats?.accuracy === 67, JSON.stringify(q1Stats));
check("easy question shows everyone right", q2Stats?.right === 3 && q2Stats?.accuracy === 100, JSON.stringify(q2Stats));

const otherHostSessions = await (await fetch(base + "/api/stats/quizzes/" + groupKey + "/sessions", { headers: { Cookie: cookieB } })).json();
check("dashboard stats are scoped per host, not shared", otherHostSessions.every(s => s.id !== sessionId), JSON.stringify(otherHostSessions));

const statsNoAuth = await fetch(base + "/api/stats/overview");
check("dashboard stats require a signed-in host", statsNoAuth.status === 401, "got " + statsNoAuth.status);

/* ---- dashboard stats: a second, differently-titled ad-hoc quiz must not
   get merged into the first one just because both have quiz_id NULL ---- */
const hostSocket2 = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => hostSocket2.on("connect", r));
const secondAdhocQuiz = { title: "Second Ad-hoc", questions: [{ q: "Only one", t: 6, opts: ["Right", "Wrong"], correct: 0 }] };
const secondGame = await new Promise(r => hostSocket2.emit("host:create", { quiz: secondAdhocQuiz }, r));
const soloPlayer = ioc(base, { transports: ["websocket"] });
await new Promise(r => soloPlayer.on("connect", r));
await new Promise(r => soloPlayer.emit("player:join", { pin: secondGame.pin, name: "Solo" }, r));
const secondFinal = waitFor(hostSocket2, "final", () => true);
const secondQ = waitFor(soloPlayer, "state", s => s.phase === "question");
hostSocket2.emit("host:start");
await secondQ;
await sleep(120);
await new Promise(r => soloPlayer.emit("player:answer", { answer: 0 }, r));
await sleep(600);
await secondFinal;
await sleep(FLOW.revealMs + 500);
soloPlayer.disconnect();
hostSocket2.disconnect();

const statsByQuizAfter = await (await fetch(base + "/api/stats/quizzes", { headers: { Cookie: cookie } })).json();
const nullBuckets = statsByQuizAfter.filter(q => q.quizId === null);
check("two differently-titled ad-hoc quizzes get separate dashboard buckets", nullBuckets.length === 2, JSON.stringify(nullBuckets));
const secondBucket = nullBuckets.find(q => q.title === "Second Ad-hoc");
check("the new ad-hoc quiz's own bucket has its own game count", secondBucket?.games === 1, JSON.stringify(secondBucket));
const firstBucketAfter = nullBuckets.find(q => q.title === "Smoke Test");
check("the original ad-hoc quiz's game count is unaffected by the second one",
  firstBucketAfter?.games === 1 && firstBucketAfter?.totalPlayers === 3, JSON.stringify(firstBucketAfter));

/* ---- dashboard stats: an abandoned (never-ended) session must not leak
   its title or timestamp into a bucket it doesn't actually count toward ---- */
store.sessions.open("9999", null, "Smoke Test", hostA.id);
const statsAfterAbandoned = await (await fetch(base + "/api/stats/quizzes", { headers: { Cookie: cookie } })).json();
const bucketAfterAbandoned = statsAfterAbandoned.find(q => q.quizId === null && q.title === "Smoke Test");
check("an abandoned, never-finished session doesn't count toward games played", bucketAfterAbandoned?.games === 1, JSON.stringify(bucketAfterAbandoned));
check("an abandoned session's timestamp doesn't leak in as the bucket's last-played date",
  bucketAfterAbandoned?.lastPlayed === firstBucketAfter?.lastPlayed, JSON.stringify({ bucketAfterAbandoned, firstBucketAfter }));

/* ---- new question types: multi-select, unscored text, numeric guess,
   and per-player shuffled answer order ---- */
const hostSocket3 = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => hostSocket3.on("connect", r));

const typesReveals = [];
hostSocket3.on("reveal", d => typesReveals.push(d));
const hostQ0States = [];
hostSocket3.on("state", s => { if (s.phase === "question" && s.qIndex === 0) hostQ0States.push(s); });

const typesGame = await new Promise(r => hostSocket3.emit("host:create", {
  quiz: {
    title: "Types Test",
    questions: [
      { type: "single", q: "Single", t: 8, opts: ["A", "B", "C", "D"], correct: 1, shuffle: true },
      { type: "multi", q: "Multi", t: 8, opts: ["A", "B", "C", "D"], correct: [0, 2] },
      { type: "text", q: "Text", t: 8 },
      { type: "numeric", q: "Numeric", t: 8, target: 50, tolerance: 5 }
    ]
  }
}, r));
check("types game opens", /^\d{4}$/.test(typesGame.pin || ""), JSON.stringify(typesGame));

const typer = ioc(base, { transports: ["websocket"] });
await new Promise(r => typer.on("connect", r));
const typerResults = [];
typer.on("result", d => typerResults.push(d));

const offer = ioc(base, { transports: ["websocket"] });
await new Promise(r => offer.on("connect", r));
const offerResults = [];
offer.on("result", d => offerResults.push(d));

await new Promise(r => typer.emit("player:join", { pin: typesGame.pin, name: "Typer" }, r));
await new Promise(r => offer.emit("player:join", { pin: typesGame.pin, name: "Off" }, r));

/* Q0: single, shuffled. Each player's own view is shuffled independently,
   so both look up where the correct option ("B", canonical index 1) landed
   for them rather than assuming a fixed position. */
const typerQ0 = waitFor(typer, "state", s => s.phase === "question" && s.qIndex === 0);
const offerQ0 = waitFor(offer, "state", s => s.phase === "question" && s.qIndex === 0);
hostSocket3.emit("host:start");
const [typerState0, offerState0] = await Promise.all([typerQ0, offerQ0]);
check("shuffled question tells the player it's shuffled", typerState0.question.shuffle === true, JSON.stringify(typerState0.question));
await sleep(150);
check("host's own view stays in canonical (unshuffled) order",
  JSON.stringify(hostQ0States[0]?.question.opts) === JSON.stringify(["A", "B", "C", "D"]),
  JSON.stringify(hostQ0States[0]?.question));

const typerPos0 = typerState0.question.opts.indexOf("B");
const offerPos0 = offerState0.question.opts.indexOf("C"); // deliberately wrong
await new Promise(r => typer.emit("player:answer", { answer: typerPos0 }, r));
await new Promise(r => offer.emit("player:answer", { answer: offerPos0 }, r));
await sleep(900);
check("shuffled single-choice still scores against the canonical correct answer",
  typerResults[0]?.correct === true && offerResults[0]?.correct === false,
  JSON.stringify([typerResults[0], offerResults[0]]));

/* Q1: multi-select, all-or-nothing. */
hostSocket3.emit("host:next"); await sleep(150);   // reveal -> scores
const typerQ1 = waitFor(typer, "state", s => s.phase === "question" && s.qIndex === 1);
hostSocket3.emit("host:next");                      // scores -> ask(1)
await typerQ1;
await sleep(100);
await new Promise(r => typer.emit("player:answer", { answer: [0, 2] }, r));  // exact set: correct
await new Promise(r => offer.emit("player:answer", { answer: [0] }, r));     // partial: wrong
await sleep(900);
check("multi-select exact correct set scores correct", typerResults[1]?.correct === true, JSON.stringify(typerResults[1]));
check("multi-select partial pick scores wrong, not partial credit", offerResults[1]?.correct === false, JSON.stringify(offerResults[1]));
check("multi reveal reports counts per option and the correct set",
  typesReveals[1]?.type === "multi" && JSON.stringify(typesReveals[1]?.correct) === "[0,2]" && typesReveals[1]?.counts?.length === 4,
  JSON.stringify(typesReveals[1]));

/* Q2: unscored text - collected, never scored. */
hostSocket3.emit("host:next"); await sleep(150);
const typerQ2 = waitFor(typer, "state", s => s.phase === "question" && s.qIndex === 2);
hostSocket3.emit("host:next");
await typerQ2;
await sleep(100);
await new Promise(r => typer.emit("player:answer", { answer: "typer text" }, r));
await new Promise(r => offer.emit("player:answer", { answer: "off text" }, r));
await sleep(900);
check("unscored text answer reports correct: null and no points",
  typerResults[2]?.correct === null && typerResults[2]?.points === 0, JSON.stringify(typerResults[2]));
check("text reveal collects every response for the host to read",
  typesReveals[2]?.type === "text" && typesReveals[2]?.responses?.length === 2,
  JSON.stringify(typesReveals[2]));

/* Q3: numeric guess, within/outside tolerance. */
hostSocket3.emit("host:next"); await sleep(150);
const typerQ3 = waitFor(typer, "state", s => s.phase === "question" && s.qIndex === 3);
hostSocket3.emit("host:next");
await typerQ3;
await sleep(100);
await new Promise(r => typer.emit("player:answer", { answer: 52 }, r));   // within tolerance (target 50 +/-5)
await new Promise(r => offer.emit("player:answer", { answer: 100 }, r)); // outside
await sleep(900);
check("numeric guess within tolerance scores correct", typerResults[3]?.correct === true, JSON.stringify(typerResults[3]));
check("numeric guess outside tolerance scores wrong", offerResults[3]?.correct === false, JSON.stringify(offerResults[3]));
check("numeric reveal sorts guesses by closeness to the target",
  typesReveals[3]?.type === "numeric" && typesReveals[3]?.guesses?.[0]?.name === "Typer",
  JSON.stringify(typesReveals[3]));

const typesFinal = waitFor(hostSocket3, "final", () => true);
hostSocket3.emit("host:next");   // last question's reveal -> end()
const typesFinalPayload = await typesFinal;

const typesCsv = await fetch(base + "/api/sessions/" + typesFinalPayload.sessionId + "/csv", { headers: { Cookie: cookie } });
const typesCsvText = await typesCsv.text();
const typesRows = typesCsvText.trim().split("\r\n");
check("CSV header lists all four question types",
  typesRows[0].includes('"Q1: Single"') && typesRows[0].includes('"Q2: Multi"') &&
  typesRows[0].includes('"Q3: Text"') && typesRows[0].includes('"Q4: Numeric"'),
  typesRows[0]);
const typesRowFor = name => typesRows.slice(1).find(r => r.split(",")[1] === `"${name}"`);
const typesPerQ = row => row.split(",").slice(6).join(",");
check("CSV logs Typer right on every scored question plus their literal text answer",
  typesPerQ(typesRowFor("Typer")) === '"Right","Right","typer text","Right"', typesRowFor("Typer"));
check("CSV logs Off wrong on every scored question plus their literal text answer",
  typesPerQ(typesRowFor("Off")) === '"Wrong","Wrong","off text","Wrong"', typesRowFor("Off"));

/* ---- delivery mode: a quiz saved as 'selfpaced' mints a share token and
   can't be opened as a live lobby ---- */
const spQuiz = await (await fetch(base + "/api/quizzes", {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({
    title: "Self-Paced Test",
    deliveryMode: "selfpaced",
    questions: [
      { type: "single", q: "SP single", t: 20, opts: ["A", "B"], correct: 0 },
      { type: "multi", q: "SP multi", t: 20, opts: ["A", "B", "C"], correct: [0, 1] },
      { type: "text", q: "SP text", t: 20 },
      { type: "numeric", q: "SP numeric", t: 20, target: 7, tolerance: 1 }
    ]
  })
})).json();
check("a self-paced quiz gets a share token when saved", typeof spQuiz.shareToken === "string" && spQuiz.shareToken.length > 10, JSON.stringify(spQuiz));
check("delivery mode round-trips as selfpaced", spQuiz.deliveryMode === "selfpaced", JSON.stringify(spQuiz));

/* ---- projector theme: defaults to light, only exactly "dark" sticks ---- */
const themeReq = (method, path, body) => fetch(base + path, {
  method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body)
}).then(r => r.json());
const themeQs = [{ type: "single", q: "T", t: 20, opts: ["A", "B"], correct: 0 }];
const themeDefault = await themeReq("POST", "/api/quizzes", { title: "Theme default", questions: themeQs });
check("a quiz without theme defaults to light", themeDefault.theme === "light", JSON.stringify(themeDefault));
const themeDark = await themeReq("POST", "/api/quizzes", { title: "Theme dark", theme: "dark", questions: themeQs });
const themeDarkGot = (await (await fetch(base + "/api/quizzes", { headers: { Cookie: cookie } })).json()).find(x => x.id === themeDark.id);
check("theme dark round-trips through create and GET", themeDark.theme === "dark" && themeDarkGot.theme === "dark", JSON.stringify(themeDarkGot));
const themeUpd = await themeReq("PUT", "/api/quizzes/" + themeDefault.id, { title: "Theme default", theme: "dark", questions: themeQs });
check("theme round-trips through PUT", themeUpd.theme === "dark", JSON.stringify(themeUpd));
const themeBad = await themeReq("POST", "/api/quizzes", { title: "Theme bad", theme: "purple", questions: themeQs });
check("an unknown theme is stored as light", themeBad.theme === "light", JSON.stringify(themeBad));

const liveAttempt = await new Promise(r => hostSocket3.emit("host:create", { quiz: spQuiz, quizId: spQuiz.id }, r));
check("a self-paced quiz refuses to open as a live lobby", Boolean(liveAttempt.error), JSON.stringify(liveAttempt));

const spMeta = await (await fetch(base + "/api/selfpaced/" + spQuiz.shareToken)).json();
check("self-paced metadata is public (no auth) and reports the right total", spMeta.title === "Self-Paced Test" && spMeta.total === 4, JSON.stringify(spMeta));

const badToken = await fetch(base + "/api/selfpaced/not-a-real-token");
check("an unknown self-paced token 404s", badToken.status === 404, "got " + badToken.status);

const spStart = await (await fetch(base + "/api/selfpaced/" + spQuiz.shareToken + "/start", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "Self Pacer" })
})).json();
check("starting a self-paced attempt returns the first question with no answer key",
  Boolean(spStart.attemptId) && spStart.question?.q === "SP single" && spStart.question.correct === undefined,
  JSON.stringify(spStart));

const spAnswer = answer => fetch(base + "/api/selfpaced/attempts/" + spStart.attemptId + "/answer", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer })
}).then(r => r.json());

const spR1 = await spAnswer(0); // single correct
check("self-paced single answer scores flat BASE points, no speed bonus", spR1.correct === true && spR1.points === 600, JSON.stringify(spR1));
const spR2 = await spAnswer([0, 1]); // multi correct
check("self-paced multi answer scores correct", spR2.correct === true, JSON.stringify(spR2));
const spR3 = await spAnswer("hello from self-paced"); // text unscored
check("self-paced text answer is unscored", spR3.correct === null && spR3.points === 0, JSON.stringify(spR3));
const spR4 = await spAnswer(8); // numeric within tolerance (target 7 +/-1)
check("self-paced attempt finishes after the last question and reports done", spR4.done === true && spR4.next === null, JSON.stringify(spR4));
check("self-paced running score reflects three correct answers", spR4.score === 1800 && spR4.correctCount === 3, JSON.stringify(spR4));

const spSessions = await (await fetch(base + "/api/stats/quizzes/" + spQuiz.id + "/sessions", { headers: { Cookie: cookie } })).json();
check("the finished self-paced attempt lands in the quiz's own dashboard bucket", spSessions.length === 1, JSON.stringify(spSessions));

const spSessionDetail = await (await fetch(base + "/api/sessions/" + spSessions[0].id, { headers: { Cookie: cookie } })).json();
check("the persisted self-paced session is tagged with mode 'selfpaced'", spSessionDetail.mode === "selfpaced", JSON.stringify(spSessionDetail));
check("the self-paced result carries the player's name and score",
  spSessionDetail.results[0]?.name === "Self Pacer" && spSessionDetail.results[0]?.score === 1800, JSON.stringify(spSessionDetail.results));

const spAnswerAfterDone = await spAnswer(0);
check("answering after an attempt is finished is rejected", Boolean(spAnswerAfterDone.error), JSON.stringify(spAnswerAfterDone));

/* ---- self-paced stale-answer guard: a retried submission tagged with a
   qIndex the attempt has already moved past must be rejected, not
   silently scored against whatever question came next (a real bug this
   session, since self-paced advances the instant one valid answer lands,
   unlike the live game where a question stays open until the host moves
   on) ---- */
const staleStart = await (await fetch(base + "/api/selfpaced/" + spQuiz.shareToken + "/start", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "Stale Tester" })
})).json();
const staleAnswer = (answer, qIndex) => fetch(base + "/api/selfpaced/attempts/" + staleStart.attemptId + "/answer", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer, qIndex })
}).then(r => r.json());

const staleFirst = await staleAnswer(0, staleStart.question.qIndex);
check("a correctly-tagged qIndex is accepted", staleFirst.correct === true, JSON.stringify(staleFirst));
const staleRetry = await staleAnswer(0, staleStart.question.qIndex);
check("a retried answer tagged with a stale qIndex is rejected, not scored against the next question",
  Boolean(staleRetry.error), JSON.stringify(staleRetry));

/* ---- self-paced sweeper: mirrors the live game's own "keeps history
   clean" rule (store.sessions.close in server/db.js) - an attempt that
   never engaged at all shouldn't land in history just because it timed
   out, but one that answered at least a single question before being
   abandoned should be persisted as-is. ---- */
const ghostStart = await (await fetch(base + "/api/selfpaced/" + spQuiz.shareToken + "/start", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "Ghost" })
})).json();
const ghostAttempt = attempts.get(ghostStart.attemptId);
ghostAttempt.touchedAt = Date.now() - 4 * 60 * 60 * 1000; // past the 3h cutoff, never answered anything

const halfStart = await (await fetch(base + "/api/selfpaced/" + spQuiz.shareToken + "/start", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "HalfDone" })
})).json();
await fetch(base + "/api/selfpaced/attempts/" + halfStart.attemptId + "/answer", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ answer: 0, qIndex: halfStart.question.qIndex })
});
const halfAttempt = attempts.get(halfStart.attemptId);
halfAttempt.touchedAt = Date.now() - 4 * 60 * 60 * 1000;

attempts.sweep();

check("a zero-engagement abandoned attempt never opens a session row at all",
  ghostAttempt.sessionId === null && !attempts.get(ghostStart.attemptId), String(ghostAttempt.sessionId));
const halfSession = store.sessions.get(halfAttempt.sessionId, hostA.id);
check("an abandoned attempt that answered at least one question is persisted by the sweep",
  halfSession.ended_at !== null && halfSession.results[0]?.answered === 1, JSON.stringify(halfSession));

typer.disconnect();
offer.disconnect();
hostSocket3.disconnect();

/* ---- shuffle x multi-select together: translateAnswer()'s multi branch
   (mapping a whole array of shown positions through optOrder) is only
   exercised by this combination - single+shuffle and multi+no-shuffle
   above don't reach it. ---- */
const hostSocket4 = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => hostSocket4.on("connect", r));
const shuffleMultiGame = await new Promise(r => hostSocket4.emit("host:create", {
  quiz: { title: "Shuffle Multi Test", questions: [
    { type: "multi", q: "Pick even", t: 10, opts: ["1", "2", "3", "4"], correct: [1, 3], shuffle: true }
  ] }
}, r));
const smPlayer = ioc(base, { transports: ["websocket"] });
await new Promise(r => smPlayer.on("connect", r));
const smQ = waitFor(smPlayer, "state", s => s.phase === "question");
const smResultP = waitFor(smPlayer, "result", () => true);
await new Promise(r => smPlayer.emit("player:join", { pin: shuffleMultiGame.pin, name: "Shuffler" }, r));
hostSocket4.emit("host:start");
const smState = await smQ;
const shownPositions = ["2", "4"].map(v => smState.question.opts.indexOf(v));
await new Promise(r => smPlayer.emit("player:answer", { answer: shownPositions }, r));
const smResult = await smResultP;
check("shuffled multi-select still scores against the canonical correct set",
  smResult.correct === true && JSON.stringify(smResult.yourTexts.slice().sort()) === '["2","4"]',
  JSON.stringify(smResult));
smPlayer.disconnect();

/* ---- a one-player game has a one-entry podium ---- */
const hostSolo = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => hostSolo.on("connect", r));
const soloGame = await new Promise(r => hostSolo.emit("host:create", {
  quiz: { title: "Solo Podium", questions: [{ q: "One", t: 6, opts: ["a", "b"], correct: 0 }] }
}, r));
const soloP = ioc(base, { transports: ["websocket"] });
await new Promise(r => soloP.on("connect", r));
const soloQ = waitFor(soloP, "state", s => s.phase === "question");
const soloOver = waitFor(soloP, "gameover", () => true, 15000);
await new Promise(r => soloP.emit("player:join", { pin: soloGame.pin, name: "Solo" }, r));
hostSolo.emit("host:start");
await soloQ;
await new Promise(r => soloP.emit("player:answer", { answer: 0 }, r));
const soloEnd = await soloOver;
check("a one-player game sends a one-entry top3", soloEnd.top3?.length === 1 && soloEnd.top3[0].name === "Solo",
  JSON.stringify(soloEnd.top3));
soloP.disconnect();
hostSolo.disconnect();
hostSocket4.disconnect();

/* ---- host resume, kicks, rejoin lock-in, finished-game cleanup, CSV
   formula guard ---- */
const joinAs = async (pin, name, playerId, avatar) => {
  const sock = ioc(base, { transports: ["websocket"] });
  await new Promise(r => sock.on("connect", r));
  const res = await new Promise(r => sock.emit("player:join", { pin, name, playerId, avatar }, r));
  return { sock, res };
};
const rHost = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => rHost.on("connect", r));
const rQuiz = { title: "Resume Test", theme: "dark", questions: [
  { q: "R1", t: 30, opts: ["a", "b"], correct: 0 },
  { q: "R2", t: 30, opts: ["a", "b"], correct: 1 }
] };
const rGame = await new Promise(r => rHost.emit("host:create", { quiz: rQuiz }, r));
const formula = await joinAs(rGame.pin, "=SUM(A1:A9)", undefined, ANA_AV);
const waiter = await joinAs(rGame.pin, "Waiter");
const doomed = await joinAs(rGame.pin, "Doomed");

await new Promise(r => rHost.emit("host:kick", { playerId: doomed.res.playerId }, r));
const roomIds = (await serverIo.in("g:" + rGame.pin).fetchSockets()).map(x => x.id);
check("a kicked player's socket leaves the game room", !roomIds.includes(doomed.sock.id) && roomIds.includes(waiter.sock.id), JSON.stringify(roomIds));
const kickedAnswer = await new Promise(r => doomed.sock.emit("player:answer", { answer: 0 }, r));
check("a kicked socket can no longer act as a player", kickedAnswer.code === "not_in_game", JSON.stringify(kickedAnswer));

/* A kicked phone cannot come back under another name: same device id is refused, a different phone is not. */
const banJoin = async (name, device) => {
  const sock = ioc(base, { transports: ["websocket"] });
  await new Promise(r => sock.on("connect", r));
  const res = await new Promise(r => sock.emit("player:join", { pin: rGame.pin, name, device }, r));
  return { sock, res };
};
const pest = await banJoin("Pest", "dev-pest-0001");
await new Promise(r => rHost.emit("host:kick", { playerId: pest.res.playerId }, r));
const pestBack = await banJoin("Totally Not Pest", "dev-pest-0001");
check("a kicked phone cannot rejoin the same game under a new name", pestBack.res.code === "kicked", JSON.stringify(pestBack.res));
const neighbour = await banJoin("Neighbour", "dev-other-0002");
check("another phone can still join after a kick", Boolean(neighbour.res.playerId), JSON.stringify(neighbour.res));
await new Promise(r => rHost.emit("host:kick", { playerId: neighbour.res.playerId }, r));
[pest, pestBack, neighbour].forEach(x => x.sock.disconnect());

const rQ1 = waitFor(formula.sock, "state", st => st.phase === "question");
rHost.emit("host:start");
await rQ1;
await new Promise(r => formula.sock.emit("player:answer", { answer: 0 }, r));
/* Same player, new socket (a reload): told it already answered, and a
   resubmission is refused with a code the phone treats as locked in. */
formula.sock.disconnect();
const rejoined = await joinAs(rGame.pin, "=SUM(A1:A9)", formula.res.playerId);
check("a player rejoining after answering is told so", rejoined.res.state.youAnswered === true, JSON.stringify(rejoined.res.state));
check("a rejoin without an avatar keeps the one picked at join", sameAv(rejoined.res.avatar, ANA_AV), JSON.stringify(rejoined.res.avatar));
const reAnswer = await new Promise(r => rejoined.sock.emit("player:answer", { answer: 1 }, r));
check("a resubmission after rejoining is refused as already_answered", reAnswer.code === "already_answered", JSON.stringify(reAnswer));

/* The host's socket drops: a fresh socket resumes control of the game. */
rHost.disconnect();
const rHost2 = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => rHost2.on("connect", r));
const resumed = await new Promise(r => rHost2.emit("host:resume", { pin: rGame.pin }, r));
check("host resume lands on the live question", resumed.state?.phase === "question" && resumed.state.qIndex === 0 && resumed.total === 2, JSON.stringify(resumed).slice(0, 200));
check("host resume reports answers so far", resumed.answered?.answered === 1, JSON.stringify(resumed.answered));
check("host resume tells the projector the game's theme", resumed.theme === "dark", String(resumed.theme));
const otherHost = ioc(base, { extraHeaders: { Cookie: cookieB }, transports: ["websocket"] });
await new Promise(r => otherHost.on("connect", r));
const stolen = await new Promise(r => otherHost.emit("host:resume", { pin: rGame.pin }, r));
check("another host cannot resume someone else's game", stolen.code === "no_game", JSON.stringify(stolen));
otherHost.disconnect();
const anon = ioc(base, { transports: ["websocket"] });
await new Promise(r => anon.on("connect", r));
const anonResume = await new Promise(r => anon.emit("host:resume", { pin: rGame.pin }, r));
check("a signed-out socket cannot resume a game", anonResume.code === "auth", JSON.stringify(anonResume));
anon.disconnect();

const rReveal = waitFor(rHost2, "reveal", () => true);
const skipRes = await new Promise(r => rHost2.emit("host:skip", null, r));
check("a resumed host socket can drive the game", skipRes.ok === true, JSON.stringify(skipRes));
await rReveal;
const resumedReveal = await new Promise(r => rHost2.emit("host:resume", { pin: rGame.pin }, r));
check("resuming during the reveal replays the reveal", resumedReveal.state.phase === "reveal" && Array.isArray(resumedReveal.reveal?.counts), JSON.stringify(resumedReveal.reveal));

const rFinal = waitFor(rHost2, "final", () => true);
rHost2.emit("host:end");
const rFinalPayload = await rFinal;
check("a finished game stays reachable during the grace period", Boolean(rooms.get(rGame.pin)));
const resumedFinal = await new Promise(r => rHost2.emit("host:resume", { pin: rGame.pin }, r));
check("resuming after the end replays the final board", resumedFinal.final?.sessionId === rFinalPayload.sessionId, JSON.stringify(resumedFinal.final));
await sleep(Number(process.env.FINISHED_GRACE_MS) + 500);
check("a finished game is dropped from memory after the grace period", !rooms.get(rGame.pin));

const rCsv = await (await fetch(base + "/api/sessions/" + rFinalPayload.sessionId + "/csv", { headers: { Cookie: cookie } })).text();
check("CSV neutralises a formula-looking player name", rCsv.includes(`"'=SUM(A1:A9)"`) && !rCsv.includes(`"=SUM(A1:A9)"`), rCsv);
check("CSV leaves numeric cells (rank, score) alone", rCsv.includes(`"1","'=SUM(A1:A9)"`), rCsv);
[rejoined, waiter, doomed].forEach(p => p.sock.disconnect());

/* ---- the rank a player is compared with follows every reveal, even one they
   were offline for ---- */
const lrHost = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => lrHost.on("connect", r));
const lrGame = await new Promise(r => lrHost.emit("host:create", { quiz: { title: "Rank Test", questions: [
  { q: "L1", t: 30, opts: ["a", "b"], correct: 0 },
  { q: "L2", t: 30, opts: ["a", "b"], correct: 0 }
] } }, r));
const lrA = await joinAs(lrGame.pin, "Ana");
const lrB = await joinAs(lrGame.pin, "Bruno");
const lrQ1 = waitFor(lrA.sock, "state", st => st.phase === "question");
lrHost.emit("host:start");
await lrQ1;
lrB.sock.disconnect();
await sleep(300);
await new Promise(r => lrA.sock.emit("player:answer", { answer: 0 }, r));
const lrReveal1 = waitFor(lrHost, "reveal", () => true);
await new Promise(r => lrHost.emit("host:skip", null, r));
await lrReveal1;
const lrBRank = rooms.get(lrGame.pin).players.get(lrB.res.playerId).lastRank;
check("a player offline at a reveal still gets their rank recorded", lrBRank === 2, String(lrBRank));
const lrB2 = await joinAs(lrGame.pin, "Bruno", lrB.res.playerId);
const lrQ2 = waitFor(lrA.sock, "state", st => st.phase === "question" && st.qIndex === 1);
lrHost.emit("host:next");
lrHost.emit("host:next");
await lrQ2;
await new Promise(r => lrB2.sock.emit("player:answer", { answer: 0 }, r));
const lrResult = waitFor(lrB2.sock, "result", () => true);
await new Promise(r => lrHost.emit("host:skip", null, r));
const lrRes = await lrResult;
check("after rejoining, rank movement is measured from the previous question", lrRes.prevRank === 2, JSON.stringify([lrRes.prevRank, lrRes.rank]));
lrHost.emit("host:end");
[lrA, lrB2].forEach(p => p.sock.disconnect());
lrHost.disconnect();

/* A lobby cancelled before the first question is not a game: players are
   told, nothing lands in history, and the room is freed at once. */
const cGame = await new Promise(r => rHost2.emit("host:create", { quiz: rQuiz }, r));
const cSessionId = rooms.get(cGame.pin).sessionId;
const cPlayer = await joinAs(cGame.pin, "Early");
const cancelledEvent = waitFor(cPlayer.sock, "cancelled", () => true, 3000).then(() => true, () => false);
await new Promise(r => rHost2.emit("host:end", null, r));
check("players in a cancelled lobby are told it was cancelled", await cancelledEvent);
check("a cancelled lobby is dropped from memory immediately", !rooms.get(cGame.pin));
check("a cancelled lobby leaves no session row behind", !store.sessions.get(cSessionId));
const historyAfterCancel = await (await fetch(base + "/api/sessions", { headers: { Cookie: cookie } })).json();
check("a cancelled lobby never shows up in history", !historyAfterCancel.some(x => x.id === cSessionId));
cPlayer.sock.disconnect();
rHost2.disconnect();

/* ---- sanitiser ---- */
const { sanitiseQuiz, cleanName } = await import("../server/game.js");
const dirty = sanitiseQuiz({
  title: "x".repeat(200),
  questions: [
    { q: "ok", t: 9999, opts: ["a", "b", "c", "d", "e", "f"], correct: 99 },
    { q: "", opts: ["a", "b"], correct: 0 },
    { q: "too few", opts: ["only one"], correct: 0 }
  ]
});
check("title length capped", dirty.title.length === 80, String(dirty.title.length));
check("unusable questions dropped", dirty.questions.length === 1, String(dirty.questions.length));
check("time limit clamped", dirty.questions[0].t === 120, String(dirty.questions[0].t));
check("options capped at four", dirty.questions[0].opts.length === 4);
check("correct index clamped into range", dirty.questions[0].correct === 3, String(dirty.questions[0].correct));
check("control characters stripped from names", cleanName("Ru\u0000i\nSilva") === "RuiSilva" || cleanName("Ru\u0000i\nSilva") === "Rui Silva",
  JSON.stringify(cleanName("Ru\u0000i\nSilva")));

const withImages = sanitiseQuiz({
  title: "Pictures",
  questions: [
    { q: "own upload", opts: ["a", "b"], correct: 0, img: "/uploads/123e4567-e89b-42d3-a456-426614174000.png" },
    { q: "giphy pick", opts: ["a", "b"], correct: 0, img: "https://media3.giphy.com/media/xyz/giphy.gif" },
    { q: "raw data-URI no longer accepted", opts: ["a", "b"], correct: 0, img: TINY_PNG },
    { q: "arbitrary https host rejected", opts: ["a", "b"], correct: 0, img: "https://evil.example.com/tracker.gif" },
    { q: "overlong string dropped", opts: ["a", "b"], correct: 0, img: "/uploads/" + "a".repeat(700) + ".png" }
  ]
});
check("an own-server upload URL is kept", withImages.questions[0].img === "/uploads/123e4567-e89b-42d3-a456-426614174000.png");
check("a Giphy CDN URL is kept", withImages.questions[1].img === "https://media3.giphy.com/media/xyz/giphy.gif");
check("a raw base64 data-URI is dropped (pictures live on disk now, not on the question)",
  withImages.questions[2].img === null, String(withImages.questions[2].img));
check("an https URL outside Giphy's CDN is dropped", withImages.questions[3].img === null, String(withImages.questions[3].img));
check("an overlong image URL is dropped", withImages.questions[4].img === null, String(withImages.questions[4].img));

const typedQuiz = sanitiseQuiz({
  title: "Types",
  deliveryMode: "selfpaced",
  questions: [
    { type: "single", q: "unmarked type defaults to single", t: 10, opts: ["a", "b"], correct: 1 },
    { type: "multi", q: "multi with dupes and out-of-range picks", t: 10, opts: ["a", "b", "c"], correct: [0, 0, 1, 99, -1] },
    { type: "multi", q: "multi with no valid picks is dropped", t: 10, opts: ["a", "b"], correct: [] },
    { type: "text", q: "unscored", t: 10 },
    { type: "text", q: "" /* blank text question is dropped, not just a blank opts list */ },
    { type: "numeric", q: "guess it", t: 10, target: "42", tolerance: -5 },
    { type: "numeric", q: "no target given", t: 10 },
    { type: "bogus-type", q: "unknown type falls back to single", t: 10, opts: ["a", "b"], correct: 0 }
  ]
});
check("delivery mode round-trips through sanitiseQuiz", typedQuiz.deliveryMode === "selfpaced", typedQuiz.deliveryMode);
check("unusable typed questions (empty text, no valid picks, no target) are dropped",
  typedQuiz.questions.length === 5, JSON.stringify(typedQuiz.questions.map(q => q.type + ":" + q.q)));
check("multi correct set is deduped, filtered to range, and sorted",
  JSON.stringify(typedQuiz.questions[1].correct) === "[0,1]", JSON.stringify(typedQuiz.questions[1].correct));
check("numeric target coerces from a numeric string", typedQuiz.questions[3].target === 42, String(typedQuiz.questions[3].target));
check("numeric tolerance is clamped to zero or above", typedQuiz.questions[3].tolerance === 0, String(typedQuiz.questions[3].tolerance));
check("an unrecognised question type falls back to single",
  typedQuiz.questions[4]?.type === "single" && typedQuiz.questions[4].q.includes("unknown type"),
  JSON.stringify(typedQuiz.questions.map(q => q.type + ":" + q.q)));

const shuffleOff = sanitiseQuiz({ questions: [{ q: "no shuffle field", t: 10, opts: ["a", "b"], correct: 0 }] });
check("shuffle defaults to false when not given", shuffleOff.questions[0].shuffle === false);
const shuffleOn = sanitiseQuiz({ questions: [{ q: "shuffled", t: 10, opts: ["a", "b"], correct: 0, shuffle: true }] });
check("shuffle is kept when explicitly set", shuffleOn.questions[0].shuffle === true);

/* ---- review hardening: invites, uploads, rate limits ---- */
const jsonHdr = { "Content-Type": "application/json" };

const createdC = await (await fetch(base + "/api/admin/hosts", {
  method: "POST", headers: { ...jsonHdr, Cookie: adminCookie }, body: JSON.stringify({ email: "hostc@smoke.test" })
})).json();
await fetch(base + "/api/admin/hosts/" + createdC.host.id, {
  method: "PATCH", headers: { ...jsonHdr, Cookie: adminCookie }, body: JSON.stringify({ status: "disabled" })
});
await fetch(base + "/api/invite/" + createdC.inviteLink.split("/invite/")[1] + "/complete", {
  method: "POST", headers: jsonHdr, body: JSON.stringify({ password: "hostc-pass-123" })
});
check("completing an old invite does not re-enable a disabled host", store.hosts.get(createdC.host.id).status === "disabled", store.hosts.get(createdC.host.id).status);

/* ---- emailed links: admin-created hosts and self-service requests ---- */
check("creating a host emails the invite", created.emailed === true && mailbox.some(m => m.includes("hostb@smoke.test") && m.includes(token)), JSON.stringify(created.emailed));
const sentBefore = mailbox.length;
const mailReq = await fetch(base + "/api/request-reset", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hostb@smoke.test" }) });
await new Promise(r => setTimeout(r, 400));
check("a link request is emailed to the host and not flagged", mailReq.status === 200 && mailbox.length === sentBefore + 1 && !store.hosts.getByEmail("hostb@smoke.test").reset_requested_at, "sent " + (mailbox.length - sentBefore));
await fetch(base + "/api/request-reset", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hostb@smoke.test" }) });
await new Promise(r => setTimeout(r, 300));
check("a repeat request inside the cooldown sends nothing", mailbox.length === sentBefore + 1);
await fetch(base + "/api/request-reset", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "nobody@smoke.test" }) });
await new Promise(r => setTimeout(r, 300));
check("an unknown email sends nothing", mailbox.length === sentBefore + 1);

/* ---- self-service link request: flags the host, never reveals who exists ---- */
sinkFail = true;
const createdD = await (await fetch(base + "/api/admin/hosts", {
  method: "POST", headers: { ...jsonHdr, Cookie: adminCookie }, body: JSON.stringify({ email: "hostmail@smoke.test" })
})).json();
check("a failed send is reported so the admin can pass the link on", createdD.emailed === false && Boolean(createdD.inviteLink));
const reqKnown = await fetch(base + "/api/request-reset", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: " HostMail@smoke.test " }) });
const reqUnknown = await fetch(base + "/api/request-reset", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "nobody@smoke.test" }) });
await new Promise(r => setTimeout(r, 400));
check("link request answers identically for known and unknown emails", reqKnown.status === 200 && reqUnknown.status === 200 && (await reqKnown.text()) === (await reqUnknown.text()));
check("a link request flags the host when mail fails", Boolean(store.hosts.getByEmail("hostmail@smoke.test").reset_requested_at));
const flagged = await (await fetch(base + "/api/admin/hosts", { headers: { Cookie: adminCookie } })).json();
check("admin list shows the pending request", Boolean(flagged.find(h => h.email === "hostmail@smoke.test")?.reset_requested_at));
await fetch(base + "/api/request-reset", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hostc@smoke.test" }) });
check("a disabled host cannot be flagged", !store.hosts.getByEmail("hostc@smoke.test").reset_requested_at);
const reinv = await (await fetch(base + "/api/admin/hosts/" + createdD.host.id + "/reinvite", { method: "POST", headers: { Cookie: adminCookie } })).json();
check("reinvite clears the request", !store.hosts.getByEmail("hostmail@smoke.test").reset_requested_at);
await fetch(base + "/api/request-reset", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hostmail@smoke.test" }) });
await fetch(base + "/api/invite/" + reinv.inviteLink.split("/invite/")[1] + "/complete", { method: "POST", headers: jsonHdr, body: JSON.stringify({ password: "hostb-new-pass-1" }) });
const relog = await fetch(base + "/api/login", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hostmail@smoke.test", password: "hostb-new-pass-1" }) });
check("an active host can reset their password through a re-issued link", relog.status === 200, "got " + relog.status);
check("completing the link clears a pending request", !store.hosts.getByEmail("hostmail@smoke.test").reset_requested_at);

const oldLink = reinv.inviteLink.split("/invite/")[1];
const newer = await (await fetch(base + "/api/admin/hosts/" + createdD.host.id + "/reinvite", { method: "POST", headers: { Cookie: adminCookie } })).json();
const oldStatus = await (await fetch(base + "/api/invite/" + oldLink)).json();
check("issuing a new link revokes the earlier unused one", oldStatus.valid === false && Boolean(newer.inviteLink), JSON.stringify(oldStatus));
const commaHost = await fetch(base + "/api/admin/hosts", { method: "POST", headers: { ...jsonHdr, Cookie: adminCookie }, body: JSON.stringify({ email: "a,b@evil.test" }) });
check("an email containing a comma is rejected", commaHost.status === 400, "got " + commaHost.status);

const fakePng = await fetch(base + "/api/uploads/image", {
  method: "POST", headers: { ...jsonHdr, Cookie: cookie },
  body: JSON.stringify({ dataUrl: "data:image/png;base64," + Buffer.from("this is not a png").toString("base64") })
});
check("an upload whose bytes aren't the claimed image type is rejected", fakePng.status === 400, "got " + fakePng.status);

const { sweepOrphanUploads } = await import("../server/media.js");
const { config: cfg } = await import("../server/config.js");
const longAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
const orphanName = "11111111-1111-4111-8111-111111111111.png";
const keptName = "22222222-2222-4222-8222-222222222222.png";
fs.writeFileSync(path.join(cfg.uploadsDir, orphanName), "x");
fs.writeFileSync(path.join(cfg.uploadsDir, keptName), "x");
for (const n of [orphanName, keptName]) fs.utimesSync(path.join(cfg.uploadsDir, n), longAgo, longAgo);
await fetch(base + "/api/quizzes", {
  method: "POST", headers: { ...jsonHdr, Cookie: cookie },
  body: JSON.stringify({ title: "uses a picture", questions: [{ q: "pic", opts: ["a", "b"], correct: 0, img: "/uploads/" + keptName }] })
});
await sweepOrphanUploads();
check("an old unreferenced upload is swept", !fs.existsSync(path.join(cfg.uploadsDir, orphanName)));
check("an old upload still used by a quiz is kept", fs.existsSync(path.join(cfg.uploadsDir, keptName)));
check("a fresh upload is kept even if unreferenced", fs.existsSync(path.join(cfg.uploadsDir, gifUpload.url.split("/").pop())));

/* A whole classroom behind one IP must be able to start self-paced attempts. */
let startStatuses = [];
for (let i = 0; i < 80; i++) {
  const r = await fetch(base + "/api/selfpaced/" + spQuiz.shareToken + "/start", {
    method: "POST", headers: jsonHdr, body: JSON.stringify({ name: "Trainee " + i })
  });
  startStatuses.push(r.status);
}
check("80 self-paced starts from one IP are not rate limited", startStatuses.every(c => c === 201), [...new Set(startStatuses)].join(","));

/* ---- hardening: shared attempt state, caps, revocation, socket abuse ---- */
const spCopies = new Set([...attempts.attempts.values()].filter(a => a.quizId === spQuiz.id).map(a => a.quiz));
check("attempts on one quiz share a single parsed copy", spCopies.size === 1, String(spCopies.size));

attempts.active.set(spQuiz.id, 1500);
const busy = await fetch(base + "/api/selfpaced/" + spQuiz.shareToken + "/start", {
  method: "POST", headers: jsonHdr, body: JSON.stringify({ name: "Late" })
});
const busyBody = await busy.json();
check("a quiz at its concurrent-attempt cap answers 429 selfpaced_busy", busy.status === 429 && busyBody.code === "selfpaced_busy", JSON.stringify(busyBody));
attempts.active.set(spQuiz.id, 0);

const hostD = store.hosts.create("hostd@smoke.test", 50);
store.hosts.setPassword(hostD.id, hashPassword("hostd-pass-123"));
const spD = store.quizzes.create("D quiz", [{ type: "single", q: "q", t: 10, opts: ["a", "b"], correct: 0 }], hostD.id, null, "name", 5, "selfpaced");
const dOk = await fetch(base + "/api/selfpaced/" + spD.shareToken);
store.hosts.setStatus(hostD.id, "disabled");
const dOff = await fetch(base + "/api/selfpaced/" + spD.shareToken);
check("a disabled host's self-paced link stops working", dOk.status === 200 && dOff.status === 404, dOk.status + "/" + dOff.status);

const hostE = store.hosts.create("hoste@smoke.test", 50);
store.hosts.setPassword(hostE.id, hashPassword("hoste-pass-123"));
const eLogin = await fetch(base + "/api/login", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hoste@smoke.test", password: "hoste-pass-123" }) });
const eCookie = cookieOf(eLogin);
const meBefore = await (await fetch(base + "/api/me", { headers: { Cookie: eCookie } })).json();
store.hosts.setPassword(hostE.id, hashPassword("hoste-new-pass-1"));
const meAfter = await (await fetch(base + "/api/me", { headers: { Cookie: eCookie } })).json();
check("a password reset invalidates cookies minted before it", meBefore.host === true && meAfter.host === false, JSON.stringify([meBefore, meAfter]));

let loginOk = [];
for (let i = 0; i < 15; i++) {
  const r = await fetch(base + "/api/login", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hosta@smoke.test", password: "hosta-pass-123" }) });
  loginOk.push(r.status);
}
check("successful logins from one IP never count against the login limiter", loginOk.every(c => c === 200), loginOk.join(","));

const healthNow = await (await fetch(base + "/api/health")).json();
check("the public health endpoint reports no player count", healthNow.players === undefined && typeof healthNow.games === "number", JSON.stringify(healthNow));

const evil = ioc(base, { transports: ["websocket"], extraHeaders: { Origin: "https://evil.example", Cookie: cookie }, reconnection: false });
const evilOutcome = await new Promise(r => { evil.on("connect", () => r("connected")); evil.on("connect_error", () => r("refused")); });
check("a socket from a foreign Origin is refused", evilOutcome === "refused", evilOutcome);
evil.disconnect();

const big = ioc(base, { transports: ["websocket"], reconnection: false });
await new Promise(r => big.on("connect", r));
const bigDropped = new Promise(r => { big.on("disconnect", () => r(true)); setTimeout(() => r(false), 3000); });
big.emit("player:join", { pin: "1234", name: "x".repeat(400_000) });
check("an oversized socket message drops the connection", await bigDropped);

const flood = ioc(base, { transports: ["websocket"], reconnection: false });
await new Promise(r => flood.on("connect", r));
const floodCodes = await Promise.all(Array.from({ length: 60 }, () => new Promise(r => flood.emit("host:start", null, res => r(res?.code)))));
check("a socket flooding events gets throttled", floodCodes.includes("rate_socket") && floodCodes.includes("no_game"), [...new Set(floodCodes)].join(","));
flood.disconnect();

const second = await new Promise(r => players[0].socket.emit("player:join", { pin: PIN, name: "Second Identity" }, r));
check("one socket cannot join a lobby as a second player", second?.code === "already_joined", JSON.stringify(second));

const hostF = store.hosts.create("hostf@smoke.test", 50);
store.hosts.setPassword(hostF.id, hashPassword("hostf-pass-123"));
const fCodes = [];
for (let i = 0; i < 11; i++) {
  const r = await fetch(base + "/api/login", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hostf@smoke.test", password: "wrong-" + i }) });
  fCodes.push(r.status);
}
const fRight = await fetch(base + "/api/login", { method: "POST", headers: jsonHdr, body: JSON.stringify({ email: "hostf@smoke.test", password: "hostf-pass-123" }) });
check("repeated failures lock the account even for the right password", fCodes[0] === 401 && fRight.status === 429, fCodes.join(",") + " then " + fRight.status);

/* ---- code review fixes (2026-11-07) ---- */
const fixHost = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => fixHost.on("connect", r));
const fixGame = await new Promise(r => fixHost.emit("host:create", { quiz: { title: "Early close", questions: [{ q: "E1", t: 30, opts: ["a", "b"], correct: 0 }] } }, r));
const ea = await joinAs(fixGame.pin, "Early A");
const eb = await joinAs(fixGame.pin, "Early B");
const ec = await joinAs(fixGame.pin, "Early C");
await new Promise(r => fixHost.emit("host:start", null, r));
const late = await joinAs(fixGame.pin, "Too Late");
check("a join the game refuses carries a translatable code", late.res.code === "game_started", JSON.stringify(late.res));
late.sock.disconnect();
await new Promise(r => ea.sock.emit("player:answer", { answer: 0 }, r));
ea.sock.disconnect();
await sleep(200);
await new Promise(r => eb.sock.emit("player:answer", { answer: 0 }, r));
await sleep(900);
check("an answer from a phone that dropped doesn't close the question on someone still thinking",
  rooms.get(fixGame.pin)?.phase === "question", rooms.get(fixGame.pin)?.phase);
ec.sock.disconnect();
await sleep(900);
check("the question closes once the last player still thinking drops out", rooms.get(fixGame.pin)?.phase === "reveal", rooms.get(fixGame.pin)?.phase);
await new Promise(r => fixHost.emit("host:end", null, r));
fixHost.disconnect();

const hostGoneMs = Number(process.env.HOST_GONE_MS);
const lobbyHost = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => lobbyHost.on("connect", r));
const backGame = await new Promise(r => lobbyHost.emit("host:create", { quiz: { title: "Host comes back", questions: [{ q: "B1", t: 10, opts: ["a", "b"], correct: 0 }] } }, r));
lobbyHost.disconnect();
await sleep(300);
const lobbyHost2 = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
await new Promise(r => lobbyHost2.on("connect", r));
await new Promise(r => lobbyHost2.emit("host:resume", { pin: backGame.pin }, r));
await sleep(hostGoneMs + 500);
check("a lobby whose host reconnects in time stays open", rooms.get(backGame.pin)?.phase === "lobby");
await new Promise(r => lobbyHost2.emit("host:end", null, r));

const goneGame = await new Promise(r => lobbyHost2.emit("host:create", { quiz: { title: "Host walks away", questions: [{ q: "G1", t: 10, opts: ["a", "b"], correct: 0 }] } }, r));
const waiting = await joinAs(goneGame.pin, "Waiting");
const toldCancelled = new Promise(r => { waiting.sock.on("cancelled", () => r(true)); setTimeout(() => r(false), hostGoneMs + 1500); });
lobbyHost2.disconnect();
check("a lobby whose host is gone is cancelled after the grace period", (await toldCancelled) && !rooms.get(goneGame.pin));
waiting.sock.disconnect();

/* An open-text answer is stored as its literal text: neither "skipped" nor wrong. */
const hostAId = store.hosts.getByEmail("hosta@smoke.test").id;
const statSid = store.sessions.open("9999", null, "open text stats", hostAId);
store.sessions.close(statSid, [
  { name: "S1", score: 600, correctCount: 1, answered: 2, log: ["Right", "We should call back sooner"] },
  { name: "S2", score: 0, correctCount: 0, answered: 1, log: ["Wrong", "No answer"] }
], ["Scored question", "Open question"]);
const statRow = (await (await fetch(base + "/api/stats/quizzes", { headers: { Cookie: cookie } })).json()).find(q => q.title === "open text stats");
check("open-text answers don't drag down a quiz's accuracy", statRow?.accuracy === 50, JSON.stringify(statRow));
const statQs = await (await fetch(base + "/api/stats/quizzes/" + encodeURIComponent(statRow.groupKey) + "/questions", { headers: { Cookie: cookie } })).json();
const byText = Object.fromEntries(statQs.map(q => [q.q, q]));
check("an open-text question has no accuracy instead of 0%",
  byText["Open question"]?.accuracy === null && byText["Scored question"]?.accuracy === 50, JSON.stringify(statQs));

/* ---- /demo: no sign-in, PIN 1234, one at a time, nothing saved ---- */
const demoPage = await fetch(base + "/demo");
check("/demo serves the projector page", demoPage.status === 200 && (await demoPage.text()).includes('id="s-demo"'));
const sessionsBeforeDemo = store.sessions.count();
const demoRes = await fetch(base + "/api/demo/start", { method: "POST" });
const demoBody = await demoRes.json();
const demoCookie = (demoRes.headers.get("set-cookie") || "").split(";")[0];
check("starting a demo needs no sign-in and uses PIN 1234", demoRes.status === 201 && demoBody.pin === "1234" && demoCookie.startsWith("fq_demo="), JSON.stringify(demoBody));
const demoBusy = await fetch(base + "/api/demo/start", { method: "POST" });
check("a second visitor can't start another demo while one runs", demoBusy.status === 409 && (await demoBusy.json()).code === "demo_busy", "got " + demoBusy.status);
const demoAgain = await fetch(base + "/api/demo/start", { method: "POST", headers: { Cookie: demoCookie } });
check("the browser that started the demo gets it back on reload", demoAgain.status === 200 && (await demoAgain.json()).pin === "1234");
check("the demo game is small and is never saved", rooms.get("1234")?.maxPlayers === 20 && rooms.get("1234")?.sessionId === null && store.sessions.count() === sessionsBeforeDemo);

const noPass = ioc(base, { auth: { demo: true }, transports: ["websocket"] });
await new Promise(r => noPass.on("connect", r));
const noPassResume = await new Promise(r => noPass.emit("host:resume", { pin: "1234" }, r));
check("controlling the demo needs the pass from starting it", noPassResume.code === "auth", JSON.stringify(noPassResume));
noPass.disconnect();

const demoHost = ioc(base, { auth: { demo: true }, extraHeaders: { Cookie: demoCookie }, transports: ["websocket"] });
await new Promise(r => demoHost.on("connect", r));
const demoResume = await new Promise(r => demoHost.emit("host:resume", { pin: "1234" }, r));
check("the demo pass drives the demo game", demoResume.pin === "1234" && demoResume.state?.phase === "lobby", JSON.stringify(demoResume).slice(0, 120));
const demoEscape = await new Promise(r => demoHost.emit("host:create", { quiz: { title: "x", questions: [{ q: "q", t: 10, opts: ["a", "b"], correct: 0 }] } }, r));
check("a demo pass can't create other games", demoEscape.code === "auth" && ![...rooms.games.values()].some(g => g.quiz.title === "x"), JSON.stringify(demoEscape));

const demoHost2 = ioc(base, { auth: { demo: true }, extraHeaders: { Cookie: demoCookie }, transports: ["websocket"] });
await new Promise(r => demoHost2.on("connect", r));
await new Promise(r => demoHost2.emit("host:resume", { pin: "1234" }, r));
const demoPlayer = await joinAs("1234", "Demo Dana");
check("players join the demo with PIN 1234", Boolean(demoPlayer.res.playerId), JSON.stringify(demoPlayer.res));
await new Promise(r => demoHost2.emit("host:start", null, r));
check("the demo starts from its pass", rooms.get("1234")?.phase === "question");
const demoFinal = new Promise(r => demoHost2.on("final", r));
await new Promise(r => demoHost2.emit("host:end", null, r));
const finalPayload = await demoFinal;
check("a finished demo leaves nothing in results or history", finalPayload.sessionId === null && store.sessions.count() === sessionsBeforeDemo, JSON.stringify(finalPayload).slice(0, 120));
const afterEnd = await new Promise(r => demoHost2.emit("host:start", null, r));
check("the pass stops working once its demo is over", afterEnd.code === "auth", JSON.stringify(afterEnd));
const nextDemo = await fetch(base + "/api/demo/start", { method: "POST" });
check("a new demo can start once the last one is over", nextDemo.status === 201);
const staleHost = ioc(base, { auth: { demo: true }, extraHeaders: { Cookie: demoCookie }, transports: ["websocket"] });
await new Promise(r => staleHost.on("connect", r));
const staleResume = await new Promise(r => staleHost.emit("host:resume", { pin: "1234" }, r));
check("an old pass can't drive the next demo", staleResume.code === "auth", JSON.stringify(staleResume));
rooms.get("1234")?.end();
[demoHost, demoHost2, staleHost, demoPlayer.sock].forEach(s => s.disconnect());

/* R8/R9/xmas live socket checks (before the wrong-PIN throttle locks 127.0.0.1). */
{
  const kHost = ioc(base, { extraHeaders: { Cookie: cookie }, transports: ["websocket"] });
  await new Promise(r => kHost.on("connect", r));
  const kGame = await new Promise(r => kHost.emit("host:create", {
    quiz: { title: "Kick early close", theme: "xmas", questions: [{ type: "single", q: "Q", t: 30, opts: ["A", "B"], correct: 0 }] }
  }, r));
  const kp1 = ioc(base, { transports: ["websocket"] });
  const kp2 = ioc(base, { transports: ["websocket"] });
  await Promise.all([new Promise(r => kp1.on("connect", r)), new Promise(r => kp2.on("connect", r))]);
  const j1 = await new Promise(r => kp1.emit("player:join", { pin: kGame.pin, name: "P1" }, r));
  const j2 = await new Promise(r => kp2.emit("player:join", { pin: kGame.pin, name: "P2" }, r));
  check("player join state includes theme xmas for a Christmas live quiz", j1.state?.theme === "xmas", JSON.stringify(j1.state));
  const qOpen = waitFor(kp1, "state", s => s.phase === "question");
  kHost.emit("host:start");
  await qOpen;
  await new Promise(r => kp1.emit("player:answer", { answer: 0 }, r));
  const revealAfterKick = waitFor(kHost, "reveal", () => true, 4000);
  await new Promise(r => kHost.emit("host:kick", { playerId: j2.playerId }, r));
  const rev = await revealAfterKick;
  check("kicking the last unanswered player closes the question early", rev && rev.answered === 1 && rev.connected === 1, JSON.stringify(rev));
  rooms.close(kGame.pin);
  check("Rooms.close removes playerIndex entries for closed rooms", !rooms.playerIndex.has(kp1.id));
  kp1.disconnect();
  kp2.disconnect();
  kHost.disconnect();
}

/* Wrong-PIN guessing is throttled; run last since it locks this IP out for a minute. */
/* Five sockets x 14 guesses: each stays under the per-socket event rate limit, so
   what's being measured is the per-IP wrong-PIN throttle. */
const guessCodes = [];
for (let n = 0; n < 5; n++) {
  const guesser = ioc(base, { transports: ["websocket"] });
  await new Promise(r => guesser.on("connect", r));
  for (let i = 0; i < 14; i++) {
    const pin = String(n * 14 + i).padStart(4, "0");
    guessCodes.push((await new Promise(r => guesser.emit("player:join", { pin, name: "x" }, r))).code);
  }
  guesser.disconnect();
}
check("a handful of typos is fine, sustained PIN guessing is throttled",
  guessCodes[9] === "no_pin" && guessCodes[69] === "rate_pin", guessCodes.join(","));

/* Editing a shared self-paced quiz (same title, same question count) must reach
   new attempts even while another attempt keeps the cached copy alive. */
const cacheQuizBody = q => JSON.stringify({ title: "cache check", deliveryMode: "selfpaced", questions: [{ q, opts: ["a", "b"], correct: 0, t: 10 }] });
const cacheQuiz = await (await fetch(base + "/api/quizzes", { method: "POST", headers: { ...jsonHdr, Cookie: cookie }, body: cacheQuizBody("before edit") })).json();
const startCache = () => fetch(base + "/api/selfpaced/" + cacheQuiz.shareToken + "/start", { method: "POST", headers: jsonHdr, body: JSON.stringify({ name: "Cache" }) }).then(r => r.json());
const firstCache = await startCache();
await sleep(1100); // updated_at has one-second resolution
await fetch(base + "/api/quizzes/" + cacheQuiz.id, { method: "PUT", headers: { ...jsonHdr, Cookie: cookie }, body: cacheQuizBody("after edit") });
const secondCache = await startCache();
check("an edited self-paced quiz reaches new attempts while an old attempt is still open",
  firstCache.question?.q === "before edit" && secondCache.question?.q === "after edit",
  firstCache.question?.q + " / " + secondCache.question?.q);

/* ---- privacy: self-hosted fonts, GIF copies, retention, audit trail ---- */
const page = await fetch(base + "/");
const csp = page.headers.get("content-security-policy") || "";
check("the CSP no longer allows Google Fonts", !/googleapis|gstatic/.test(csp), csp);
const appCss = await (await fetch(base + "/css/app.css")).text();
const fontsCss = await fetch(base + "/fonts/fonts.css");
check("fonts load from our own origin", !/googleapis/.test(appCss) && fontsCss.status === 200, "fonts.css " + fontsCss.status);

const gifNoAuth = await fetch(base + "/api/giphy/save", { method: "POST", headers: jsonHdr, body: JSON.stringify({ url: "https://media.giphy.com/x.gif" }) });
check("saving a GIF needs a host", gifNoAuth.status === 401, "got " + gifNoAuth.status);
const gifElsewhere = await fetch(base + "/api/giphy/save", { method: "POST", headers: { ...jsonHdr, Cookie: cookie }, body: JSON.stringify({ url: base + "/api/health" }) });
check("the GIF copier refuses anything that isn't a Giphy URL", gifElsewhere.status === 400 && (await gifElsewhere.json()).code === "img_type", "got " + gifElsewhere.status);

const privacy = await (await fetch(base + "/api/privacy")).json();
check("the join screen can read the retention period", privacy.retentionDays === 365, JSON.stringify(privacy));

const auditRows = await (await fetch(base + "/api/admin/audit", { headers: { Cookie: adminCookie } })).json();
check("admin sign-in and host creation are in the audit log",
  auditRows.some(r => r.action === "login" && r.actor === "admin@smoke.test") &&
  auditRows.some(r => r.action === "host_create" && r.actor === "admin@smoke.test"),
  JSON.stringify(auditRows.slice(0, 5)));
const auditAsHost = await fetch(base + "/api/admin/audit", { headers: { Cookie: cookie } });
check("hosts cannot read the audit log", auditAsHost.status === 401, "got " + auditAsHost.status);

await fetch(base + "/api/quizzes/" + cacheQuiz.id, { method: "DELETE", headers: { Cookie: cookie } });
const afterQuizDelete = await (await fetch(base + "/api/admin/audit", { headers: { Cookie: adminCookie } })).json();
check("a host deleting a quiz is recorded with their email",
  afterQuizDelete.some(r => r.action === "quiz_delete" && r.actor === "hosta@smoke.test" && r.detail === "cache check"),
  JSON.stringify(afterQuizDelete.slice(0, 3)));

const gamesBefore = await (await fetch(base + "/api/admin/games", { headers: { Cookie: adminCookie } })).json();
const victim = gamesBefore[0];
const delAsHost = await fetch(base + "/api/admin/games/" + victim.id, { method: "DELETE", headers: { Cookie: cookie } });
check("hosts cannot delete games through the admin API", delAsHost.status === 401, "got " + delAsHost.status);
const delGame = await (await fetch(base + "/api/admin/games/" + victim.id, { method: "DELETE", headers: { Cookie: adminCookie } })).json();
const gamesAfter = await (await fetch(base + "/api/admin/games", { headers: { Cookie: adminCookie } })).json();
check("an admin can delete a game and its results",
  delGame.ok === true && !gamesAfter.some(g => g.id === victim.id) && store.sessions.get(victim.id) === null,
  JSON.stringify(delGame));
const afterGameDelete = await (await fetch(base + "/api/admin/audit", { headers: { Cookie: adminCookie } })).json();
check("the game deletion is in the audit log", afterGameDelete[0]?.action === "game_delete", JSON.stringify(afterGameDelete[0]));

/* Every game in this run finished seconds ago: a one-day period keeps them, a
   zero-day period (only reachable from code) removes them with their results. */
const keptCount = store.sessions.count();
check("results inside the retention period are kept", store.sessions.purgeOlderThan(1) === 0 && store.sessions.count() === keptCount);
await sleep(1100); // ended_at has one-second resolution
const anyGame = gamesAfter[0];
const purged = store.sessions.purgeOlderThan(0);
check("results past the retention period are deleted with their player rows",
  purged >= 1 && store.sessions.count() === 0 && store.sessions.get(anyGame.id) === null, "purged " + purged);

/* ---- question media and text formatting ---- */
{
  const { publicQuestion } = await import("../server/game.js");
  const { stripFormat } = await import("../server/fmt.js");
  const vm = await import("node:vm");
  const uid = c => "/uploads/" + [8, 4, 4, 4, 12].map(n => c.repeat(n)).join("-") + ".jpg";
  const mq = sanitiseQuiz({ questions: [
    { q: "video", t: 20, opts: ["a", "b"], correct: 0, yt: "dQw4w9WgXcQ", img: uid("1"), slides: [uid("2")] },
    { q: "deck", t: 20, opts: ["a", "b"], correct: 0, slides: [uid("2"), "https://evil.example/x.jpg", "/uploads/../../etc/passwd", uid("3")], img: uid("1") },
    { q: "bad id", t: 20, opts: ["a", "b"], correct: 0, yt: "<script>alert(1)</script>" },
    { q: "many", t: 20, opts: ["a", "b"], correct: 0, slides: Array.from({ length: 40 }, () => uid("4")) }
  ] }).questions;
  check("a YouTube id wins over slides and a picture", mq[0].yt === "dQw4w9WgXcQ" && !mq[0].slides.length && !mq[0].img, JSON.stringify(mq[0]));
  check("slides keep only our own uploads and win over a picture", mq[1].slides.length === 2 && !mq[1].img && !mq[1].yt, JSON.stringify(mq[1].slides));
  check("a malformed YouTube id is dropped", mq[2].yt === null && !mq[2].slides.length && !mq[2].img, JSON.stringify(mq[2]));
  check("a slide deck is capped at 20 slides", mq[3].slides.length === 20, String(mq[3].slides.length));
  const pubV = publicQuestion(mq[0]), pubS = publicQuestion(mq[1]), pubP = publicQuestion(sanitiseQuiz({ questions: [{ q: "p", t: 20, opts: ["a", "b"], correct: 0 }] }).questions[0]);
  check("media reaches players, and a plain question carries none", pubV.yt === "dQw4w9WgXcQ" && pubS.slides.length === 2 && pubP.yt === undefined && pubP.slides === undefined);
  const long = sanitiseQuiz({ questions: [{ q: "x".repeat(400), t: 20, opts: ["y".repeat(300), "b"], correct: 0 }] }).questions[0];
  check("formatted text gets room beyond the old 200 / 120 limits", long.q.length === 300 && long.opts[0].length === 160, long.q.length + "/" + long.opts[0].length);
  check("markers are stripped for the CSV header", stripFormat("**Bold** and *italic*, H~2~O x^2^\n- item") === "Bold and italic, H2O x2 item", stripFormat("**Bold** and *italic*, H~2~O x^2^\n- item"));

  /* The client renderer, run exactly as the browser loads it. */
  const win = {};
  vm.runInNewContext(fs.readFileSync(new URL("../public/js/fmt.js", import.meta.url), "utf8"), { window: win });
  const F = win.Fmt;
  check("bold, italic, underline, strike, sup and sub render", F.html("**a** *b* __c__ ~~d~~ x^2^ H~2~O") === "<strong>a</strong> <em>b</em> <u>c</u> <s>d</s> x<sup>2</sup> H<sub>2</sub>O", F.html("**a** *b* __c__ ~~d~~ x^2^ H~2~O"));
  check("bullets and line breaks render", F.html("Intro\n- one\n- two\nEnd") === "Intro<br><ul><li>one</li><li>two</li></ul>End", F.html("Intro\n- one\n- two\nEnd"));
  check("markers inside code stay literal", F.html("`**x**`") === "<code>**x**</code>", F.html("`**x**`"));
  const evil = F.html('<img src=x onerror=alert(1)> **<script>alert(1)</script>** "q"');
  check("host-typed HTML is escaped, never rendered", !/<(img|script)/i.test(evil) && evil.includes("&lt;script&gt;") && !/\sonerror=/.test(evil.replace(/&lt;[^&]*&gt;/g, "")), evil);
  check("plain text strips markers and a lone asterisk survives", F.plain("**a** 2 * 3") === "a 2 * 3" && F.plain("- x\ny") === "x y", F.plain("**a** 2 * 3"));
  check("client and server strip markers the same way", ["**a** *b* __c__", "x^2^ H~2~O ~~z~~", "- a\n- b", "2 * 3 * 4 ok"].every(x => F.plain(x) === stripFormat(x)));

  /* Every new key exists in all seven languages. */
  const loc = {};
  vm.runInNewContext(fs.readFileSync(new URL("../public/js/locales.js", import.meta.url), "utf8"), { window: loc });
  const need = Object.keys(loc.FQ_LOCALES.en).filter(k => /^(host\.(fmt|slides|yt|media)|media\.)/.test(k));
  const missing = ["fr", "de", "es", "el", "pt", "ro"].flatMap(l => need.filter(k => !loc.FQ_LOCALES[l][k]).map(k => l + ":" + k));
  check("media and formatting strings exist in all seven languages", need.length >= 28 && !missing.length, missing.join(", "));
}

/* ---- review fixes: strict answers, unsaved results, health and shutdown ---- */
{
  const { evaluateAnswer, Game } = await import("../server/game.js");
  const sq = sanitiseQuiz({ questions: [
    { q: "s", t: 20, opts: ["a", "b", "c"], correct: 0 },
    { type: "multi", q: "m", t: 20, opts: ["a", "b", "c"], correct: [0] },
    { type: "numeric", q: "n", t: 20, target: 0, tolerance: 0 }
  ] }).questions;
  const junk = ["", " ", null, false, true, [], [0], [""], [null], "0", "1", {}];
  const leaks = [];
  for (const q of sq) for (const v of junk) {
    if (q.type === "multi" && Array.isArray(v) && v.length === 1 && v[0] === 0) continue; // [0] is a real multi answer
    if (evaluateAnswer(q, v).valid) leaks.push(q.type + ":" + JSON.stringify(v));
  }
  check("blank, null, boolean, string and array answers are rejected, not read as 0", !leaks.length, leaks.join(" "));
  check("real answers still count", evaluateAnswer(sq[0], 0).correct === true && evaluateAnswer(sq[1], [0]).correct === true &&
    evaluateAnswer(sq[2], 0).correct === true && evaluateAnswer(sq[2], 2.5).valid === true && evaluateAnswer(sq[1], [0, 0]).answer.length === 1);

  /* The results write fails at game end: the host is told, nothing links to missing results, a copy is kept. */
  const unsavedDir = path.join(path.dirname(cfg.dbPath), "unsaved");
  const filesBefore = fs.existsSync(unsavedDir) ? fs.readdirSync(unsavedDir).length : 0;
  const sent = [];
  const fakeIo = { to: () => ({ emit: (ev, data) => sent.push([ev, data]) }) };
  const g = new Game({ pin: "9998", quiz: { title: "Disk full", questions: [sq[0]] }, quizId: null, io: fakeIo, hostId: hostA.id, maxPlayers: 10 });
  g.addPlayer({ id: "sock-1" }, "Keeper");
  g.qIndex = 0;
  const realClose = store.sessions.close;
  store.sessions.close = () => { throw new Error("SQLITE_FULL: database or disk is full"); };
  const realErr = console.error; console.error = () => {};
  try { g.end(); } finally { store.sessions.close = realClose; console.error = realErr; }
  const fin = sent.find(([ev]) => ev === "final")?.[1];
  check("a failed results write tells the host and hides the download", fin?.saved === false && fin.sessionId === null, JSON.stringify(fin));
  const keptFiles = fs.existsSync(unsavedDir) ? fs.readdirSync(unsavedDir) : [];
  const kept = keptFiles.length > filesBefore ? JSON.parse(fs.readFileSync(path.join(unsavedDir, keptFiles.sort().at(-1)), "utf8")) : null;
  check("a copy of the unsaved results is kept beside the database", kept?.standings?.[0]?.name === "Keeper" && kept.title === "Disk full", JSON.stringify(kept)?.slice(0, 160));
  const okSent = [];
  const g2 = new Game({ pin: "9997", quiz: { title: "Fine", questions: [sq[0]] }, quizId: null, io: { to: () => ({ emit: (ev, d) => okSent.push([ev, d]) }) }, hostId: hostA.id, maxPlayers: 10 });
  g2.addPlayer({ id: "sock-2" }, "Fine");
  g2.qIndex = 0;
  g2.end();
  check("a normal game end reports its results as saved", okSent.find(([ev]) => ev === "final")?.[1]?.saved === true);

  /* Self-paced: in progress shows in /api/health, and shutdown saves answered attempts. */
  const tq = await (await fetch(base + "/api/quizzes", { method: "POST", headers: { ...jsonHdr, Cookie: cookie },
    body: JSON.stringify({ title: "Restart safe", deliveryMode: "selfpaced", questions: [{ q: "A", t: 20, opts: ["x", "y"], correct: 0 }, { q: "B", t: 20, opts: ["x", "y"], correct: 1 }] }) })).json();
  const st = await (await fetch(base + "/api/selfpaced/" + tq.shareToken + "/start", { method: "POST", headers: jsonHdr, body: JSON.stringify({ name: "Midway" }) })).json();
  await fetch(base + "/api/selfpaced/attempts/" + st.attemptId + "/answer", { method: "POST", headers: jsonHdr, body: JSON.stringify({ answer: 0, qIndex: st.question.qIndex }) });
  const hBefore = await (await fetch(base + "/api/health")).json();
  check("/api/health counts self-paced attempts in progress", hBefore.attempts >= 1, JSON.stringify(hBefore));
  const saved = attempts.flush();
  const mid = attempts.get(st.attemptId);
  const midSession = mid?.sessionId ? store.sessions.get(mid.sessionId, hostA.id) : null;
  check("shutdown saves an unfinished attempt that answered something", saved >= 1 && midSession?.ended_at && midSession.results[0]?.name === "Midway", JSON.stringify(midSession)?.slice(0, 160));
  const hAfter = await (await fetch(base + "/api/health")).json();
  check("a saved attempt no longer holds up a deploy", hAfter.attempts < hBefore.attempts, JSON.stringify(hAfter));
}

/* ---- 2026-12-12 review fixes and Christmas theme ---- */
{
  const { Game, cleanAvatar } = await import("../server/game.js");
  const { verifyPassword, hashPassword, MAX_PASSWORD_CHARS } = await import("../server/auth.js");
  const vm = await import("node:vm");

  /* Christmas theme across quizzes, self-paced metadata, live state, avatar Santa hat and i18n. */
  const xmasQuiz = await (await fetch(base + "/api/quizzes", {
    method: "POST", headers: { ...jsonHdr, Cookie: cookie },
    body: JSON.stringify({ title: "Xmas Quiz", theme: "xmas", deliveryMode: "selfpaced", questions: [{ q: "Ho?", t: 20, opts: ["Yes", "No"], correct: 0 }] })
  })).json();
  check("theme xmas round-trips through quiz create", xmasQuiz.theme === "xmas", JSON.stringify(xmasQuiz));
  const xmasMeta = await (await fetch(base + "/api/selfpaced/" + xmasQuiz.shareToken)).json();
  check("self-paced quiz metadata includes theme xmas", xmasMeta.theme === "xmas", JSON.stringify(xmasMeta));
  check("avatar Santa hat slot (h: 6) is accepted and h: 7 clamps to 0",
    cleanAvatar({ h: 6 }).h === 6 && cleanAvatar({ h: 7 }).h === 0,
    JSON.stringify([cleanAvatar({ h: 6 }), cleanAvatar({ h: 7 })]));

  const loc = {};
  vm.runInNewContext(fs.readFileSync(new URL("../public/js/locales.js", import.meta.url), "utf8"), { window: loc });
  const newKeys = ["host.themeXmas", "err.pw_long"];
  const missingNew = ["en", "fr", "de", "es", "el", "pt", "ro"].flatMap(l => newKeys.filter(k => !loc.FQ_LOCALES[l][k]).map(k => l + ":" + k));
  check("Christmas theme and new error strings exist in all seven languages", !missingNew.length, missingNew.join(", "));

  /* R2: password cap and tightened global JSON body limit. */
  const storedHash = hashPassword("short-pass-123");
  check("verifyPassword rejects oversized passwords without stalling", verifyPassword("x".repeat(MAX_PASSWORD_CHARS + 1), storedHash) === false);
  const bigBody = await fetch(base + "/api/login", {
    method: "POST", headers: jsonHdr,
    body: JSON.stringify({ email: "a@b.c", password: "x".repeat(600000) })
  });
  check("global JSON limit rejects multi-hundred-KB auth payloads with 413", bigBody.status === 413, "got " + bigBody.status);

  /* R3: submitAnswer rejects late answers past the 250ms grace window. */
  const lateGame = new Game({
    pin: "9996",
    quiz: { title: "Late check", theme: "xmas", questions: [{ type: "single", q: "Q", t: 20, opts: ["a", "b"], correct: 0 }] },
    quizId: null, io: { to: () => ({ emit: () => {} }) }, hostId: hostA.id, maxPlayers: 10, persist: false
  });
  const lateP = lateGame.addPlayer({ id: "late-sock" }, "Late");
  lateGame.start();
  check("live game state includes quiz theme for players", lateGame.publicState(lateGame.players.get(lateP.playerId)).theme === "xmas");
  lateGame.questionEndsAt = Date.now() - 500;
  const lateRes = lateGame.submitAnswer(lateP.playerId, 0);
  lateGame.destroy();
  check("submitAnswer rejects answers past the server deadline grace window", lateRes.code === "too_late", JSON.stringify(lateRes));

  /* R7: invalid categoryId returns 400 cat_invalid on POST and PUT. */
  const badCatPost = await fetch(base + "/api/quizzes", {
    method: "POST", headers: { ...jsonHdr, Cookie: cookie },
    body: JSON.stringify({ title: "Bad cat", categoryId: 999999, questions: [{ q: "Q", t: 20, opts: ["a", "b"], correct: 0 }] })
  });
  const badCatPut = await fetch(base + "/api/quizzes/" + xmasQuiz.id, {
    method: "PUT", headers: { ...jsonHdr, Cookie: cookie },
    body: JSON.stringify({ title: "Bad cat", categoryId: 999999, questions: [{ q: "Q", t: 20, opts: ["a", "b"], correct: 0 }] })
  });
  check("invalid categoryId returns 400 cat_invalid instead of 500",
    badCatPost.status === 400 && (await badCatPost.json()).code === "cat_invalid" &&
    badCatPut.status === 400 && (await badCatPut.json()).code === "cat_invalid",
    badCatPost.status + "/" + badCatPut.status);

  /* R10: deleting a host immediately disconnects their active sockets. */
  const tempHost = await (await fetch(base + "/api/admin/hosts", {
    method: "POST", headers: { ...jsonHdr, Cookie: adminCookie },
    body: JSON.stringify({ email: "delhost@smoke.test", maxPlayers: 50 })
  })).json();
  const invToken = tempHost.inviteLink.split("/").pop();
  const tooLongInv = await fetch(base + "/api/invite/" + invToken + "/complete", {
    method: "POST", headers: jsonHdr,
    body: JSON.stringify({ password: "p".repeat(MAX_PASSWORD_CHARS + 1) })
  });
  check("invite completion rejects oversized password with pw_long",
    tooLongInv.status === 400 && (await tooLongInv.json()).code === "pw_long", "got " + tooLongInv.status);
  await fetch(base + "/api/invite/" + invToken + "/complete", {
    method: "POST", headers: jsonHdr,
    body: JSON.stringify({ password: "temp-host-pass-123" })
  });
  const thLogin = await fetch(base + "/api/login", {
    method: "POST", headers: { ...jsonHdr, "X-Forwarded-For": "10.0.0.99" },
    body: JSON.stringify({ email: "delhost@smoke.test", password: "temp-host-pass-123" })
  });
  const thCookie = cookieOf(thLogin);
  const thSock = ioc(base, { extraHeaders: { Cookie: thCookie }, transports: ["websocket"] });
  await new Promise(r => thSock.on("connect", r));
  const thDisconnected = new Promise(r => thSock.on("disconnect", () => r(true)));
  await fetch(base + "/api/admin/hosts/" + tempHost.host.id, { method: "DELETE", headers: { Cookie: adminCookie } });
  const wasCut = await Promise.race([thDisconnected, sleep(2000).then(() => false)]);
  check("deleting a host disconnects their live socket", wasCut === true);
  thSock.disconnect();
}

/* ---- done ---- */
players.forEach(p => p.socket.disconnect());
hostSocket.disconnect();
smtpSink.close();
server.close();
fs.rmSync(tmp, { recursive: true, force: true });

console.log("\n" + (failures ? failures + " CHECK(S) FAILED" : "all checks passed"));
process.exit(failures ? 1 : 0);
