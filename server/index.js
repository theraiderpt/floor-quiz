import http from "node:http";
import crypto from "node:crypto";
import express from "express";
import compression from "compression";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { Server as IOServer } from "socket.io";
import QRCode from "qrcode";

import { config, PUBLIC_DIR } from "./config.js";
import { store } from "./db.js";
import { Rooms, DEMO_PIN, sanitiseQuiz, cleanName } from "./game.js";
import { DEMO_QUIZ } from "./demo.js";
import { Attempts } from "./selfpaced.js";
import { sendInviteEmail, mailEnabled } from "./mail.js";
import { hashPassword, verifyPassword, randomToken, MAX_PASSWORD_CHARS } from "./auth.js";
import { saveImageUpload, searchGiphy, saveGiphyGif, migrateGiphyImages, sweepOrphanUploads } from "./media.js";
import { sessionCsv, csvFilename, emailSessionResults } from "./results.js";

const app = express();
const server = http.createServer(app);
const io = new IOServer(server, {
  pingInterval: 20000,
  pingTimeout: 25000,
  /* Applies to every socket, anonymous players included, so keep it small.
     Questions carry only a short image URL (server/media.js), and a saved
     quiz is loaded by id on the server; 256KB still fits an inline
     100-question quiz for the ad-hoc case. */
  maxHttpBufferSize: 256 * 1024
});
const rooms = new Rooms(io);
const attempts = new Attempts();

/* Caddy sits in front, so trust exactly one proxy hop for client IPs. */
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(compression());
/* Keep the global JSON limit tight so auth and gameplay routes cannot be fed
   multi-megabyte bodies (which would stall synchronous scrypt or JSON parsing).
   Only the base64 image upload endpoint needs 8mb (a 4MB GIF is ~5.3MB base64). */
const smallJson = express.json({ limit: "512kb" });
const uploadJson = express.json({ limit: "8mb" });
app.use((req, res, next) => (req.path === "/api/uploads/image" ? uploadJson : smallJson)(req, res, next));
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        fontSrc: ["'self'"],
        /* data: for the tiny inline QR code and file-picker preview; Giphy's
           CDN only for the thumbnails in the host's GIF search panel (a picked
           GIF is copied to /uploads, see server/media.js). */
        imgSrc: ["'self'", "data:", "https://*.giphy.com"],
        /* 'self' alone doesn't cover the websocket on older Safari, so name
           the public origin's ws/wss form explicitly rather than allowing
           every host. */
        connectSrc: ["'self'", ...(config.publicUrl ? [config.publicUrl.replace(/^http/, "ws")] : ["ws:", "wss:"])],
        /* YouTube embeds in a question (the privacy-enhanced domain, which
           sets no cookies until the video is played). Nothing else may frame. */
        frameSrc: ["https://www.youtube-nocookie.com"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginEmbedderPolicy: false
  })
);

const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
/* Express 4 ignores a rejected async handler, which becomes an unhandled
   rejection and kills the process. Wrap the async routes in this. */
const safe = fn => (req, res) =>
  Promise.resolve(fn(req, res)).catch(err => {
    console.error(req.method, req.path, "failed:", err.message);
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong.", code: "server" });
  });

/* Best effort: a failed audit write must never block the action it records. */
function audit(actor, action, detail) {
  try { store.audit.add(actor, action, detail); } catch (err) { console.error("audit write failed:", err.message); }
}

/* Rejects , ; < > " as well: nodemailer reads a comma as a second recipient. */
const isEmail = s => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(s);

/* ---------------------------------------------------------------- auth --- */
/* Two roles, one signed cookie. Admin accounts manage hosts/categories/the
   question bank; host accounts build and run quizzes. Password hashing lives
   in ./auth.js (node:crypto scrypt, no native dependency to compile). */

const COOKIE = "fq_auth";
const INVITE_TTL_MS = 48 * 60 * 60 * 1000;

function newInvite(hostId) {
  store.invites.revokeOpen(hostId); // an earlier unused link must not outlive a fresh one
  const token = randomToken();
  store.invites.create(hostId, token, new Date(Date.now() + INVITE_TTL_MS).toISOString());
  return `${config.publicUrl || ""}/invite/${token}`;
}
const emailInvite = (email, link) => sendInviteEmail(email, link, INVITE_TTL_MS / 3600000);

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = crypto.createHmac("sha256", config.sessionSecret).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function verify(token) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [body, mac] = token.split(".");
  const expected = crypto.createHmac("sha256", config.sessionSecret).update(body).digest("base64url");
  const a = Buffer.from(mac || "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function currentAuth(req) {
  return verify(readCookie(req.headers.cookie, COOKIE));
}

/* A short fingerprint of the stored password hash, carried in the cookie.
   Resetting a password (invite re-issue, create-admin.mjs) changes it, which
   kills every cookie minted before the reset instead of leaving a stolen one
   valid for the rest of its 12 hours. */
const credTag = account => crypto.createHash("sha256").update(String(account.password_hash || "")).digest("hex").slice(0, 16);

function hostFromPayload(payload) {
  const host = payload?.role === "host" ? store.hosts.get(payload.id) : null;
  return host && host.status === "active" && payload.tag === credTag(host) ? host : null;
}

function adminFromPayload(payload) {
  const admin = payload?.role === "admin" ? store.admins.get(payload.id) : null;
  return admin && payload.tag === credTag(admin) ? admin : null;
}

/* Keyed off the real request scheme, not NODE_ENV. Hard-coding Secure in
   production would make login fail silently in the window between the site
   coming up on port 80 and certbot issuing the certificate, because the
   browser accepts the response and then discards the cookie. `trust proxy`
   means req.secure already reflects X-Forwarded-Proto. */
function setAuthCookie(req, res, payload) {
  const token = sign({ ...payload, exp: Date.now() + 12 * 60 * 60 * 1000 });
  const secure = req.secure ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${12 * 60 * 60}; SameSite=Lax${secure}`
  );
}

function clearAuthCookie(req, res) {
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${secure}`);
}

function requireHost(req, res, next) {
  const host = hostFromPayload(currentAuth(req));
  if (!host) return res.status(401).json({ error: "Sign in first.", code: "auth" });
  req.hostAccount = { id: host.id, email: host.email, maxPlayers: host.max_players };
  next();
}

function requireAdmin(req, res, next) {
  const admin = adminFromPayload(currentAuth(req));
  if (!admin) return res.status(401).json({ error: "Sign in first.", code: "auth" });
  req.admin = { id: admin.id, email: admin.email };
  next();
}

/* Per-account failure throttle on top of the per-IP one, so a guesser
   rotating IPs still can't hammer one mailbox. Failures only; a success
   clears the count. */
const ACCOUNT_FAIL_LIMIT = 10;
const ACCOUNT_FAIL_WINDOW_MS = 15 * 60 * 1000;
const accountFails = new Map(); // "role:email" -> { count, resetAt }
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of accountFails) if (v.resetAt <= now) accountFails.delete(k);
}, ACCOUNT_FAIL_WINDOW_MS).unref();

const accountLocked = key => {
  const f = accountFails.get(key);
  return Boolean(f && f.resetAt > Date.now() && f.count >= ACCOUNT_FAIL_LIMIT);
};
function noteLogin(key, ok) {
  if (ok) return accountFails.delete(key);
  const f = accountFails.get(key);
  if (f && f.resetAt > Date.now()) f.count++;
  else accountFails.set(key, { count: 1, resetAt: Date.now() + ACCOUNT_FAIL_WINDOW_MS });
}
const lockedReply = res => res.status(429).json({ error: "Too many attempts. Wait fifteen minutes.", code: "rate_login" });

/* Verified against when the account is unknown, to equalise response time. */
const DUMMY_HASH = hashPassword(randomToken());

/* skipSuccessfulRequests: a whole floor of hosts signing in from one office
   NAT must not lock each other out; only failures count against the IP. */
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait fifteen minutes.", code: "rate_login" }
});
const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait fifteen minutes.", code: "rate_login" }
});
const resetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait fifteen minutes.", code: "rate_login" }
});
const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait fifteen minutes.", code: "rate_login" }
});

app.post("/api/login", loginLimiter, (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const given = String(req.body?.password || "");
  if (accountLocked("host:" + email)) return lockedReply(res);
  const host = store.hosts.getByEmail(email);
  const hash = host?.password_hash || DUMMY_HASH;
  const passwordOk = verifyPassword(given, hash); // always runs, so timing doesn't reveal which emails exist
  if (!host || host.status !== "active" || !host.password_hash || !passwordOk) {
    noteLogin("host:" + email, false);
    return res.status(401).json({ error: "That email or password is not right.", code: "bad_login" });
  }
  noteLogin("host:" + email, true);
  setAuthCookie(req, res, { role: "host", id: host.id, tag: credTag(host) });
  res.json({ ok: true });
});

/* Always answers ok straight away, so neither the body nor the timing tells a
   caller which emails are hosts. With mail configured the fresh link goes only
   to the host's own mailbox (that is the proof of ownership); otherwise, or if
   sending fails, the account is flagged for an admin to send one by hand. */
const RESET_MAIL_COOLDOWN_MIN = 10; // per host, kept in the database so a restart can't reset it

app.post("/api/request-reset", resetRequestLimiter, (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  res.json({ ok: true });
  if (!isEmail(email)) return;
  /* The reply is already sent, so nothing here may throw: an unhandled
     rejection would take the whole process (and any live room) down. */
  try {
    const host = store.hosts.getByEmail(email);
    if (!host || !["invited", "active"].includes(host.status)) return;
    if (!mailEnabled) return void store.hosts.requestReset(email);
    if (store.hosts.mailedWithin(host.id, RESET_MAIL_COOLDOWN_MIN)) return;
    store.hosts.markMailed(host.id);
    emailInvite(email, newInvite(host.id))
      .then(ok => { if (!ok) store.hosts.requestReset(email); })
      .catch(err => console.error("reset mail failed:", err.message));
  } catch (err) {
    console.error("request-reset failed:", err.message);
  }
});

app.post("/api/logout", (req, res) => { clearAuthCookie(req, res); res.json({ ok: true }); });

app.get("/api/me", (req, res) => {
  const host = hostFromPayload(currentAuth(req));
  res.json(host ? { host: true, email: host.email } : { host: false });
});

app.post("/api/admin/login", adminLoginLimiter, (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const given = String(req.body?.password || "");
  if (accountLocked("admin:" + email)) return lockedReply(res);
  const admin = store.admins.getByEmail(email);
  const passwordOk = verifyPassword(given, admin?.password_hash || DUMMY_HASH);
  if (!admin || !passwordOk) {
    noteLogin("admin:" + email, false);
    return res.status(401).json({ error: "That email or password is not right.", code: "bad_login" });
  }
  noteLogin("admin:" + email, true);
  audit(admin.email, "login");
  setAuthCookie(req, res, { role: "admin", id: admin.id, tag: credTag(admin) });
  res.json({ ok: true });
});

app.post("/api/admin/logout", (req, res) => { clearAuthCookie(req, res); res.json({ ok: true }); });

app.get("/api/admin/me", (req, res) => {
  const admin = adminFromPayload(currentAuth(req));
  res.json(admin ? { admin: true, email: admin.email } : { admin: false });
});

/* ------------------------------------------------------------- invites --- */
/* Public, unauthenticated: a host completes their own invite with just the
   token from the link the admin sent them. */

function inviteStatus(token) {
  const inv = store.invites.getByToken(token);
  const valid = Boolean(inv && !inv.used_at && new Date(inv.expires_at) > new Date());
  return { inv, valid };
}

app.get("/api/invite/:token", inviteLimiter, (req, res) => {
  const { inv, valid } = inviteStatus(req.params.token);
  res.json({ valid, email: valid ? inv.host_email : null });
});

app.post("/api/invite/:token/complete", inviteLimiter, (req, res) => {
  const { inv, valid } = inviteStatus(req.params.token);
  if (!valid) return res.status(400).json({ error: "That invite link is invalid or has expired.", code: "invite_invalid" });
  const password = String(req.body?.password || "");
  if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters.", code: "pw_short" });
  if (password.length > MAX_PASSWORD_CHARS) return res.status(400).json({ error: "Password is too long.", code: "pw_long" });
  store.hosts.setPassword(inv.host_id, hashPassword(password));
  store.invites.markUsed(inv.id);
  res.json({ ok: true });
});

/* --------------------------------------------------------- admin: hosts --- */

app.get("/api/admin/hosts", requireAdmin, (req, res) => res.json(store.hosts.list()));

app.post("/api/admin/hosts", requireAdmin, safe(async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!isEmail(email)) return res.status(400).json({ error: "Enter a valid email.", code: "email_invalid" });
  if (store.hosts.getByEmail(email)) return res.status(409).json({ error: "A host with that email already exists.", code: "host_exists" });
  const maxPlayers = clamp(Number(req.body?.maxPlayers) || 400, 1, 2000);
  const host = store.hosts.create(email, maxPlayers);
  audit(req.admin.email, "host_create", email);
  const inviteLink = newInvite(host.id);
  const emailed = await emailInvite(host.email, inviteLink);
  res.status(201).json({ host, inviteLink, emailed });
}));

app.post("/api/admin/hosts/:id/reinvite", requireAdmin, safe(async (req, res) => {
  const host = store.hosts.get(Number(req.params.id));
  if (!host) return res.status(404).json({ error: "No such host.", code: "no_host" });
  const inviteLink = newInvite(host.id);
  store.hosts.clearReset(host.id);
  audit(req.admin.email, "host_reinvite", host.email);
  res.json({ inviteLink, emailed: await emailInvite(host.email, inviteLink) });
}));

function disconnectHost(id) {
  for (const s of io.sockets.sockets.values()) {
    if (s.data.hostId === id) { s.data.isHost = false; s.disconnect(true); }
  }
}

app.patch("/api/admin/hosts/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const host = store.hosts.get(id);
  if (!host) return res.status(404).json({ error: "No such host.", code: "no_host" });
  if (req.body?.maxPlayers != null) {
    const max = clamp(Number(req.body.maxPlayers) || 400, 1, 2000);
    store.hosts.updateQuota(id, max);
    audit(req.admin.email, "host_quota", `${host.email}: ${max}`);
  }
  if (["active", "disabled"].includes(req.body?.status)) {
    store.hosts.setStatus(id, req.body.status);
    audit(req.admin.email, req.body.status === "disabled" ? "host_disable" : "host_enable", host.email);
    /* Cut a disabled host's live connections now rather than at their next click. */
    if (req.body.status === "disabled") disconnectHost(id);
  }
  res.json(store.hosts.get(id));
});

app.delete("/api/admin/hosts/:id", requireAdmin, (req, res) => {
  const host = store.hosts.get(Number(req.params.id));
  const ok = host ? store.hosts.remove(host.id) : false;
  if (ok) {
    disconnectHost(host.id);
    audit(req.admin.email, "host_delete", host.email);
  }
  res.json({ ok });
});

/* ---------------------------------------------------- admin: categories --- */

app.get("/api/admin/categories", requireAdmin, (req, res) => res.json(store.categories.list()));

app.post("/api/admin/categories", requireAdmin, (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: "Name a category.", code: "cat_name" });
  try {
    const created = store.categories.create(name);
    audit(req.admin.email, "category_create", name);
    res.status(201).json(created);
  } catch {
    res.status(409).json({ error: "That category already exists.", code: "cat_exists" });
  }
});

app.delete("/api/admin/categories/:id", requireAdmin, (req, res) => {
  const cat = store.categories.get(Number(req.params.id));
  const ok = cat ? store.categories.remove(cat.id) : false;
  if (ok) audit(req.admin.email, "category_delete", cat.name);
  res.json({ ok });
});

/* ---------------------------------------------------- admin: bank & overview --- */

app.get("/api/admin/bank", requireAdmin, (req, res) =>
  res.json(store.bank.list(req.query.category ? Number(req.query.category) : null, req.query.q || null))
);

app.post("/api/admin/bank", requireAdmin, (req, res) => {
  const categoryId = Number(req.body?.categoryId);
  if (!store.categories.get(categoryId)) return res.status(400).json({ error: "Pick a valid category.", code: "cat_invalid" });
  const q = String(req.body?.q || "").trim().slice(0, 200);
  const opts = (Array.isArray(req.body?.opts) ? req.body.opts : [])
    .map(o => String(o || "").trim().slice(0, 120)).filter(Boolean).slice(0, 4);
  if (!q || opts.length < 2) return res.status(400).json({ error: "Add question text and at least two options.", code: "bank_incomplete" });
  const t = clamp(Number(req.body?.t) || 20, 5, 120);
  const correct = clamp(Number(req.body?.correct) || 0, 0, opts.length - 1);
  const created = store.bank.create(categoryId, q, t, opts, correct);
  audit(req.admin.email, "bank_create", q);
  res.status(201).json(created);
});

app.delete("/api/admin/bank/:id", requireAdmin, (req, res) => {
  const q = store.bank.get(Number(req.params.id));
  const ok = q ? store.bank.remove(q.id) : false;
  if (ok) audit(req.admin.email, "bank_delete", q.q);
  res.json({ ok });
});

app.get("/api/admin/games", requireAdmin, (req, res) => res.json(store.sessions.listAll(100)));

/* Deletes a finished game and every player's result in it, for an erasure
   request that can't wait for the retention period. */
app.delete("/api/admin/games/:id", requireAdmin, (req, res) => {
  const s = store.sessions.get(Number(req.params.id));
  const ok = s ? store.sessions.remove(s.id) : false;
  if (ok) audit(req.admin.email, "game_delete", `${s.title} (${s.started_at.slice(0, 10)}, ${s.player_count})`);
  res.json({ ok });
});

app.get("/api/admin/audit", requireAdmin, (req, res) => res.json(store.audit.list(200)));

app.get("/api/admin/overview", requireAdmin, (req, res) => {
  const hosts = store.hosts.list();
  res.json({
    hosts: hosts.length,
    activeHosts: hosts.filter(h => h.status === "active").length,
    invitedHosts: hosts.filter(h => h.status === "invited").length,
    categories: store.categories.list().length,
    bankQuestions: store.bank.list(null, null).length,
    completedGames: store.sessions.count(),
    live: rooms.stats()
  });
});

/* ---------------------------------------------------- host-facing reads --- */

app.get("/api/categories", requireHost, (req, res) => res.json(store.categories.list()));
app.get("/api/bank", requireHost, (req, res) =>
  res.json(store.bank.list(req.query.category ? Number(req.query.category) : null, req.query.q || null))
);

/* -------------------------------------------------------------- media --- */
/* Both are host-only and rate-limited: the upload writes to disk, the
   Giphy search spends a call against our API key's quota per request. */
const mediaLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Wait a moment.", code: "rate_media" }
});

/* Disk is the shared resource here, so each host gets a daily byte budget on
   top of the per-minute rate limit. In memory: a restart resets it, which is
   fine for a guard against a runaway client or a compromised account. */
const UPLOAD_DAILY_BYTES = 60e6;
const uploadUsage = new Map(); // hostId -> { bytes, resetAt }
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of uploadUsage) if (v.resetAt <= now) uploadUsage.delete(k);
}, 60 * 60 * 1000).unref();

function uploadUsageFor(hostId) {
  const now = Date.now();
  let usage = uploadUsage.get(hostId);
  if (!usage || usage.resetAt <= now) {
    usage = { bytes: 0, resetAt: now + 24 * 60 * 60 * 1000 };
    uploadUsage.set(hostId, usage);
  }
  return usage;
}
const quotaReply = res => res.status(429).json({ error: "Daily upload limit reached. Try again tomorrow.", code: "upload_quota" });

app.post("/api/uploads/image", requireHost, mediaLimiter, async (req, res) => {
  const usage = uploadUsageFor(req.hostAccount.id);
  const claimed = typeof req.body?.dataUrl === "string" ? req.body.dataUrl.length * 0.75 : 0;
  if (usage.bytes + claimed > UPLOAD_DAILY_BYTES) return quotaReply(res);
  try {
    const url = await saveImageUpload(req.body?.dataUrl);
    usage.bytes += claimed;
    res.status(201).json({ url });
  } catch (err) {
    res.status(400).json({ error: err.message, code: err.code, ...err.vars });
  }
});

/* A picked GIF is copied to our disk so players' phones never load from Giphy. */
app.post("/api/giphy/save", requireHost, mediaLimiter, async (req, res) => {
  const usage = uploadUsageFor(req.hostAccount.id);
  if (usage.bytes >= UPLOAD_DAILY_BYTES) return quotaReply(res);
  try {
    const { url, bytes } = await saveGiphyGif(req.body?.url);
    usage.bytes += bytes;
    res.status(201).json({ url });
  } catch (err) {
    res.status(err.code === "giphy_failed" ? 502 : 400).json({ error: err.message, code: err.code || "giphy_failed", ...err.vars });
  }
});

app.get("/api/giphy/search", requireHost, mediaLimiter, async (req, res) => {
  try {
    const results = await searchGiphy(String(req.query.q || "").trim().slice(0, 100), req.query.limit);
    res.json({ data: results });
  } catch (err) {
    res.status(err.code === "giphy_no_key" ? 501 : 502).json({ error: err.message, code: err.code || "giphy_failed", ...err.vars });
  }
});

/* ------------------------------------------------------------ quizzes --- */

app.get("/api/quizzes", requireHost, (req, res) => res.json(store.quizzes.list(req.hostAccount.id)));

function parseCategoryId(raw, res) {
  if (raw == null || raw === "") return { ok: true, id: null };
  const id = Number(raw);
  if (!Number.isInteger(id) || !store.categories.get(id)) {
    res.status(400).json({ error: "Pick a valid category.", code: "cat_invalid" });
    return { ok: false, id: null };
  }
  return { ok: true, id };
}

app.post("/api/quizzes", requireHost, (req, res) => {
  const { title, questions, joinMode, gapSeconds, deliveryMode, theme } = sanitiseQuiz(req.body);
  if (!questions.length) return res.status(400).json({ error: "Add at least one usable question.", code: "quiz_empty" });
  const cat = parseCategoryId(req.body?.categoryId, res);
  if (!cat.ok) return;
  res.status(201).json(store.quizzes.create(title, questions, req.hostAccount.id, cat.id, joinMode, gapSeconds, deliveryMode, theme));
});

app.put("/api/quizzes/:id", requireHost, (req, res) => {
  const id = Number(req.params.id);
  if (!store.quizzes.get(id, req.hostAccount.id)) return res.status(404).json({ error: "No such quiz.", code: "no_quiz" });
  const { title, questions, joinMode, gapSeconds, deliveryMode, theme } = sanitiseQuiz(req.body);
  if (!questions.length) return res.status(400).json({ error: "Add at least one usable question.", code: "quiz_empty" });
  const cat = parseCategoryId(req.body?.categoryId, res);
  if (!cat.ok) return;
  res.json(store.quizzes.update(id, title, questions, cat.id, req.hostAccount.id, joinMode, gapSeconds, deliveryMode, theme));
});

app.delete("/api/quizzes/:id", requireHost, (req, res) => {
  const quiz = store.quizzes.get(Number(req.params.id), req.hostAccount.id);
  const ok = quiz ? store.quizzes.remove(quiz.id, req.hostAccount.id) : false;
  if (ok) audit(req.hostAccount.email, "quiz_delete", quiz.title);
  res.json({ ok });
});

/* ----------------------------------------------------------- sessions --- */

app.get("/api/sessions", requireHost, (req, res) => res.json(store.sessions.list(req.hostAccount.id, 40)));

app.get("/api/sessions/:id", requireHost, (req, res) => {
  const s = store.sessions.get(Number(req.params.id), req.hostAccount.id);
  if (!s) return res.status(404).json({ error: "No such session.", code: "no_session" });
  res.json(s);
});

app.get("/api/sessions/:id/csv", requireHost, (req, res) => {
  const s = store.sessions.get(Number(req.params.id), req.hostAccount.id);
  if (!s) return res.status(404).send("No such session.");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${csvFilename(s)}"`);
  res.send(sessionCsv(s, req.query.lang));
});

/* --------------------------------------------------------------- stats --- */

app.get("/api/stats/overview", requireHost, (req, res) => res.json(store.stats.overview(req.hostAccount.id)));

app.get("/api/stats/quizzes", requireHost, (req, res) => res.json(store.stats.byQuiz(req.hostAccount.id)));

/* A quiz group is addressed by the `groupKey` a /api/stats/quizzes row
   carries: a saved quiz's own id as a string, or `t:<title>` for an
   ad-hoc/deleted-quiz bucket (see store.stats.byQuiz). */
function parseGroupKey(raw, res) {
  if (typeof raw === "string" && raw.startsWith("t:")) return { quizId: null, title: raw.slice(2) };
  const quizId = Number(raw);
  if (!Number.isInteger(quizId)) { res.status(400).json({ error: "Bad quiz id.", code: "bad_id" }); return null; }
  return { quizId, title: null };
}

app.get("/api/stats/quizzes/:groupKey", requireHost, (req, res) => {
  if (!parseGroupKey(req.params.groupKey, res)) return;
  res.json(store.stats.forQuiz(req.hostAccount.id, req.params.groupKey));
});

app.get("/api/stats/quizzes/:groupKey/sessions", requireHost, (req, res) => {
  const parsed = parseGroupKey(req.params.groupKey, res);
  if (!parsed) return;
  res.json(store.stats.sessionsForQuiz(req.hostAccount.id, parsed.quizId, parsed.title));
});

app.get("/api/stats/quizzes/:groupKey/questions", requireHost, (req, res) => {
  const parsed = parseGroupKey(req.params.groupKey, res);
  if (!parsed) return;
  res.json(store.stats.questionBreakdown(req.hostAccount.id, parsed.quizId, parsed.title));
});

/* Public: the join screens show players how long their answers are kept. */
app.get("/api/privacy", (req, res) => res.json({ retentionDays: config.retentionDays }));

app.get("/api/health", (req, res) => res.json({ ok: true, games: rooms.stats().games, attempts: attempts.inProgress(), uptime: Math.round(process.uptime()) }));

/* -------------------------------------------------------- self-paced --- */
/* Public, unauthenticated: the share token itself is the access control,
   same pattern as the invite-link flow above. No socket, no lobby - see
   server/selfpaced.js for why this is a separate engine from Rooms/Game. */

/* A training room usually sits behind one office NAT, so every trainee shares
   one IP. Only the cheap-to-abuse calls are limited per IP (looking up a
   link, and starting an attempt, which opens a DB row); answers are limited
   per attempt instead, since an attempt id is an unguessable UUID. */
const selfpacedLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait a bit and try again.", code: "rate_selfpaced" }
});
const selfpacedAnswerLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  keyGenerator: req => req.params.attemptId,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Wait a bit and try again.", code: "rate_selfpaced" }
});

/* A share link dies with its owner: a disabled or deleted host's quizzes
   stop being playable, not just stop being editable. */
function sharedQuiz(token) {
  const quiz = store.quizzes.getByShareToken(token);
  const owner = quiz?.host_id != null ? store.hosts.get(quiz.host_id) : null;
  return owner && owner.status === "active" ? quiz : null;
}

app.get("/api/selfpaced/:token", selfpacedLimiter, (req, res) => {
  const quiz = sharedQuiz(req.params.token);
  if (!quiz) return res.status(404).json({ error: "That link isn't valid.", code: "link_invalid" });
  res.json({ title: quiz.title, total: quiz.questions.length, joinMode: quiz.joinMode, theme: quiz.theme });
});

app.post("/api/selfpaced/:token/start", selfpacedLimiter, (req, res) => {
  const quiz = sharedQuiz(req.params.token);
  if (!quiz) return res.status(404).json({ error: "That link isn't valid.", code: "link_invalid" });
  const result = attempts.start(quiz, req.body?.name, req.body?.email);
  if (result.error) return res.status(result.code === "selfpaced_busy" ? 429 : 400).json(result);
  res.status(201).json(result);
});

app.post("/api/selfpaced/attempts/:attemptId/answer", selfpacedAnswerLimiter, (req, res) => {
  const attempt = attempts.get(req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: "That attempt has expired. Start again.", code: "attempt_expired" });
  const result = attempt.answer(req.body?.answer, req.body?.qIndex);
  if (result.error) return res.status(400).json(result);
  if (result.done) attempts.release(attempt);
  res.json(result);
});

/* ------------------------------------------------------------- static --- */

/* Filenames are random UUIDs (server/media.js) and a question's picture
   never changes once saved, so these are safe to cache hard. */
app.use("/uploads", express.static(config.uploadsDir, { maxAge: "30d", fallthrough: true }));
app.use(express.static(PUBLIC_DIR, { maxAge: config.isProd ? "1h" : 0, extensions: ["html"] }));
/* ---- /demo: a ready-made game on PIN 1234 with no sign-in, for showing
   the tool to someone. One at a time, a small room, nothing saved, and it
   ends itself. The browser that starts it gets a short-lived pass (a signed
   cookie) that can only drive that one game. ---- */
const DEMO_HOST = "demo";
const DEMO_COOKIE = "fq_demo";
const DEMO_MAX_PLAYERS = 20;
const DEMO_MAX_MS = 30 * 60 * 1000;
const DEMO_EVENTS = new Set(["host:resume", "host:start", "host:next", "host:skip", "host:end", "host:kick"]);
let demo = null; // { token, game }
const demoLive = () => Boolean(demo && !demo.game.finished && rooms.get(DEMO_PIN) === demo.game);

const demoLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests. Wait a moment.", code: "rate_media" }
});

app.post("/api/demo/start", demoLimiter, (req, res) => {
  if (demoLive()) {
    /* The same browser reloading the page gets its own demo back. */
    if (verify(readCookie(req.headers.cookie, DEMO_COOKIE))?.demo === demo.token) return res.json({ pin: DEMO_PIN });
    return res.status(409).json({ error: "A demo is already running. Try again in a few minutes.", code: "demo_busy" });
  }
  /* A demo that just finished can still be in memory for its podium grace period. */
  if (demo?.timer) clearTimeout(demo.timer);
  const leftover = rooms.get(DEMO_PIN);
  if (leftover) rooms.remove(DEMO_PIN, leftover);
  const game = rooms.create(sanitiseQuiz(DEMO_QUIZ), null, DEMO_HOST, DEMO_MAX_PLAYERS, { pin: DEMO_PIN, persist: false });
  const timer = setTimeout(() => game.end(), DEMO_MAX_MS);
  timer.unref?.();
  const prevFinish = game.onFinish;
  game.onFinish = cancelled => { clearTimeout(timer); prevFinish?.(cancelled); };
  demo = { token: randomToken(), game, timer };
  const pass = sign({ demo: demo.token, exp: Date.now() + DEMO_MAX_MS });
  const secure = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${DEMO_COOKIE}=${encodeURIComponent(pass)}; HttpOnly; Path=/; Max-Age=${DEMO_MAX_MS / 1000}; SameSite=Lax${secure}`);
  res.status(201).json({ pin: DEMO_PIN });
});

app.get("/host", (req, res) => res.sendFile("host.html", { root: PUBLIC_DIR }));
app.get("/demo", (req, res) => res.sendFile("host.html", { root: PUBLIC_DIR }));
app.get("/admin", (req, res) => res.sendFile("admin.html", { root: PUBLIC_DIR }));
app.get("/invite/:token", (req, res) => res.sendFile("invite.html", { root: PUBLIC_DIR }));
app.get("/play", (req, res) => res.sendFile("index.html", { root: PUBLIC_DIR }));
app.get("/take/:token", (req, res) => res.sendFile("take.html", { root: PUBLIC_DIR }));
app.use((req, res) => res.status(404).sendFile("index.html", { root: PUBLIC_DIR }));

/* ----------------------------------------------------------- realtime --- */

/* WebSocket upgrades aren't covered by CORS, so a page on another origin
   could otherwise open a socket that rides the visitor's cookie. Browsers
   always send Origin on a websocket handshake; non-browser clients (the
   smoke tests) send none and pass. */
io.use((socket, next) => {
  const origin = socket.handshake.headers.origin;
  if (origin) {
    let ok = false;
    try { ok = new URL(origin).host === socket.handshake.headers.host; } catch { /* malformed Origin */ }
    if (!ok) return next(new Error("origin"));
  }
  next();
});

io.use((socket, next) => {
  /* The /demo page asks for its demo pass explicitly, so a host who is also
     signed in on that laptop still drives the demo, not their own account. */
  if (socket.handshake.auth?.demo) {
    if (demoLive() && verify(readCookie(socket.handshake.headers.cookie, DEMO_COOKIE))?.demo === demo.token) {
      socket.data.isHost = true;
      socket.data.hostId = DEMO_HOST;
      socket.data.demo = true;
    }
    return next();
  }
  const host = hostFromPayload(verify(readCookie(socket.handshake.headers.cookie, COOKIE)));
  if (host) {
    socket.data.isHost = true;
    socket.data.hostId = host.id;
    socket.data.hostMaxPlayers = host.max_players;
  }
  next();
});

/* The join link and its QR code, for a fresh lobby and for a host resuming one. */
async function joinInfo(pin) {
  const joinUrl = `${config.publicUrl || ""}/play?pin=${pin}`;
  let qr = null;
  if (config.publicUrl) {
    try {
      qr = await QRCode.toDataURL(joinUrl, { margin: 1, width: 340, color: { dark: "#10223f", light: "#ffffff" } });
    } catch { /* a missing QR is cosmetic, never fatal */ }
  }
  return { joinUrl, qr };
}

/* Live-game PINs are only four digits, so an outsider could walk the whole
   space. Failed lookups are counted per client IP (the last X-Forwarded-For
   hop is the one Caddy appended); successful joins are not, so a classroom
   behind one NAT can all join at once. */
const PIN_MISS_LIMIT = 60;
const PIN_MISS_WINDOW_MS = 60 * 1000;
const pinMisses = new Map(); // ip -> { count, resetAt }
setInterval(() => {
  const now = Date.now();
  for (const [ip, m] of pinMisses) if (m.resetAt <= now) pinMisses.delete(ip);
}, PIN_MISS_WINDOW_MS).unref();

function clientIp(socket) {
  const fwd = socket.handshake.headers["x-forwarded-for"];
  return (typeof fwd === "string" && fwd.split(",").pop().trim()) || socket.handshake.address;
}

function pinLockedOut(ip) {
  const m = pinMisses.get(ip);
  return Boolean(m && m.resetAt > Date.now() && m.count >= PIN_MISS_LIMIT);
}

function recordPinMiss(ip) {
  const m = pinMisses.get(ip);
  if (m && m.resetAt > Date.now()) m.count++;
  else pinMisses.set(ip, { count: 1, resetAt: Date.now() + PIN_MISS_WINDOW_MS });
}

io.on("connection", socket => {
  /* Every client event goes through here. `ack` is only ever a function or
     undefined (a client can put anything in that slot, and "x"?.() throws),
     and a handler that throws answers with an error instead of escaping
     socket.io as an uncaught exception, which would restart the process and
     end every live game on the box. */
  /* Token bucket per socket: a phone has no reason to emit more than a few
     events a second, and without a ceiling one connection can spin the
     event loop that every live game shares. */
  let tokens = 20, refilled = Date.now();
  const on = (event, handler) => socket.on(event, async (payload, ack) => {
    const reply = typeof ack === "function" ? ack : undefined;
    const now = Date.now();
    tokens = Math.min(20, tokens + (now - refilled) / 250);
    refilled = now;
    if (tokens < 1) return reply?.({ error: "Slow down.", code: "rate_socket" });
    tokens--;
    /* Host rights are decided at connect, so a host disabled mid-session
       would keep working until they reload. Re-check on every host event. */
    if (event.startsWith("host:") && socket.data.demo) {
      /* A demo pass drives the one demo game and nothing else: no creating
         games, no library, and it stops working once that game is over. */
      if (!DEMO_EVENTS.has(event) || !demoLive()) {
        socket.data.isHost = false;
        return reply?.({ error: "Sign in first.", code: "auth" });
      }
    } else if (event.startsWith("host:") && socket.data.isHost) {
      const h = store.hosts.get(socket.data.hostId);
      if (!h || h.status !== "active") {
        socket.data.isHost = false;
        return reply?.({ error: "Sign in first.", code: "auth" });
      }
    }
    try {
      await handler(payload, reply);
    } catch (err) {
      console.error(`socket ${event} failed:`, err);
      reply?.({ error: "Something went wrong.", code: "server" });
    }
  });

  /* ---- host side ---- */

  on("host:create", async (payload, ack) => {
    if (!socket.data.isHost) return ack?.({ error: "Sign in first.", code: "auth" });
    /* Only stamp the session with a quizId this host actually owns. */
    const ownedQuiz = payload?.quizId ? store.quizzes.get(payload.quizId, socket.data.hostId) : null;
    /* A saved quiz is run from the database copy, so the payload stays tiny;
       an inline quiz is only for the ad-hoc, never-saved case. */
    const quiz = sanitiseQuiz(ownedQuiz || payload?.quiz);
    if (!quiz.questions.length) return ack?.({ error: "That quiz has no usable questions.", code: "quiz_empty" });
    if (ownedQuiz?.deliveryMode === "selfpaced") {
      return ack?.({ error: "This quiz is set to self-paced. Share its link instead of opening a live lobby.", code: "quiz_is_selfpaced" });
    }
    const ownedQuizId = ownedQuiz ? payload.quizId : null;
    let game;
    try {
      game = rooms.create(quiz, ownedQuizId, socket.data.hostId, socket.data.hostMaxPlayers);
      game.onSaved = sessionId => { emailSessionResults(sessionId, game.hostId); };
    } catch (err) {
      return ack?.({ error: err.message, code: err.code });
    }
    socket.join(game.room);
    socket.join(game.hostRoom);
    socket.data.pin = game.pin;

    const { joinUrl, qr } = await joinInfo(game.pin);
    ack?.({ pin: game.pin, joinUrl, qr, state: game.publicState() });
    game.broadcastLobby();
  });

  /* A host socket that reconnects (network blip, laptop sleep, page
     reload) is a brand new socket outside the game's rooms, so the
     projector froze and every host:* event answered "no game". This puts
     it back, only for the account that created the game, and hands over
     whatever the room is currently looking at. */
  on("host:resume", async (payload, ack) => {
    if (!socket.data.isHost) return ack?.({ error: "Sign in first.", code: "auth" });
    const game = rooms.get(String(payload?.pin ?? "").trim());
    if (!game || game.hostId !== socket.data.hostId) {
      return ack?.({ error: "That game is no longer running.", code: "no_game" });
    }
    socket.join(game.room);
    socket.join(game.hostRoom);
    socket.data.pin = game.pin;
    game.hostBack();
    const { joinUrl, qr } = await joinInfo(game.pin);
    ack?.({
      pin: game.pin,
      joinUrl,
      qr,
      title: game.quiz.title,
      theme: game.quiz.theme,
      total: game.total,
      state: game.publicState(),
      answered: { answered: game.answers.size, connected: game.connectedCount() },
      reveal: game.phase === "reveal" ? game.lastReveal : null,
      scores: game.phase === "scores" ? game.lastScores : null,
      final: game.finished ? game.lastFinal : null
    });
    if (game.phase === "lobby") game.broadcastLobby();
  });

  const hostGame = () => {
    const g = rooms.get(socket.data.pin);
    return socket.data.isHost && g ? g : null;
  };

  on("host:start", (_, ack) => {
    const g = hostGame();
    if (!g) return ack?.({ error: "No game.", code: "no_game" });
    /* Evaluate first. `ack?.(g.start())` would skip the call entirely
       whenever the client emitted without a callback. */
    const ok = g.start();
    ack?.({ ok });
  });

  on("host:next", (_, ack) => {
    const g = hostGame();
    if (!g) return ack?.({ error: "No game.", code: "no_game" });
    const ok = g.next();
    ack?.({ ok });
  });

  on("host:skip", (_, ack) => {
    const g = hostGame();
    if (!g) return ack?.({ error: "No game.", code: "no_game" });
    g.closeQuestion();
    ack?.({ ok: true });
  });

  on("host:end", (_, ack) => {
    const g = hostGame();
    if (!g) return ack?.({ error: "No game.", code: "no_game" });
    g.end();
    ack?.({ ok: true });
  });

  on("host:kick", (payload, ack) => {
    const { playerId } = payload ?? {};
    const g = hostGame();
    if (!g) return ack?.({ error: "No game.", code: "no_game" });
    const p = g.players.get(playerId);
    if (p?.socketId) {
      io.to(p.socketId).emit("kicked");
      /* Without this the kicked phone stayed in the game room, kept
         receiving room broadcasts, and kept a playerId on its socket. */
      const kicked = io.sockets.sockets.get(p.socketId);
      if (kicked) {
        kicked.leave(g.room);
        delete kicked.data.pin;
        delete kicked.data.playerId;
      }
      rooms.playerIndex.delete(p.socketId);
    }
    if (p) g.ban(p);
    g.players.delete(playerId);
    g.answers.delete(playerId);
    g.broadcastLobby();
    g.broadcastState();
    if (g.phase === "question") {
      io.to(g.hostRoom).emit("answered", { answered: g.answers.size, connected: g.connectedCount() });
      g.closeIfAllAnswered();
    }
    ack?.({ ok: true });
  });

  /* ---- player side ---- */

  /* `payload ?? {}` rather than a destructuring default: the default only
     covers undefined, so emit("player:join", null) used to throw here and
     take the whole process (and every live game) down. */
  on("player:join", (payload, ack) => {
    const { pin, name, playerId, email, avatar, device } = payload ?? {};
    const pinText = String(pin ?? "").trim().slice(0, 8);
    const ip = clientIp(socket);
    if (pinLockedOut(ip)) return ack?.({ error: "Too many wrong PINs. Wait a minute.", code: "rate_pin" });
    /* One identity per connection: otherwise a single socket can loop
       player:join and fill a lobby with fakes. A reconnect that presents
       the same playerId is still fine. */
    if (socket.data.playerId && playerId !== socket.data.playerId) {
      return ack?.({ error: "Already in a game.", code: "already_joined" });
    }
    const game = rooms.get(pinText);
    if (!game) {
      recordPinMiss(ip);
      return ack?.({ error: `No game running on PIN ${pinText}.`, code: "no_pin", pin: pinText });
    }

    const res = game.addPlayer(socket, cleanName(name), playerId, email, avatar, device);
    if (res.error) return ack?.({ error: res.error, code: res.code });

    socket.join(game.room);
    socket.data.pin = game.pin;
    socket.data.playerId = res.player.id;
    rooms.playerIndex.set(socket.id, { pin: game.pin, playerId: res.player.id });

    ack?.({
      playerId: res.player.id,
      name: res.player.name,
      avatar: res.player.avatar,
      rejoined: res.rejoined,
      score: res.player.score,
      /* Personalised: a rejoin mid-question needs this player's own shuffled
         option order (taps are mapped back through it) and whether they
         already answered. */
      state: game.publicState(res.player)
    });
    game.broadcastLobby();
    game.broadcastState();
  });

  on("player:answer", (payload, ack) => {
    const { answer } = payload ?? {};
    const game = rooms.get(socket.data.pin);
    if (!game || !socket.data.playerId) return ack?.({ error: "Not in a game.", code: "not_in_game" });
    const outcome = game.submitAnswer(socket.data.playerId, answer);
    ack?.(outcome);
  });

  socket.on("disconnect", () => {
    const ref = rooms.playerIndex.get(socket.id);
    rooms.playerIndex.delete(socket.id);
    const game = rooms.get(socket.data.pin);
    if (!game) return;
    if (socket.data.isHost && game.hostId === socket.data.hostId) {
      game.hostLeft((io.sockets.adapter.rooms.get(game.hostRoom)?.size || 0) > 0);
    }
    if (ref) {
      game.markDisconnected(socket.id);
      game.broadcastLobby();
      game.broadcastState();
      /* The one player everyone was waiting on may be the one who just left. */
      game.closeIfAllAnswered();
    }
  });
});

/* -------------------------------------------------------------- boot ---- */

server.listen(config.port, config.host, () => {
  console.log(`CX Quiz listening on http://${config.host}:${config.port} (${config.env})`);
  if (config.publicUrl) console.log(`Players join at ${config.publicUrl}`);
});

/* Copy any remaining Giphy pictures first, so the sweep sees the new files referenced. */
const uploadSweep = () => migrateGiphyImages()
  .catch(err => console.error("giphy migration failed:", err.message))
  .then(sweepOrphanUploads)
  .catch(err => console.error("upload sweep failed:", err.message));
setTimeout(uploadSweep, 60 * 1000).unref();
setInterval(uploadSweep, 24 * 60 * 60 * 1000).unref();

function purgeOldResults() {
  try {
    const n = store.sessions.purgeOlderThan(config.retentionDays);
    if (n) audit("system", "retention_purge", n);
  } catch (err) {
    console.error("retention purge failed:", err.message);
  }
}
setTimeout(purgeOldResults, 30 * 1000).unref();
setInterval(purgeOldResults, 24 * 60 * 60 * 1000).unref();

function shutdown(signal) {
  console.log(`${signal} received, closing.`);
  try {
    const n = attempts.flush();
    if (n) console.log(`saved ${n} unfinished self-paced attempt(s) before exit`);
  } catch (err) {
    console.error("could not save self-paced attempts on exit:", err.message);
  }
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

export { app, server, io, rooms, attempts };
