import { randomUUID, randomInt } from "node:crypto";
import { SCORING } from "./config.js";
import { store } from "./db.js";
import {
  cleanName,
  isValidEmail,
  evaluateAnswer,
  logEntry,
  optionText,
  publicQuestion,
  shuffledOrder, isOptionIndex, keepUnsaved } from "./game.js";

/* The self-paced player flow, deliberately kept separate from Game/Rooms in
   server/game.js: no lobby, no shared clock, no sockets, one player per
   attempt. Reuses the same question schema, evaluateAnswer(), and the same
   sessions/results persistence (and so the same host dashboard) as a live
   game, but scores flatly - correct is worth SCORING.BASE, nothing more -
   since there's no shared countdown to race against and streaks don't mean
   much when nobody's watching in real time. */

class Attempt {
  constructor({ quiz, quizId, hostId, name, email }) {
    this.id = randomUUID();
    this.quiz = quiz;
    this.quizId = quizId;
    this.hostId = hostId;
    this.name = name;
    this.email = email;
    this.qIndex = -1;
    this.optOrder = null;
    this.score = 0;
    this.correctCount = 0;
    this.answered = 0;
    this.log = [];
    this.finished = false;
    this.createdAt = Date.now();
    this.touchedAt = Date.now();
    /* The sessions row is only opened when the attempt finishes (see
       finish()), so an unauthenticated start that never answers costs
       memory for a few minutes at most and never a row in the database. */
    this.sessionId = null;
  }

  get total() { return this.quiz.questions.length; }
  get current() { return this.qIndex >= 0 && this.qIndex < this.total ? this.quiz.questions[this.qIndex] : null; }

  touch() { this.touchedAt = Date.now(); }

  /* Moves to the next question (or to the end) and returns the wire-safe
     question payload for whatever comes next, or null once the quiz is
     done. Called once at start (qIndex -1 -> 0) and once after every
     answer is scored. */
  advance() {
    this.qIndex++;
    const q = this.current;
    if (!q) return null;
    this.optOrder = q.shuffle && q.opts?.length ? shuffledOrder(q.opts.length) : null;
    return { ...publicQuestion(q, this.optOrder), qIndex: this.qIndex };
  }

  /* A shuffled attempt shows options in `optOrder` order, so a submitted
     position has to be translated back to the question's own canonical
     index before it means anything to evaluateAnswer() - identical to the
     live Game's translateAnswer(). */
  translate(question, rawAnswer) {
    if (!question.shuffle || !this.optOrder) return rawAnswer;
    const toCanonical = shown => isOptionIndex(shown, this.optOrder.length) ? this.optOrder[shown] : shown;
    if (question.type === "multi") return Array.isArray(rawAnswer) ? rawAnswer.map(toCanonical) : rawAnswer;
    return toCanonical(rawAnswer);
  }

  /* Scores the current question and reports what the player should see for
     it, plus the next question (or a final summary when there isn't one).
     Returns { error } if the question was already answered, the payload
     doesn't fit the question's type, or `qIndex` doesn't match the question
     currently open. That last check matters specifically here: unlike the
     live Game (where a question stays open until the host advances, so a
     stray retry always lands on the same still-open question), a self-paced
     attempt advances the instant one valid answer is scored. On a flaky
     phone connection a lost response can make the client retry after the
     server has already moved on, and without this check that retry would
     silently score against whatever question came next instead. */
  answer(rawAnswer, qIndex) {
    const q = this.current;
    if (!q || this.finished) return { error: "This attempt is already finished.", code: "attempt_finished" };
    if (qIndex != null && Number(qIndex) !== this.qIndex) {
      return { error: "That question has already moved on. Refresh to see where you are.", code: "stale_question" };
    }

    const evaluated = evaluateAnswer(q, this.translate(q, rawAnswer));
    if (!evaluated.valid) return { error: "Invalid answer.", code: "invalid_answer" };

    const points = evaluated.correct === true ? SCORING.BASE : 0;
    this.touch();
    this.answered++;
    if (evaluated.correct === true) { this.score += points; this.correctCount++; }
    this.log.push(logEntry(q, evaluated));

    const feedback = feedbackFor(q, evaluated, points);
    const next = this.advance();
    if (!next) this.finish();
    return { ...feedback, next, done: !next, score: this.score, correctCount: this.correctCount, answered: this.answered };
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    const standing = { name: this.name, email: this.email, score: this.score, correctCount: this.correctCount, answered: this.answered, log: this.log };
    try {
      const pin = "SP" + String(randomInt(1000, 10000));
      this.sessionId = store.sessions.open(pin, this.quizId, this.quiz.title, this.hostId, "selfpaced");
      store.sessions.close(this.sessionId, [standing], this.quiz.questions.map(q => q.q));
    } catch (err) {
      console.error("Could not save results for self-paced attempt", this.id, err.message);
      keepUnsaved("selfpaced", { attemptId: this.id, quizId: this.quizId, hostId: this.hostId, title: this.quiz.title, endedAt: new Date().toISOString(), questions: this.quiz.questions.map(q => q.q), standings: [standing] });
    }
  }

  summary() {
    return { score: this.score, correctCount: this.correctCount, answered: this.answered, total: this.total };
  }
}

/* Per-question feedback for the answering player: which of their own answer
   fields make sense depends on the type, same split as the live Game's
   resultFor(), just without any room-relative rank (there's no room). */
function feedbackFor(question, evaluated, points) {
  if (question.type === "text") return { correct: null, points: 0 };
  if (question.type === "numeric") {
    return { correct: evaluated.correct, points, target: question.target, distance: evaluated.distance };
  }
  if (question.type === "multi") {
    return { correct: evaluated.correct, points, correctTexts: question.correct.map(i => optionText(question, i)) };
  }
  return { correct: evaluated.correct, points, correctText: optionText(question, question.correct) };
}

/* Ceilings on unfinished attempts. A share link is handed to a whole class,
   so the per-quiz cap is generous, but without one a script holding a link
   could pile up attempts until the process hit PM2's memory limit and
   restarted, ending every live game on the box. */
const MAX_ACTIVE_PER_QUIZ = 1500;
const MAX_ACTIVE_TOTAL = 5000;
const FINISHED_KEEP_MS = 15 * 60 * 1000;
const ABANDONED_AFTER_MS = 3 * 60 * 60 * 1000;
const IN_PROGRESS_MS = 15 * 60 * 1000;

export class Attempts {
  constructor() {
    this.attempts = new Map();
    /* quizId -> { stamp, quiz }. Every attempt on a quiz shares one parsed
       copy instead of each holding its own. */
    this.quizCache = new Map();
    this.active = new Map(); // quizId -> unfinished attempt count
    this.sweeper = setInterval(() => this.sweep(), 10 * 60 * 1000);
    this.sweeper.unref?.();
  }

  /* Rejects a name/email the same way Game.addPlayer() would, so a
     self-paced attempt can't start without an identity the host asked for. */
  start(quiz, rawName, rawEmail) {
    const name = cleanName(rawName);
    if (!name) return { error: "Add your name to start.", code: "name_required" };
    const email = String(rawEmail || "").trim().toLowerCase();
    if (quiz.joinMode === "name_email" && !isValidEmail(email)) {
      return { error: "This quiz needs your email to start.", code: "email_required" };
    }

    if (!quiz.questions.length) return { error: "That quiz has no usable questions.", code: "quiz_empty" };

    if (this.activeTotal() >= MAX_ACTIVE_TOTAL || (this.active.get(quiz.id) || 0) >= MAX_ACTIVE_PER_QUIZ) {
      return { error: "This quiz is very busy right now. Try again in a few minutes.", code: "selfpaced_busy" };
    }

    const attempt = new Attempt({
      quiz: this.shared(quiz),
      quizId: quiz.id,
      hostId: quiz.host_id,
      name,
      email: isValidEmail(email) ? email : null
    });
    this.attempts.set(attempt.id, attempt);
    this.active.set(quiz.id, (this.active.get(quiz.id) || 0) + 1);
    const question = attempt.advance();
    return { attemptId: attempt.id, total: attempt.total, question };
  }

  get(id) { return this.attempts.get(id); }

  /* Unfinished attempts with activity in the last 15 minutes. /api/health
     reports this so a deploy waits for them; one idle for longer has walked
     away and is saved by flush() on shutdown instead. */
  inProgress(now = Date.now()) {
    let n = 0;
    for (const a of this.attempts.values()) if (!a.finished && a.touchedAt > now - IN_PROGRESS_MS) n++;
    return n;
  }

  /* On shutdown: save every unfinished attempt that answered something, as
     the sweep would have, so a restart never silently drops one. */
  flush() {
    let n = 0;
    for (const a of this.attempts.values()) {
      if (!a.finished && a.answered > 0) { a.finish(); n++; }
    }
    return n;
  }

  activeTotal() {
    let n = 0;
    for (const c of this.active.values()) n += c;
    return n;
  }

  shared(quiz) {
    const stamp = `${quiz.updated_at}|${quiz.questions.length}|${quiz.title}|${quiz.joinMode}|${quiz.gapSeconds}|${quiz.theme}`;
    const hit = this.quizCache.get(quiz.id);
    if (hit && hit.stamp === stamp) return hit.quiz;
    this.quizCache.set(quiz.id, { stamp, quiz });
    return quiz;
  }

  /* Called by the answer route once an attempt completes, so a finished
     attempt stops counting against the caps straight away. */
  release(attempt) {
    if (attempt.released) return;
    attempt.released = true;
    const n = (this.active.get(attempt.quizId) || 1) - 1;
    if (n > 0) this.active.set(attempt.quizId, n); else this.active.delete(attempt.quizId);
  }

  /* Mirrors the live game's own rule (see the comment on store.sessions.close
     in server/db.js): a session that's abandoned without the player ever
     engaging shouldn't land in history at all. An attempt that answered at
     least one question gets persisted as-is, mid-quiz, same as it would if
     they'd finished; one that never got past the join screen is just
     dropped, so the open session row it started never picks up an
     ended_at and is excluded from every stats query automatically. */
  sweep() {
    const now = Date.now();
    for (const [id, a] of this.attempts) {
      const cutoff = now - (a.finished ? FINISHED_KEEP_MS : ABANDONED_AFTER_MS);
      if (a.touchedAt < cutoff) {
        if (!a.finished && a.answered > 0) a.finish();
        this.release(a);
        this.attempts.delete(id);
      }
    }
    for (const id of this.quizCache.keys()) if (!this.active.has(id)) this.quizCache.delete(id);
  }
}
