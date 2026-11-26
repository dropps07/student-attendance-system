const express = require('express');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 5001;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-attendance-secret-change-in-production';
const DB_PATH = path.join(__dirname, '..', 'data', 'db.json');
const SEED_PATH = path.join(__dirname, '..', 'data', 'seed.json');

app.use(express.json());

// Serve the frontend (client/) as static files, so the site loads on port 5000.
app.use(express.static(path.join(__dirname, '..', 'client')));

// ---------- tiny JSON datastore ----------
// No database server needed: data lives in data/db.json, created from
// data/seed.json on first run (demo passwords are hashed at that point).
let db = null;

function seedAttendance(seed) {
  // 10 recent weekdays of realistic history, so reports show data immediately.
  const dates = [
    '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19',
    '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26',
  ];
  const records = [];
  let n = 0;
  dates.forEach((date, di) => {
    seed.subjects.forEach((sub, subi) => {
      seed.students.forEach((s, si) => {
        const status =
          (di + si + subi * 2) % 9 === 0
            ? 'absent'
            : (di * 2 + si + subi) % 7 === 0
              ? 'late'
              : 'present';
        records.push({
          id: `seed-${n++}`,
          studentId: s.id,
          subjectId: sub.id,
          date,
          status,
          markedBy: 'u1',
        });
      });
    });
  });
  return records;
}

function loadDb() {
  if (fs.existsSync(DB_PATH)) {
    db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    return;
  }
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
  seed.users = seed.users.map(({ password, ...rest }) => ({
    ...rest,
    passwordHash: bcrypt.hashSync(password, 10),
  }));
  seed.attendance = seedAttendance(seed);
  db = seed;
  saveDb();
}

function saveDb() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

loadDb();

// ---------- helpers ----------
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, studentId: u.studentId || null };
}

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required.' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) {
      return res.status(403).json({ error: 'Not allowed for your role.' });
    }
    next();
  };
}

function attendancePercent(records) {
  if (!records.length) return 0;
  const present = records.filter((r) => r.status === 'present').length;
  const late = records.filter((r) => r.status === 'late').length;
  return Math.round(((present + late * 0.5) / records.length) * 100);
}

// ---------- auth ----------
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.users.find((u) => u.email === email);
  if (!user || !bcrypt.compareSync(password || '', user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const token = jwt.sign(
    { id: user.id, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  res.json({ token, user: publicUser(user) });
});

app.get('/api/me', authenticate, (req, res) => {
  const user = db.users.find((u) => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  res.json({ user: publicUser(user) });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'student-attendance-system' });
});

// ---------- shared data ----------
app.get('/api/subjects', authenticate, (req, res) => res.json(db.subjects));

app.get('/api/students', authenticate, requireRole('faculty'), (req, res) => {
  res.json(db.students);
});

// ---------- faculty: mark attendance ----------
app.get('/api/attendance', authenticate, requireRole('faculty'), (req, res) => {
  const { subjectId, date } = req.query;
  let records = db.attendance;
  if (subjectId) records = records.filter((r) => r.subjectId === subjectId);
  if (date) records = records.filter((r) => r.date === date);
  res.json(records);
});

app.post('/api/attendance', authenticate, requireRole('faculty'), (req, res) => {
  const { subjectId, date, records } = req.body;
  if (!subjectId || !date || !Array.isArray(records) || !records.length) {
    return res.status(400).json({ error: 'subjectId, date and records are required.' });
  }
  if (!db.subjects.find((s) => s.id === subjectId)) {
    return res.status(400).json({ error: 'Unknown subject.' });
  }
  let saved = 0;
  for (const r of records) {
    if (!db.students.find((s) => s.id === r.studentId)) continue;
    if (!['present', 'absent', 'late'].includes(r.status)) continue;
    // One record per student per subject per date — update it if it exists.
    const existing = db.attendance.find(
      (a) => a.studentId === r.studentId && a.subjectId === subjectId && a.date === date
    );
    if (existing) {
      existing.status = r.status;
    } else {
      db.attendance.push({
        id: `a${Date.now()}${saved}`,
        studentId: r.studentId,
        subjectId,
        date,
        status: r.status,
        markedBy: req.user.id,
      });
    }
    saved++;
  }
  saveDb();
  res.status(201).json({ message: `Attendance saved for ${saved} students.`, saved });
});

// ---------- faculty: reports ----------
app.get('/api/reports/summary', authenticate, requireRole('faculty'), (req, res) => {
  const summary = db.students.map((s) => {
    const perSubject = db.subjects.map((sub) => {
      const records = db.attendance.filter(
        (a) => a.studentId === s.id && a.subjectId === sub.id
      );
      return {
        subjectId: sub.id,
        subject: `${sub.code} — ${sub.name}`,
        total: records.length,
        percent: attendancePercent(records),
      };
    });
    const all = db.attendance.filter((a) => a.studentId === s.id);
    return {
      studentId: s.id,
      code: s.code,
      name: s.name,
      overall: attendancePercent(all),
      perSubject,
    };
  });
  res.json(summary);
});

app.get('/api/reports/export', authenticate, requireRole('faculty'), (req, res) => {
  const rows = [['Student Code', 'Student Name', 'Subject', 'Classes Held', 'Attendance %']];
  for (const s of db.students) {
    for (const sub of db.subjects) {
      const records = db.attendance.filter(
        (a) => a.studentId === s.id && a.subjectId === sub.id
      );
      rows.push([s.code, s.name, `${sub.code} ${sub.name}`, records.length, attendancePercent(records)]);
    }
  }
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="attendance-report.csv"');
  res.send(csv);
});

// ---------- student: my attendance ----------
app.get('/api/my-attendance', authenticate, requireRole('student'), (req, res) => {
  const user = db.users.find((u) => u.id === req.user.id);
  const student = db.students.find((s) => s.id === (user && user.studentId));
  if (!student) {
    return res.status(404).json({ error: 'No student record linked to this account.' });
  }
  const perSubject = db.subjects.map((sub) => {
    const records = db.attendance.filter(
      (a) => a.studentId === student.id && a.subjectId === sub.id
    );
    return {
      subjectId: sub.id,
      subject: `${sub.code} — ${sub.name}`,
      total: records.length,
      present: records.filter((r) => r.status === 'present').length,
      late: records.filter((r) => r.status === 'late').length,
      absent: records.filter((r) => r.status === 'absent').length,
      percent: attendancePercent(records),
    };
  });
  const all = db.attendance.filter((a) => a.studentId === student.id);
  const recent = [...all]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 20)
    .map((r) => {
      const sub = db.subjects.find((s) => s.id === r.subjectId);
      return {
        date: r.date,
        subject: sub ? `${sub.code} ${sub.name}` : r.subjectId,
        status: r.status,
      };
    });
  res.json({ student, overall: attendancePercent(all), perSubject, recent });
});

app.listen(PORT, () => {
  console.log(`Attendance system running on http://localhost:${PORT}`);
});
