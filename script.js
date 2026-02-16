/*
  Single-file SMIS demo
  - Saves data in localStorage
  - Seeded sample users, courses, and offerings
  - Register / Login, enroll in offerings (handles capacity & waitlist)
  - Admin (admin@uni.edu) can create course offerings
  NOTE: This is a demo only, not secure.
*/

/* ---------- Utilities ---------- */
const uid = () => 'id_' + Math.random().toString(36).slice(2,10);
const now = () => new Date().toISOString();
const storageKey = k => 'smis_demo_' + k;

/* ---------- Data helpers ---------- */
function load(key, fallback) {
  const raw = localStorage.getItem(storageKey(key));
  return raw ? JSON.parse(raw) : fallback;
}
function save(key, data) {
  localStorage.setItem(storageKey(key), JSON.stringify(data));
}

/* ---------- Models & Seed ---------- */
function seedIfNeeded(){
  if(localStorage.getItem(storageKey('inited'))) return;

  // users: admin and sample student
  const users = [
    { id: uid(), email: 'admin@uni.edu', password: 'admin', role: 'admin', created_at: now() },
    { id: uid(), email: 'alice@student.edu', password: 'password', role: 'student', created_at: now() }
  ];
  save('users', users);

  // students
  const students = [
    { id: uid(), user_id: users[1].id, student_number: 'S100001', first_name: 'Alice', last_name: 'Student', program: 'Computer Science', admitted_on: '2024-09-01' }
  ];
  save('students', students);

  // courses
  const courses = [
    { id: uid(), code: 'CS101', title: 'Intro to Programming', credits: 3 },
    { id: uid(), code: 'MATH101', title: 'Calculus I', credits: 3 },
    { id: uid(), code: 'CSC111', title: 'Intro to Javascript', credits: 4 }
  ];
  save('courses', courses);

  // terms
  const terms = [
    { id: uid(), code: '2026-FALL', name: 'Fall 2026', start_date: '2026-09-01', end_date: '2026-12-20' }
  ];
  save('terms', terms);

  // offerings
  const offerings = [
    { id: uid(), course_id: courses[0].id, term_id: terms[0].id, section_code: 'A', instructor: 'Prof. Oak', capacity: 2, schedule: 'Tue/Thu 09:00-10:30' },
    { id: uid(), course_id: courses[1].id, term_id: terms[0].id, section_code: 'A', instructor: 'Dr. Math', capacity: 1, schedule: 'Mon/Wed 11:00-12:30' },
    { id: uid(), course_id: courses[2].id, term_id: terms[0].id, section_code: 'A', instructor: 'Prof. Ayomide', capacity: 1, schedule: 'Mon/Wed 8:00-10:30' }
  ];
  save('offerings', offerings);

  // enrollments & waitlist (empty)
  save('enrollments', []);
  save('waitlist', []);

  // no current user
  save('currentUser', null);

  localStorage.setItem(storageKey('inited'), '1');
}

/* ---------- Auth & Current User ---------- */
function getCurrentUser(){ return load('currentUser', null); }
function setCurrentUser(user){ save('currentUser', user); renderAll(); }
function logout(){ setCurrentUser(null); alert('Logged out'); }

/* ---------- Data accessors ---------- */
const DB = {
  users: () => load('users', []),
  students: () => load('students', []),
  courses: () => load('courses', []),
  terms: () => load('terms', []),
  offerings: () => load('offerings', []),
  enrollments: () => load('enrollments', []),
  waitlist: () => load('waitlist', [])
};

/* ---------- Auth operations ---------- */
function register({ first_name, last_name, email, password }) {
  const users = DB.users();
  if(users.find(u => u.email === email)) return { error: 'Email already registered' };
  const user = { id: uid(), email, password, role: 'student', created_at: now() };
  users.push(user);
  save('users', users);
  const students = DB.students();
  const snum = 'S' + (100000 + students.length + 1);
  students.push({ id: uid(), user_id: user.id, student_number: snum, first_name, last_name, program: '', admitted_on: now() });
  save('students', students);
  setCurrentUser({ id: user.id, email: user.email, role: user.role });
  return { ok: true, user };
}

function login({ email, password }) {
  const user = DB.users().find(u => u.email === email && u.password === password);
  if(!user) return { error: 'Invalid credentials' };
  setCurrentUser({ id: user.id, email: user.email, role: user.role });
  return { ok: true, user };
}

/* ---------- Enrollment logic ---------- */
function getOfferingEnrollCount(offeringId){
  return DB.enrollments().filter(e => e.offering_id === offeringId && e.status === 'enrolled').length;
}
function getOfferingWaitlistLength(offeringId){
  return DB.waitlist().filter(w => w.offering_id === offeringId).length;
}

function enroll(student_number, offering_id){
  const students = DB.students();
  const student = students.find(s => s.student_number === student_number || s.user_id === (getCurrentUser()?.id));
  if(!student) return { error: 'Student not found. Provide your student number or login.' };

  const offerings = DB.offerings();
  const offering = offerings.find(o => o.id === offering_id);
  if(!offering) return { error: 'Offering not found' };

  const enrollments = DB.enrollments();
  if(enrollments.find(e => e.student_id === student.id && e.offering_id === offering_id)) {
    return { error: 'Already enrolled or on waitlist for this offering' };
  }

  const enrolledCount = getOfferingEnrollCount(offering_id);
  if(enrolledCount < offering.capacity){
    // add enrolled
    enrollments.push({ id: uid(), student_id: student.id, offering_id, status: 'enrolled', enrolled_at: now() });
    save('enrollments', enrollments);
    return { ok: true, status: 'enrolled', message: 'Enrolled successfully' };
  } else {
    // add to waitlist
    const waitlist = DB.waitlist();
    const position = getOfferingWaitlistLength(offering_id) + 1;
    waitlist.push({ id: uid(), offering_id, student_id: student.id, position, created_at: now() });
    save('waitlist', waitlist);
    // also create a record in enrollments with status waitlisted (for easy listing)
    enrollments.push({ id: uid(), student_id: student.id, offering_id, status: 'waitlisted', enrolled_at: now() });
    save('enrollments', enrollments);
    return { ok: true, status: 'waitlisted', position, message: 'Offering full — added to waitlist' };
  }
}

/* ---------- Admin: create offering ---------- */
function createOffering({ course_id, term_id, section_code, instructor, capacity, schedule }){
  const current = getCurrentUser();
  if(!current || current.role !== 'admin') return { error: 'Only admin can create offerings' };
  const offerings = DB.offerings();
  const newO = { id: uid(), course_id, term_id, section_code, instructor, capacity: Number(capacity), schedule };
  offerings.push(newO);
  save('offerings', offerings);
  return { ok:true, offering:newO };
}

/* ---------- Rendering ---------- */
function renderAuthBox(){
  const authBox = document.getElementById('authBox');
  const current = getCurrentUser();
  if(current){
    const userInfo = DB.users().find(u => u.id === current.id) || current;
    const student = DB.students().find(s => s.user_id === current.id);
    authBox.innerHTML = `
      <div class="small">Signed in as <strong>${current.email}</strong> (${current.role})</div>
      ${student ? `<div class="small">Student #: <strong>${student.student_number}</strong></div>` : ''}
      <div style="margin-top:8px">
        <button id="logoutBtn" class="btn small">Logout</button>
        ${current.role==='admin' ? `<button id="adminPanelBtn" class="btn small" style="margin-left:8px">Admin: New Offering</button>` : ''}
      </div>
    `;
    document.getElementById('logoutBtn').onclick = () => { logout(); };
    if(current.role==='admin') document.getElementById('adminPanelBtn').onclick = showCreateOfferingForm;
  } else {
    authBox.innerHTML = `
      <div class="small muted">Sign in or register</div>
      <div style="margin-top:8px">
        <button id="showLogin" class="btn small">Login / Register</button>
      </div>
    `;
    document.getElementById('showLogin').onclick = showAuthForms;
  }
}

function renderMyEnrollments(){
  const box = document.getElementById('myEnrollmentsBox');
  const current = getCurrentUser();
  if(!current){
    box.innerHTML = '<div class="small muted">Sign in to view your enrollments</div>';
    return;
  }
  const student = DB.students().find(s => s.user_id === current.id);
  if(!student) { box.innerHTML = '<div class="small muted">No student profile found</div>'; return; }

  const enrolls = DB.enrollments().filter(e => e.student_id === student.id);
  if(enrolls.length === 0){
    box.innerHTML = '<div class="small muted">No enrollments yet</div>';
    return;
  }

  const offerings = DB.offerings();
  const courses = DB.courses();
  let html = '<h3 class="small">My Enrollments</h3><table><thead><tr><th>Course</th><th>Section</th><th>Status</th></tr></thead><tbody>';
  enrolls.forEach(e => {
    const o = offerings.find(x => x.id === e.offering_id) || {};
    const c = courses.find(x => x.id === o.course_id) || {};
    html += `<tr><td>${c.code || '—'} ${c.title || ''}</td><td>${o.section_code || ''}</td><td>${e.status}</td></tr>`;
  });
  html += '</tbody></table>';
  box.innerHTML = html;
}

/* ---------- Main views ---------- */
function showAuthForms(){
  const main = document.getElementById('main');
  main.innerHTML = `
    <h2>Login</h2>
    <div class="form">
      <label>Email <input id="loginEmail" type="email"/></label>
      <label>Password <input id="loginPassword" type="password"/></label>
      <button id="loginBtn" class="btn">Login</button>
    </div>
    <hr/>
    <h2>Register (student)</h2>
    <div class="form">
      <label>First name <input id="regFirst" /></label>
      <label>Last name <input id="regLast" /></label>
      <label>Email <input id="regEmail" type="email" /></label>
      <label>Password <input id="regPassword" type="password" /></label>
      <button id="regBtn" class="btn">Register</button>
    </div>
  `;
  document.getElementById('loginBtn').onclick = () => {
    const res = login({ email: document.getElementById('loginEmail').value.trim(), password: document.getElementById('loginPassword').value });
    if(res.error) return alert(res.error);
    alert('Logged in as ' + res.user.email);
    renderAll();
  };
  document.getElementById('regBtn').onclick = () => {
    const res = register({
      first_name: document.getElementById('regFirst').value.trim(),
      last_name: document.getElementById('regLast').value.trim(),
      email: document.getElementById('regEmail').value.trim(),
      password: document.getElementById('regPassword').value
    });
    if(res.error) return alert(res.error);
    alert('Registered and signed in as ' + res.user.email);
    renderAll();
  };
}

function showHome(){
  const main = document.getElementById('main');
  main.innerHTML = `
    <h2>Welcome</h2>
    <div class="notice">This is a single-file demo. Data is stored locally in your browser.</div>
    <p class="muted">Available course offerings for the current term:</p>
    <div id="offeringsList"></div>
  `;
  renderOfferings();
}

function showCreateOfferingForm(){
  const courses = DB.courses();
  const terms = DB.terms();
  const main = document.getElementById('main');
  main.innerHTML = `
    <h2>Create Course Offering (Admin)</h2>
    <div class="form">
      <label>Course
        <select id="offerCourse">${courses.map(c=>`<option value="${c.id}">${c.code} — ${c.title}</option>`).join('')}</select>
      </label>
      <label>Term
        <select id="offerTerm">${terms.map(t=>`<option value="${t.id}">${t.name} (${t.code})</option>`).join('')}</select>
      </label>
      <label>Section code <input id="offerSection" value="A"/></label>
      <label>Instructor <input id="offerInstructor" value="TBA"/></label>
      <label>Capacity <input id="offerCapacity" type="number" value="30" /></label>
      <label>Schedule <input id="offerSchedule" value="Mon/Wed 10:00-11:30" /></label>
      <button id="createOfferBtn" class="btn">Create Offering</button>
      <button id="backHome" class="btn" style="margin-left:8px;background:#e5e7eb;color:#111">Back</button>
    </div>
  `;
  document.getElementById('createOfferBtn').onclick = () => {
    const res = createOffering({
      course_id: document.getElementById('offerCourse').value,
      term_id: document.getElementById('offerTerm').value,
      section_code: document.getElementById('offerSection').value,
      instructor: document.getElementById('offerInstructor').value,
      capacity: document.getElementById('offerCapacity').value,
      schedule: document.getElementById('offerSchedule').value
    });
    if(res.error) return alert(res.error);
    alert('Offering created');
    renderAll();
  };
  document.getElementById('backHome').onclick = () => renderAll();
}

/* ---------- Offerings render & enroll form ---------- */
function renderOfferings(){
  const offerings = DB.offerings();
  const courses = DB.courses();
  const terms = DB.terms();
  const main = document.getElementById('main');
  const currentTerm = terms[0];
  if(!offerings.length) { main.querySelector('#offeringsList').innerHTML = '<div class="small muted">No offerings</div>'; return; }

  let html = `<table><thead><tr><th>Course</th><th>Section</th><th>Instructor</th><th>Schedule</th><th>Capacity</th><th>Action</th></tr></thead><tbody>`;
  offerings.forEach(o => {
    const c = courses.find(x=>x.id===o.course_id) || {};
    const enrolled = getOfferingEnrollCount(o.id);
    const waitlen = getOfferingWaitlistLength(o.id);
    html += `<tr>
      <td><strong>${c.code || '—'}</strong><div class="small">${c.title||''}</div></td>
      <td>${o.section_code || ''}</td>
      <td>${o.instructor || ''}</td>
      <td>${o.schedule || ''}</td>
      <td>${enrolled} / ${o.capacity} ${waitlen?`<div class="small">waitlist: ${waitlen}</div>`:''}</td>
      <td>
        <form onsubmit="event.preventDefault(); window.appEnroll('${o.id}');">
          <input placeholder="Student # (or leave blank if logged in)" name="student_number" style="padding:6px;border:1px solid #eee;border-radius:4px;margin-bottom:6px"/><br/>
          <button class="btn small" type="submit">Enroll</button>
        </form>
      </td>
    </tr>`;
  });
  html += '</tbody></table>';
  main.querySelector('#offeringsList').innerHTML = html;
}

/* Bridge for form onsubmit -> enroll function */
window.appEnroll = function(offeringId){
  const form = event.target;
  const field = form.querySelector('input[name="student_number"]');
  const snum = (field && field.value.trim()) || '';
  const current = getCurrentUser();
  const student_number = snum || (current ? (DB.students().find(s=>s.user_id===current.id)?.student_number || '') : '');
  if(!student_number) return alert('Provide student number or be logged in as a student');
  const res = enroll(student_number, offeringId);
  if(res.error) return alert(res.error);
  alert(res.message || (res.status === 'enrolled' ? 'Enrolled' : 'Waitlisted'));
  renderAll();
};

/* ---------- Reset demo ---------- */
function resetData(){
  if(!confirm('Reset demo data? This will clear stored data for this demo in your browser.')) return;
  Object.keys(localStorage).forEach(k => { if(k.startsWith('smis_demo_')) localStorage.removeItem(k); });
  seedIfNeeded();
  renderAll();
}

/* ---------- App render orchestration ---------- */
function renderHeaderUser(){
  const ua = document.getElementById('userArea');
  const current = getCurrentUser();
  ua.textContent = current ? `${current.email} (${current.role})` : 'Not signed in';
}
function renderAll(){
  renderHeaderUser();
  renderAuthBox();
  renderMyEnrollments();
  showHome();
}

/* ---------- Wire up Reset button & init ---------- */
document.getElementById('resetBtn').addEventListener('click', resetData);
seedIfNeeded();
renderAll();

/* Provide a global helper for debugging in console */
window.smis = {
  DB,
  load, save,
  register, login, logout,
  enroll, seedIfNeeded, resetData
};