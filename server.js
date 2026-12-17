require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const Database = require("better-sqlite3");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ADMIN_KEY = process.env.ADMIN_KEY;
if (!ADMIN_KEY || ADMIN_KEY.length < 20) {
  console.error("Set ADMIN_KEY in .env to a random secret of at least 20 characters.");
  process.exit(1);
}

const dbFile = path.resolve(process.env.DATABASE_FILE || "./data/secret-santa.sqlite");
fs.mkdirSync(path.dirname(dbFile), { recursive: true });
const db = new Database(dbFile);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  code_hash TEXT NOT NULL UNIQUE,
  wishlist TEXT NOT NULL DEFAULT '',
  avoid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS assignments (
  giver_id INTEGER PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL UNIQUE REFERENCES participants(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(giver_id <> recipient_id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO settings(key, value) VALUES ('draw_started', '0');
`);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

const getSetting = (key) => db.prepare("SELECT value FROM settings WHERE key=?").get(key)?.value;
const setSetting = (key, value) => db.prepare(
  "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
).run(key, String(value));
const clean = (v, max = 100) => String(v ?? "").trim().slice(0, max);
const normalize = (v) => clean(v, 100).normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ");
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const safeEqual = (a, b) => {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
};
function admin(req, res, next) {
  const supplied = req.get("x-admin-key") || "";
  if (!safeEqual(supplied, ADMIN_KEY)) return res.status(401).json({ error: "Organizer key is incorrect." });
  next();
}
function participantFrom(req) {
  const name = clean(req.body?.name ?? req.query?.name, 100);
  const code = clean(req.body?.code ?? req.query?.code, 80);
  if (!name || !code) return null;
  const p = db.prepare("SELECT * FROM participants WHERE normalized_name=?").get(normalize(name));
  if (!p || !safeEqual(p.code_hash, sha(code))) return null;
  return p;
}
function randomCode() {
  return "SS-" + crypto.randomBytes(5).toString("hex").toUpperCase();
}
function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function makeDerangement(ids) {
  // A shuffled cyclic offset is always a derangement and one-to-one.
  const giverOrder = shuffled(ids);
  const offset = crypto.randomInt(1, ids.length);
  const recipients = giverOrder.slice(offset).concat(giverOrder.slice(0, offset));
  return giverOrder.map((giver, i) => [giver, recipients[i]]);
}

app.get("/api/status", (req, res) => {
  const count = db.prepare("SELECT COUNT(*) AS n FROM participants").get().n;
  res.json({ count, drawStarted: getSetting("draw_started") === "1" });
});

app.get("/api/admin/participants", admin, (req, res) => {
  const rows = db.prepare("SELECT id,name,wishlist,avoid FROM participants ORDER BY id").all();
  res.json({ participants: rows, drawStarted: getSetting("draw_started") === "1" });
});

app.post("/api/admin/participants", admin, (req, res) => {
  if (getSetting("draw_started") === "1") return res.status(409).json({ error: "The draw has started. The participant list is locked." });
  const names = Array.isArray(req.body.names) ? req.body.names : [];
  if (!names.length) return res.status(400).json({ error: "Add at least two names." });
  if (names.length % 2 !== 0) return res.status(400).json({ error: "Your office group size must be even." });
  if (names.length < 2 || names.length > 500) return res.status(400).json({ error: "Group size must be between 2 and 500." });

  const cleaned = names.map(n => clean(n, 100)).filter(Boolean);
  if (cleaned.length !== names.length) return res.status(400).json({ error: "One or more names are blank." });
  const normalized = cleaned.map(normalize);
  if (new Set(normalized).size !== normalized.length) return res.status(400).json({ error: "Duplicate names found. Each colleague must have a unique name." });
  if (db.prepare("SELECT COUNT(*) AS n FROM participants").get().n > 0) {
    return res.status(409).json({ error: "Participants already exist. Clear the group before importing a new list." });
  }

  const insert = db.prepare("INSERT INTO participants(name,normalized_name,code_hash) VALUES(?,?,?)");
  const codes = [];
  const tx = db.transaction(() => {
    for (const name of cleaned) {
      let code;
      do { code = randomCode(); }
      while (db.prepare("SELECT 1 FROM participants WHERE code_hash=?").get(sha(code)));
      insert.run(name, normalize(name), sha(code));
      codes.push({ name, code });
    }
  });
  tx();
  res.json({ message: "Participants added. Save and distribute each private code.", codes });
});

app.post("/api/admin/clear", admin, (req, res) => {
  db.transaction(() => {
    db.prepare("DELETE FROM assignments").run();
    db.prepare("DELETE FROM participants").run();
    setSetting("draw_started", "0");
  })();
  res.json({ message: "Participant list cleared." });
});

app.get("/api/admin/assignments", admin, (req, res) => {
  if (getSetting("draw_started") !== "1") {
    return res.status(409).json({ error: "Start the draw before viewing assignments." });
  }
  const assignments = db.prepare(`
    SELECT giver.name AS giver_name, recipient.name AS recipient_name
    FROM assignments a
    JOIN participants giver ON giver.id = a.giver_id
    JOIN participants recipient ON recipient.id = a.recipient_id
    ORDER BY giver.name COLLATE NOCASE
  `).all();
  res.json({ assignments });
});

app.post("/api/admin/draw", admin, (req, res) => {
  if (getSetting("draw_started") === "1") return res.status(409).json({ error: "The draw has already started. Assignments cannot be regenerated." });
  const ids = db.prepare("SELECT id FROM participants ORDER BY id").all().map(x => x.id);
  if (ids.length < 2 || ids.length % 2 !== 0) return res.status(400).json({ error: "Add an even group of at least two colleagues first." });
  const pairs = makeDerangement(ids);
  const tx = db.transaction(() => {
    const insert = db.prepare("INSERT INTO assignments(giver_id,recipient_id) VALUES(?,?)");
    pairs.forEach(([giver, recipient]) => insert.run(giver, recipient));
    setSetting("draw_started", "1");
  });
  tx();
  res.json({ message: `Secret Santa draw started for ${ids.length} colleagues. Assignments are locked.` });
});

app.get("/api/admin/codes.csv", admin, (req, res) => {
  // Codes are deliberately not stored in recoverable form. The organizer downloads them once
  // immediately after adding participants; this endpoint therefore cannot re-display codes.
  res.status(410).json({ error: "For security, private codes are shown only once when names are first imported. Keep the downloaded copy safe." });
});

app.post("/api/participant/lookup", (req, res) => {
  const p = participantFrom(req);
  if (!p) return res.status(403).json({ error: "Name or participant code is incorrect. Ask the organizer for your private code." });
  const drawStarted = getSetting("draw_started") === "1";
  const assigned = Boolean(db.prepare("SELECT 1 FROM assignments WHERE giver_id=?").get(p.id));
  res.json({
    name: p.name,
    wishlist: p.wishlist,
    avoid: p.avoid,
    drawStarted,
    assigned
  });
});

app.post("/api/participant/reveal", (req, res) => {
  const p = participantFrom(req);
  if (!p) return res.status(403).json({ error: "Name or participant code is incorrect." });
  if (getSetting("draw_started") !== "1") return res.status(409).json({ error: "The organizer has not started the draw yet." });
  if (!p.wishlist.trim()) return res.status(400).json({ error: "Add your gift wishlist before revealing your recipient." });
  const assignment = db.prepare(`
    SELECT recipient.name AS recipient_name, recipient.wishlist AS recipient_wishlist, recipient.avoid AS recipient_avoid
    FROM assignments a JOIN participants recipient ON recipient.id=a.recipient_id
    WHERE a.giver_id=?
  `).get(p.id);
  if (!assignment) return res.status(404).json({ error: "Your assignment is not available. Please contact the organizer." });
  res.json({
    recipient: {
      name: assignment.recipient_name,
      wishlist: assignment.recipient_wishlist,
      avoid: assignment.recipient_avoid
    }
  });
});

app.post("/api/participant/wishlist", (req, res) => {
  const p = participantFrom(req);
  if (!p) return res.status(403).json({ error: "Name or participant code is incorrect." });
  const wishlist = clean(req.body.wishlist, 1500);
  const avoid = clean(req.body.avoid, 500);
  db.prepare("UPDATE participants SET wishlist=?,avoid=? WHERE id=?").run(wishlist, avoid, p.id);
  res.json({ message: "Your wishlist has been saved." });
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`Secret Santa running at http://localhost:${PORT}`));
