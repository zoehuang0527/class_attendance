import { openStorage } from './storage.js';

const iconPaths = {
  book: '<path d="M4 19a2 2 0 0 1 2-2h13v4H6a2 2 0 0 1-2-2Zm0 0V5a2 2 0 0 1 2-2h13v14M9 10l2 2 4-4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  school: '<path d="m3 20 0-10 9-6 9 6v10H3Zm6 0v-5h6v5m-3-10h.01"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H3m10-8h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  present: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5 5-5"/>',
  late: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  leave: '<path d="M7 3h7l4 4v14H6V4a1 1 0 0 1 1-1Zm7 0v4h4M9 12h6m-6 4h6"/>',
  unknown: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.9 2.1c-1 .7-1.4 1-1.4 2.2m0 2.7h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.8-7.9 5.8 5.8 0 0 1 11.1-1.2A4.6 4.6 0 0 1 18 18"/><path d="m9 16 2 2 4-4"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/>',
};
function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + iconPaths[name] + '</svg>';
}

const byId = id => document.getElementById(id);
document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
const labels = { present: '出席', late: '遲到', leave: '請假', unknown: '未知' };
const leaveTypes = ['病', '事', '公', '喪'];
const leaveChoices = [['', '選擇假別'], ...leaveTypes.map(type => [type, type + '假'])];
const dateFormat = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'long',
});

const state = {
  user: null, students: [], attendance: {}, roster: null, date: '', today: '',
  filter: 'all', search: '', studentsReady: false, dayReady: false,
  loadError: false, dayError: false, pending: new Map(), bulkDate: null, bulkUndo: null,
};
const rosterDialog = byId('student-dialog');
const removeDialog = byId('remove-dialog');
const studentForm = byId('student-form');
const bulkDialog = byId('bulk-dialog');
const leaveDialog = byId('leave-dialog');
const leaveForm = byId('leave-form');
const requiredLeaveType = byId('required-leave-type');
let storage;
let stopStudents;
let stopDay;
let dayRequest = 0;
let toastTimer;
let selectedStudent;
let rosterTrigger;
let leaveDraft;

function toast(message) {
  const target = byId('toast');
  target.textContent = message;
  target.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { target.hidden = true; }, 3500);
}

function setError(id, message = '') {
  const target = byId(id);
  target.textContent = message;
  target.hidden = !message;
}

function refreshDate() {
  const parts = Object.fromEntries(dateFormat.formatToParts(new Date()).map(part => [part.type, part.value]));
  const today = [parts.year.padStart(4, '0'), parts.month.padStart(2, '0'), parts.day.padStart(2, '0')].join('-');
  if (today === state.today) return false;
  const followToday = state.date === state.today || state.date > today;
  state.today = today;
  byId('attendance-date').max = today;
  if (followToday) selectDate(today);
  return followToday;
}

function selectDate(date) {
  bulkDialog.close();
  leaveDialog.close();
  state.date = date;
  byId('attendance-date').value = date;
  state.filter = 'all';
  state.search = '';
  byId('search').value = '';
  const parts = Object.fromEntries(dateFormat.formatToParts(new Date(date + 'T12:00:00+08:00')).map(part => [part.type, part.value]));
  const time = byId('hero-date');
  time.dateTime = date;
  time.innerHTML = icon('calendar');
  time.append(parts.year + ' 年 ' + parts.month + ' 月 ' + parts.day + ' 日・' + parts.weekday);
  if (state.user) watchDay();
}

function watchDay() {
  stopDay?.();
  const request = ++dayRequest;
  state.dayReady = false;
  state.dayError = false;
  state.attendance = {};
  state.roster = null;
  const date = state.date;
  const uid = state.user.uid;
  stopDay = storage.watchDay(uid, date, day => {
    if (request !== dayRequest || state.user?.uid !== uid) return;
    applyDay(day);
    state.dayReady = true;
    render();
  }, () => {
    if (request !== dayRequest || state.user?.uid !== uid) return;
    state.dayError = true;
    render();
    toast('無法讀取這一天的點名紀錄。');
  });
  render();
}

function applyDay({ attendance, roster }) {
  state.attendance = attendance;
  state.roster = roster;
}

function setUser(user) {
  stopStudents?.();
  stopDay?.();
  dayRequest += 1;
  state.user = user;
  state.students = [];
  state.attendance = {};
  state.roster = null;
  state.studentsReady = false;
  state.dayReady = false;
  state.loadError = false;
  state.dayError = false;
  state.pending.clear();
  state.bulkDate = null;
  state.bulkUndo = null;
  state.filter = 'all';
  state.search = '';
  byId('search').value = '';
  byId('login').hidden = Boolean(user);
  byId('dashboard').hidden = !user;
  byId('sign-out').hidden = storage.demo || !user;
  byId('daily-nav').disabled = !user;
  byId('roster-nav').disabled = !user;
  byId('storage-mode').textContent = storage.demo ? '示範模式' : user ? 'Firebase 模式' : '教師登入';

  if (!user) {
    rosterDialog.close();
    removeDialog.close();
    bulkDialog.close();
    leaveDialog.close();
    return;
  }

  stopStudents = storage.watchStudents(user.uid, students => {
    if (state.user?.uid !== user.uid) return;
    state.students = students;
    state.studentsReady = true;
    render();
  }, showReadError);
  if (state.date === state.today) watchDay();
  else selectDate(state.today);
}

function showReadError() {
  state.loadError = true;
  render();
  toast('讀取資料失敗，請確認網路及 Firebase 設定後重新整理。');
}

function sortedStudents() {
  return [...state.students].sort((first, second) => first.seat - second.seat);
}

function historicalStudents() {
  const details = { ...state.attendance, ...state.roster };
  return Object.entries(details).map(([id, student]) => ({
    id, seat: Number(student.seat) || null, name: student.name ?? '已移除學生',
  })).sort((first, second) => (first.seat ?? Infinity) - (second.seat ?? Infinity));
}

function newRosterStudents() {
  return state.students.filter(student => !Object.hasOwn(state.roster ?? {}, student.id));
}

function currentRecord(id) {
  const pending = state.pending.get(state.date + '/' + id);
  return pending ?? state.attendance[id] ?? { status: 'unknown', leaveType: '' };
}

function attendanceDisabled(id) {
  return state.date !== state.today || state.loadError || state.dayError ||
    state.bulkDate === state.date || state.pending.has(state.date + '/' + id);
}

function initializeControls() {
  byId('stats').innerHTML = Object.entries(labels).map(([key, label]) =>
    '<div class="stat ' + key + '"><span class="stat-icon" aria-hidden="true">' + icon(key) +
    '</span><div><span class="stat-label">' + label + '</span><span class="stat-value"><strong id="count-' +
    key + '">—</strong><small>人</small></span></div></div>'
  ).join('');

  byId('filters').innerHTML = Object.entries({ all: '全部', ...labels }).map(([key, label]) =>
    '<button class="filter ' + key + '" type="button" data-filter="' + key + '" aria-pressed="false">' +
    (key === 'all' ? '' : '<span class="filter-dot"></span>') + label + '</button>'
  ).join('');
}

function makeSelect(kind, student, record, choices) {
  const wrapper = document.createElement('span');
  const select = document.createElement('select');
  wrapper.className = 'select-wrap';
  if (kind === 'status') wrapper.classList.add(record.status);
  if (kind === 'leaveType' && !record.leaveType) wrapper.classList.add('leave-required');
  select.name = kind;
  select.dataset.student = student.id;
  select.setAttribute('aria-label', student.name + (kind === 'status' ? '的出席狀態' : '的假別'));
  select.disabled = attendanceDisabled(student.id);
  for (const [value, label] of choices) {
    const option = new Option(label, value);
    option.disabled = value === '';
    select.add(option);
  }
  select.value = record[kind];
  wrapper.append(select);
  wrapper.insertAdjacentHTML('beforeend', '<span data-icon>' + icon('chevron') + '</span>');
  return wrapper;
}

function studentRow(student) {
  const record = currentRecord(student.id);
  const row = document.createElement('tr');
  row.dataset.student = student.id;
  const [seat, name, status, leave] = Array.from({ length: 4 }, () => row.insertCell());
  seat.className = 'seat';
  seat.textContent = student.seat === null ? '—' : String(student.seat).padStart(2, '0');

  const person = document.createElement('span');
  person.className = 'person';
  const avatar = document.createElement('span');
  avatar.className = 'avatar avatar-' + (student.seat - 1) % 5;
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = Array.from(student.name)[0];
  person.append(avatar, document.createTextNode(student.name));
  name.append(person);

  if (state.date !== state.today) {
    const badge = document.createElement('span');
    badge.className = 'status-badge ' + record.status;
    badge.textContent = labels[record.status];
    status.append(badge);
    leave.textContent = record.status === 'leave' ? (record.leaveType ? record.leaveType + '假' : '未填假別') : '—';
    if (record.status !== 'leave') leave.className = 'dash';
    return row;
  }

  status.append(makeSelect('status', student, record, Object.entries(labels)));
  if (record.status === 'leave') {
    leave.append(makeSelect('leaveType', student, record, leaveChoices));
  } else {
    leave.className = 'dash';
    leave.textContent = '—';
  }
  return row;
}

function renderRows(students, focusField) {
  const body = byId('student-rows');
  const active = document.activeElement;
  const activeField = focusField ?? (body.contains(active) ? { id: active.dataset.student, name: active.name } : null);
  const remaining = new Set(students.map(student => student.id));
  const existing = new Map(Array.from(body.rows, row => [row.dataset.student, row]));
  let next = body.firstElementChild;

  for (const student of students) {
    const oldRow = existing.get(student.id);
    const record = currentRecord(student.id);
    const signature = JSON.stringify([student.name, student.seat, record.status, record.leaveType,
      state.date !== state.today, attendanceDisabled(student.id)]);
    const row = oldRow?.dataset.signature === signature ? oldRow : studentRow(student);
    row.dataset.signature = signature;
    if (oldRow && oldRow !== row) {
      if (next === oldRow) next = row;
      oldRow.replaceWith(row);
    }
    if (row !== next) body.insertBefore(row, next);
    next = row.nextElementSibling;
  }
  for (const [id, row] of existing) {
    if (!remaining.has(id)) row.remove();
  }
  if (activeField && (!active.isConnected || focusField)) {
    const row = Array.from(body.rows).find(entry => entry.dataset.student === activeField.id);
    const select = row?.querySelector('select[name="' + activeField.name + '"]:enabled');
    if (select) select.focus({ preventScroll: true });
  }
}

function render(focusField) {
  const history = state.date !== state.today;
  const ready = (history || state.studentsReady) && state.dayReady && !state.dayError;
  const students = history ? historicalStudents() : sortedStudents();
  const hasRoster = !history || state.roster !== null;
  const loadError = state.dayError || (!history && state.loadError);
  const title = history ? '歷史紀錄' : '今日點名';
  const dailyNav = byId('daily-nav');
  dailyNav.classList.toggle('active', !history);
  dailyNav.setAttribute('aria-current', history ? 'false' : 'page');
  byId('page-title').textContent = title;
  byId('page-crumb').textContent = title;
  byId('return-today').hidden = !history;
  byId('roster-title').textContent = history ? '當日點名紀錄' : '學生點名';
  byId('roster-actions').hidden = history;
  const counts = { present: 0, late: 0, leave: 0, unknown: 0 };
  if (ready) students.forEach(student => { counts[currentRecord(student.id).status] += 1; });

  const complete = students.length - counts.unknown;
  const percentage = students.length ? Math.round(complete / students.length * 100) : 0;
  byId('progress-label').textContent = hasRoster ? '點名完成率' : '紀錄筆數';
  byId('progress-value').textContent = ready ? (hasRoster ? percentage + '%' : String(students.length)) : '—';
  byId('progress').style.setProperty('--completion', (ready && hasRoster ? percentage : 0) + '%');
  let summary = '載入點名資料中…';
  if (loadError) summary = '資料讀取失敗。';
  else if (ready && !hasRoster) summary = students.length ? '找到 ' + students.length + ' 筆已儲存的點名紀錄。' : '這一天沒有點名紀錄。';
  else if (ready) summary = '全班 ' + students.length + ' 人・已點名 ' + complete + ' 人・待確認 ' + counts.unknown + ' 人';
  byId('hero-description').textContent = summary;
  for (const [key, count] of Object.entries(counts)) {
    byId('count-' + key).textContent = ready ? count : '—';
  }
  byId('class-size').textContent = ready ? students.length + ' 人' : '—';
  const bulkActive = state.bulkDate === state.date;
  const bulkDisabled = history || !ready || loadError || state.pending.size > 0 || state.bulkDate !== null;
  byId('open-add').disabled = !state.studentsReady || state.loadError || bulkActive;
  byId('roster-nav').disabled = !state.studentsReady || state.loadError || bulkActive;
  byId('mark-all-present').disabled = bulkDisabled || !students.length;
  byId('mark-all-label').textContent = bulkActive ? '處理中…' : '一鍵出席';
  byId('undo-mark-all').hidden = history || state.bulkUndo?.date !== state.date;
  byId('undo-mark-all').disabled = bulkDisabled;
  for (const button of byId('filters').children) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
  }

  const query = state.search.trim().normalize('NFKC').toLocaleLowerCase('zh-TW');
  const visible = ready ? students.filter(student => {
    const seat = student.seat === null ? '' : String(student.seat);
    const matchesSearch = student.name.normalize('NFKC').toLocaleLowerCase('zh-TW').includes(query) ||
      (seat && (seat.includes(query) || seat.padStart(2, '0').includes(query)));
    return matchesSearch && (state.filter === 'all' || currentRecord(student.id).status === state.filter);
  }) : [];

  renderRows(visible, focusField);
  const empty = byId('empty');
  empty.hidden = visible.length > 0;
  let emptyMessage = '沒有符合條件的學生。';
  if (loadError) emptyMessage = '無法載入學生點名資料。';
  else if (!ready) emptyMessage = '載入中…';
  else if (!students.length) emptyMessage = history ? '這一天沒有點名紀錄。' : '名單目前是空的。請從「新增學生」開始。';
  empty.textContent = emptyMessage;
  byId('visible-count').textContent = ready ? '顯示 ' + visible.length + ' 位學生，共 ' + students.length + ' 位' : '—';
  if (loadError) byId('save-label').textContent = '讀取發生錯誤';
  else if (history) byId('save-label').textContent = hasRoster ? '歷史紀錄・僅供查詢' : '僅顯示已儲存的紀錄';
  else if (bulkActive || state.pending.size) byId('save-label').textContent = '儲存中…';
  else byId('save-label').textContent = storage.demo ? '示範資料儲存在此瀏覽器' : ready ? 'Firebase 自動儲存' : '連線中…';
  if (rosterDialog.open && !byId('manage-section').hidden) renderManagement();
}

function renderManagement() {
  const list = byId('manage-rows');
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.remove : null;
  byId('manage-count').textContent = state.students.length + ' 位學生';
  list.replaceChildren(...sortedStudents().map(student => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = String(student.seat).padStart(2, '0') + '　' + student.name;
    const remove = document.createElement('button');
    remove.className = 'icon-button';
    remove.type = 'button';
    remove.dataset.remove = student.id;
    remove.setAttribute('aria-label', '移除 ' + student.name);
    remove.innerHTML = icon('trash');
    item.append(name, remove);
    return item;
  }));
  if (focused) Array.from(list.querySelectorAll('button')).find(button => button.dataset.remove === focused)?.focus({ preventScroll: true });
}

function showRoster(manage, trigger) {
  if (!state.studentsReady || state.loadError || needsLeaveType()) return;
  rosterTrigger = trigger;
  const used = new Set(state.students.map(student => student.seat));
  let seat = 1;
  while (used.has(seat)) seat += 1;
  studentForm.reset();
  studentForm.elements.seat.value = seat <= 999 ? seat : '';
  byId('dialog-title').textContent = manage ? '學生名單' : '新增學生';
  byId('manage-section').hidden = !manage;
  setError('student-error');
  if (manage) renderManagement();
  rosterDialog.showModal();
  studentForm.elements.name.focus();
}

function requestLeaveType(student, existing) {
  if (leaveDialog.open) return;
  leaveDraft = { student, date: state.date, user: state.user };
  byId('leave-message').textContent = student.name + '，' + student.seat + '號尚未填寫請假假別';
  byId('cancel-leave').textContent = existing ? '關閉' : '取消請假';
  leaveForm.reset();
  setError('leave-error');
  leaveDialog.showModal();
  requiredLeaveType.focus();
}

function needsLeaveType() {
  if (state.date !== state.today || !state.dayReady) return false;
  const student = sortedStudents().find(entry => {
    const record = currentRecord(entry.id);
    return record.status === 'leave' && !leaveTypes.includes(record.leaveType);
  });
  if (!student) return false;
  requestLeaveType(student, true);
  return true;
}

async function saveStudentAttendance(student, record, focusName) {
  const { date, user } = state;
  const key = date + '/' + student.id;
  state.pending.set(key, record);
  render();
  try {
    const saved = await storage.saveAttendance(user.uid, date, student, record, newRosterStudents());
    if (saved && state.user === user && state.date === date) applyDay(saved);
    return true;
  } catch {
    return false;
  } finally {
    if (state.user === user) {
      state.pending.delete(key);
      const focusField = document.activeElement === document.body && state.date === date ?
        { id: student.id, name: focusName } : undefined;
      render(focusField);
    }
  }
}

async function updateAttendance(event) {
  const field = event.target;
  if (!(field instanceof HTMLSelectElement)) return;
  if (refreshDate()) {
    toast('已切換至新一天，請重新確認這筆點名。');
    return;
  }
  const student = state.students.find(entry => entry.id === field.dataset.student);
  if (!student || !state.user || attendanceDisabled(student.id)) return;
  const previous = currentRecord(student.id);
  const value = field.value;
  field.value = previous[field.name];

  const fixingMissingType = field.name === 'leaveType' && previous.status === 'leave' &&
    !leaveTypes.includes(previous.leaveType) && leaveTypes.includes(value);
  if (!fixingMissingType && needsLeaveType()) return;
  if (field.name === 'status' && value === 'leave') {
    requestLeaveType(student, false);
    return;
  }
  if (field.name === 'leaveType' && !leaveTypes.includes(value)) return;
  const record = field.name === 'status' ? { status: value, leaveType: '' } :
    { status: 'leave', leaveType: value };
  if (!await saveStudentAttendance(student, record, field.name)) toast('點名儲存失敗，請重新選擇。');
}

for (const [value, label] of leaveChoices) requiredLeaveType.add(new Option(label, value));
byId('cancel-leave').addEventListener('click', () => leaveDialog.close());
leaveDialog.addEventListener('cancel', event => {
  if (leaveForm.querySelector('button[type="submit"]').disabled) event.preventDefault();
});
leaveForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (refreshDate()) return;
  const draft = leaveDraft;
  const type = requiredLeaveType.value;
  const button = leaveForm.querySelector('button[type="submit"]');
  const cancel = byId('cancel-leave');
  if (!draft || draft.date !== state.date || draft.user !== state.user ||
      button.disabled || !leaveTypes.includes(type)) return;
  button.disabled = true;
  cancel.disabled = true;
  setError('leave-error');
  try {
    const saved = await saveStudentAttendance(draft.student, { status: 'leave', leaveType: type }, 'status');
    if (!leaveDialog.open || leaveDraft !== draft) return;
    if (saved) leaveDialog.close();
    else setError('leave-error', '假別儲存失敗，請再試一次。');
  } finally {
    button.disabled = false;
    cancel.disabled = false;
  }
});

function runBulk(overwrite) {
  if (refreshDate() || byId('mark-all-present').disabled || needsLeaveType()) return;
  const students = state.students.filter(student => {
    const { status } = currentRecord(student.id);
    return status === 'unknown' || (overwrite && (status === 'late' || status === 'leave'));
  });
  if (!students.length) {
    toast('目前沒有需要更新的出席狀態。');
    return;
  }
  const bulkId = crypto.randomUUID();
  const newStudents = newRosterStudents();
  return performBulk(byId('mark-all-present'), async (uid, date, user) => {
    const result = await storage.markAllPresent(uid, date, students, newStudents, { overwrite, bulkId });
    if (state.user === user && result.changes.length) state.bulkUndo = { date, bulkId, changes: result.changes };
    return result;
  }, '已設為出席');
}

async function performBulk(button, operation, message) {
  const { date, user } = state;
  state.bulkDate = date;
  render();
  try {
    const result = await operation(user.uid, date, user);
    if (state.user !== user) return;
    if (result.day && state.date === date) applyDay(result.day);
    const details = [message + ' ' + result.changes.length + ' 人'];
    if (result.skipped) details.push(result.skipped + ' 人因紀錄已變動而略過');
    if (result.failed.length) details.push(result.failed.length + ' 人儲存失敗');
    toast(details.join('，') + '。');
  } catch {
    if (state.user === user) toast('批次儲存失敗，請再試一次。');
  } finally {
    if (state.user === user) {
      state.bulkDate = null;
      render();
      if (state.date === date && document.activeElement === document.body) {
        (button.hidden ? byId('mark-all-present') : button).focus({ preventScroll: true });
      }
    }
  }
}

byId('mark-all-present').addEventListener('click', () => {
  if (refreshDate() || byId('mark-all-present').disabled || needsLeaveType()) return;
  const hasExceptions = state.students.some(student => {
    const { status } = currentRecord(student.id);
    return status === 'leave' || status === 'late';
  });
  if (hasExceptions) bulkDialog.showModal();
  else runBulk(false);
});
byId('cancel-bulk').addEventListener('click', () => bulkDialog.close());
for (const [id, overwrite] of [['keep-exceptions', false], ['overwrite-exceptions', true]]) {
  byId(id).addEventListener('click', () => {
    if (!bulkDialog.open) return;
    bulkDialog.close();
    runBulk(overwrite);
  });
}
byId('undo-mark-all').addEventListener('click', event => {
  if (refreshDate() || event.currentTarget.disabled || needsLeaveType()) return;
  const receipt = state.bulkUndo;
  if (receipt?.date !== state.date) return;
  performBulk(event.currentTarget, async (uid, date, user) => {
    const result = await storage.undoMarkAll(uid, date, receipt);
    if (state.user === user) state.bulkUndo = result.failed.length ? { ...receipt, changes: result.failed } : null;
    return result;
  }, '已復原');
});

initializeControls();
refreshDate();
setInterval(refreshDate, 1000);
window.addEventListener('focus', refreshDate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDate(); });

byId('filters').addEventListener('click', event => {
  const button = event.target.closest('button[data-filter]');
  if (!button || needsLeaveType()) return;
  state.filter = button.dataset.filter;
  render();
});
byId('search').addEventListener('input', event => {
  if (needsLeaveType()) {
    event.target.value = state.search;
    return;
  }
  state.search = event.target.value;
  render();
});
byId('attendance-date').addEventListener('change', event => {
  const input = event.currentTarget;
  const date = input.value;
  refreshDate();
  if (!date || date > state.today || !/^\d{4}-\d{2}-\d{2}$/.test(date) || needsLeaveType()) {
    input.value = state.date;
    return;
  }
  if (date !== state.date) selectDate(date);
  else input.value = state.date;
});
function returnToday() {
  refreshDate();
  if (state.date !== state.today) selectDate(state.today);
}
byId('return-today').addEventListener('click', () => {
  returnToday();
  byId('attendance-date').focus({ preventScroll: true });
});
byId('student-rows').addEventListener('change', updateAttendance);
byId('daily-nav').addEventListener('click', () => {
  if (needsLeaveType()) return;
  returnToday();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
byId('roster-nav').addEventListener('click', event => showRoster(true, event.currentTarget));
byId('open-add').addEventListener('click', event => showRoster(false, event.currentTarget));
byId('close-dialog').addEventListener('click', () => rosterDialog.close());
rosterDialog.addEventListener('close', () => rosterTrigger?.focus({ preventScroll: true }));

studentForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (needsLeaveType()) return;
  const name = studentForm.elements.name.value.trim();
  if (!name) {
    setError('student-error', '請輸入學生姓名。');
    studentForm.elements.name.focus();
    return;
  }
  const user = state.user;
  if (!user) return;
  const seat = studentForm.elements.seat.valueAsNumber;
  const id = crypto.randomUUID();
  const button = studentForm.querySelector('button[type="submit"]');
  const managing = !byId('manage-section').hidden;
  setError('student-error');
  button.disabled = true;
  try {
    const students = await storage.addStudent(user.uid, { id, name, seat });
    if (state.user !== user) return;
    if (students) state.students = students;
    if (rosterDialog.open && managing) {
      const used = new Set(state.students.map(student => student.seat));
      used.add(seat);
      let nextSeat = 1;
      while (used.has(nextSeat)) nextSeat += 1;
      studentForm.reset();
      studentForm.elements.seat.value = nextSeat <= 999 ? nextSeat : '';
      studentForm.elements.name.focus();
    } else if (rosterDialog.open) {
      state.search = '';
      state.filter = 'all';
      byId('search').value = '';
      rosterDialog.close();
    }
    render();
    toast('已新增 ' + name);
  } catch (error) {
    setError('student-error', error.message === 'seat-used' ? '此座號已有人使用。' : '新增失敗，請稍後再試。');
  } finally {
    button.disabled = false;
  }
});

byId('manage-rows').addEventListener('click', event => {
  const button = event.target.closest('button[data-remove]');
  if (!button) return;
  selectedStudent = state.students.find(student => student.id === button.dataset.remove);
  if (!selectedStudent) return;
  byId('remove-text').textContent = '確定要從名單移除 ' + selectedStudent.name + '？已儲存的點名紀錄會保留。';
  setError('remove-error');
  removeDialog.showModal();
});
byId('cancel-remove').addEventListener('click', () => removeDialog.close());
byId('confirm-remove').addEventListener('click', async event => {
  const student = selectedStudent;
  const user = state.user;
  if (!student || !user || needsLeaveType()) return;
  const button = event.currentTarget;
  button.disabled = true;
  setError('remove-error');
  try {
    const students = await storage.removeStudent(user.uid, student);
    if (state.user !== user) return;
    if (students) state.students = students;
    removeDialog.close();
    render();
    toast('已移除 ' + student.name);
  } catch {
    setError('remove-error', '移除失敗，請稍後再試。');
  } finally {
    button.disabled = false;
  }
});

byId('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  setError('login-error');
  try {
    await storage.signIn(form.elements.email.value.trim(), form.elements.password.value);
    form.reset();
  } catch {
    setError('login-error', '登入失敗，請確認帳號、密碼及網路連線。');
  } finally {
    button.disabled = false;
  }
});
byId('sign-out').addEventListener('click', async () => {
  try {
    await storage.signOut();
  } catch {
    toast('登出失敗，請再試一次。');
  }
});

function showStartupError() {
  byId('dashboard').hidden = true;
  byId('login').hidden = true;
  byId('startup-error').hidden = false;
  byId('storage-mode').textContent = '無法啟動';
  byId('daily-nav').disabled = true;
  byId('roster-nav').disabled = true;
}

try {
  storage = await openStorage(state.today);
  storage.watchUser(setUser, showStartupError);
} catch {
  showStartupError();
}
