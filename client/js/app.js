const $ = (id) => document.getElementById(id);

let currentUser = null;
let students = [];
let subjects = [];
let rosterStatus = {};

async function api(path, options = {}) {
  const token = localStorage.getItem('att_token');
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showView(name) {
  ['login-view', 'faculty-view', 'student-view'].forEach((id) => {
    $(id).classList.toggle('hidden', id !== name);
  });
  $('user-box').classList.toggle('hidden', name === 'login-view');
}

function setUser(user) {
  currentUser = user;
  $('user-name').textContent = user.name;
  $('user-role').textContent = user.role;
}

// ---------- login ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('login-error');
  err.classList.add('hidden');
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: $('login-email').value.trim(),
        password: $('login-password').value,
      }),
    });
    localStorage.setItem('att_token', data.token);
    setUser(data.user);
    enterApp();
  } catch (ex) {
    err.textContent = ex.message;
    err.classList.remove('hidden');
  }
});

$('logout-btn').addEventListener('click', () => {
  localStorage.removeItem('att_token');
  currentUser = null;
  showView('login-view');
});

async function enterApp() {
  if (currentUser.role === 'faculty') {
    showView('faculty-view');
    await loadFacultyData();
  } else {
    showView('student-view');
    await loadStudentData();
  }
}

// ---------- faculty ----------
async function loadFacultyData() {
  subjects = await api('/api/subjects');
  students = await api('/api/students');
  $('mark-subject').innerHTML = subjects
    .map((s) => `<option value="${s.id}">${s.code} — ${s.name}</option>`)
    .join('');
  $('mark-date').value = new Date().toISOString().slice(0, 10);
  await loadReport();
}

$('load-roster-btn').addEventListener('click', async () => {
  const subjectId = $('mark-subject').value;
  const date = $('mark-date').value;
  if (!subjectId || !date) return;
  let existing = [];
  try {
    existing = await api(`/api/attendance?subjectId=${subjectId}&date=${date}`);
  } catch (e) {
    existing = [];
  }
  rosterStatus = {};
  students.forEach((s) => {
    const found = existing.find((r) => r.studentId === s.id);
    rosterStatus[s.id] = found ? found.status : 'present';
  });
  $('roster-body').innerHTML = students
    .map(
      (s) => `<tr>
        <td>${s.code}</td>
        <td>${s.name}</td>
        <td><div class="status-btns" data-student="${s.id}">
          ${['present', 'absent', 'late']
            .map(
              (st) =>
                `<button type="button" class="status-btn ${rosterStatus[s.id] === st ? 'on-' + st : ''}" data-status="${st}">${st[0].toUpperCase() + st.slice(1)}</button>`
            )
            .join('')}
        </div></td>
      </tr>`
    )
    .join('');
  $('roster-table').classList.remove('hidden');
  $('save-attendance-btn').classList.remove('hidden');
  $('mark-msg').classList.add('hidden');
});

$('roster-body').addEventListener('click', (e) => {
  const btn = e.target.closest('.status-btn');
  if (!btn) return;
  const wrap = btn.parentElement;
  const studentId = wrap.dataset.student;
  rosterStatus[studentId] = btn.dataset.status;
  wrap.querySelectorAll('.status-btn').forEach((b) => {
    b.className = 'status-btn' + (b.dataset.status === rosterStatus[studentId] ? ' on-' + b.dataset.status : '');
  });
});

$('save-attendance-btn').addEventListener('click', async () => {
  const msg = $('mark-msg');
  msg.classList.add('hidden');
  try {
    const records = Object.entries(rosterStatus).map(([studentId, status]) => ({ studentId, status }));
    const result = await api('/api/attendance', {
      method: 'POST',
      body: JSON.stringify({
        subjectId: $('mark-subject').value,
        date: $('mark-date').value,
        records,
      }),
    });
    msg.textContent = result.message;
    msg.className = 'success';
    await loadReport();
  } catch (ex) {
    msg.textContent = ex.message;
    msg.className = 'error';
  }
  msg.classList.remove('hidden');
});

async function loadReport() {
  const summary = await api('/api/reports/summary');
  $('report-wrap').innerHTML = `
    <table>
      <thead><tr><th>Roll No</th><th>Name</th><th>Overall</th>${subjects.map((s) => `<th>${s.code}</th>`).join('')}</tr></thead>
      <tbody>
        ${summary
          .map(
            (row) => `<tr>
              <td>${row.code}</td>
              <td>${row.name}</td>
              <td class="${row.overall < 75 ? 'low' : 'good'}">${row.overall}%</td>
              ${row.perSubject.map((p) => `<td class="${p.percent < 75 ? 'low' : ''}">${p.percent}%</td>`).join('')}
            </tr>`
          )
          .join('')}
      </tbody>
    </table>
    <p class="muted" style="margin-top:10px">Below 75% is shown in red.</p>`;
}

$('refresh-report-btn').addEventListener('click', loadReport);

$('export-btn').addEventListener('click', async () => {
  const token = localStorage.getItem('att_token');
  const res = await fetch('/api/reports/export', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return;
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'attendance-report.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});

// ---------- student ----------
async function loadStudentData() {
  const data = await api('/api/my-attendance');
  $('student-title').textContent = `My Attendance — ${data.student.name}`;
  const warn = data.overall < 75;
  $('student-summary').innerHTML = `
    <div class="stat-card ${warn ? 'warn' : ''}">
      <div class="big ${warn ? 'low' : 'good'}">${data.overall}%</div>
      <div class="label">Overall attendance</div>
      ${warn ? '<div class="detail">Below 75% — you are at risk of being debarred.</div>' : ''}
    </div>
    ${data.perSubject
      .map(
        (s) => `<div class="stat-card ${s.percent < 75 ? 'warn' : ''}">
          <div class="big ${s.percent < 75 ? 'low' : 'good'}">${s.percent}%</div>
          <div class="label">${s.subject}</div>
          <div class="detail">${s.present} present · ${s.late} late · ${s.absent} absent / ${s.total} classes</div>
        </div>`
      )
      .join('')}`;
  $('recent-body').innerHTML = data.recent
    .map(
      (r) => `<tr>
        <td>${r.date}</td>
        <td>${r.subject}</td>
        <td><span class="pill ${r.status}">${r.status}</span></td>
      </tr>`
    )
    .join('');
}

// ---------- boot ----------
(async function init() {
  const token = localStorage.getItem('att_token');
  if (!token) {
    showView('login-view');
    return;
  }
  try {
    const data = await api('/api/me');
    setUser(data.user);
    enterApp();
  } catch (e) {
    localStorage.removeItem('att_token');
    showView('login-view');
  }
})();
