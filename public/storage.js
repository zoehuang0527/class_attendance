import { firebaseConfig } from './firebase-config.js';

const demoKey = 'class-attendance-demo-v1';
const sdk = 'https://www.gstatic.com/firebasejs/13.4.0/';
const presentRecord = { status: 'present', leaveType: '' };
const unknownRecord = { status: 'unknown', leaveType: '' };

function previousAttendance(record) {
  return record ? { status: record.status, leaveType: record.leaveType } : unknownRecord;
}

function canMarkPresent(record, overwrite) {
  return !record || record.status === 'unknown' || (overwrite &&
    (record.status === 'late' || (record.status === 'leave' && record.leaveType)));
}

function summarizeChanges(results) {
  const changes = [];
  const failed = [];
  let skipped = 0;
  for (const { change, value, error } of results) {
    if (error) failed.push(change);
    else if (value) changes.push(value);
    else skipped += 1;
  }
  return { changes, failed, skipped };
}

async function applyChanges(changes, apply) {
  const results = await Promise.all(changes.map(async change => {
    try {
      return { change, value: await apply(change) };
    } catch {
      return { change, error: true };
    }
  }));
  return summarizeChanges(results);
}

function studentDetails(student) {
  return { seat: String(student.seat), name: student.name };
}

function rosterById(students) {
  return Object.fromEntries(students.map(student => [student.id, studentDetails(student)]));
}

function openDemo(today) {
  const names = [
    '陳奕安', '林語彤', '黃品睿', '張予晴', '李承翰', '王思妤', '吳子宸', '劉沛恩', '蔡宥廷', '楊芯妍',
    '許柏宇', '鄭芷晴', '謝昀臻', '洪恩祈', '郭欣儒', '邱冠宇', '曾詠恩', '廖宇彤', '賴妍希', '周晉安',
    '徐庭瑄', '蘇柏勳', '葉品涵', '莊俊誠', '呂庭語', '江明叡', '何于晴', '羅予涵', '高靖宇', '潘芷瑄',
  ];

  const sampleStudents = names.map((name, index) => ({
    name, seat: index + 1, id: 'demo-' + (index + 1),
  }));
  const read = () => JSON.parse(localStorage.getItem(demoKey));
  const write = data => localStorage.setItem(demoKey, JSON.stringify(data));
  if (!read()) {
    const attendance = {};
    sampleStudents.forEach(({ id }, index) => {
      if ([2, 8, 16].includes(index)) attendance[id] = { status: 'late', leaveType: '' };
      else if ([3, 13].includes(index)) attendance[id] = { status: 'leave', leaveType: index === 3 ? '病' : '公' };
      else if (![5, 19, 28].includes(index)) attendance[id] = { status: 'present', leaveType: '' };
    });
    write({ students: sampleStudents, days: { [today]: attendance }, rosters: { [today]: rosterById(sampleStudents) } });
  }

  function readDay(data, date) {
    const roster = data.rosters?.[date] ?? null;
    const knownStudents = { ...rosterById(sampleStudents), ...rosterById(data.students), ...roster };
    const attendance = Object.fromEntries(Object.entries(data.days[date] ?? {}).map(([id, record]) => [
      id, { ...knownStudents[id], ...record },
    ]));
    return { roster, attendance };
  }

  function saveRoster(data, date, students) {
    data.rosters ??= {};
    data.rosters[date] = { ...data.rosters[date], ...rosterById(students) };
  }

  function watch(select, callback) {
    const update = () => callback(select(read()));
    function onStorage(event) {
      if (event.key === demoKey && event.newValue) update();
    }
    window.addEventListener('storage', onStorage);
    update();
    return () => window.removeEventListener('storage', onStorage);
  }

  return {
    demo: true,
    watchUser(callback) { callback({ uid: 'demo' }); },
    watchStudents(uid, callback) { return watch(data => data.students, callback); },
    watchDay(uid, date, callback) { return watch(data => readDay(data, date), callback); },
    async addStudent(uid, student) {
      const data = read();
      if (data.students.some(entry => entry.seat === student.seat)) throw new Error('seat-used');
      data.students.push(student);
      write(data);
      return data.students;
    },
    async removeStudent(uid, student) {
      const data = read();
      data.students = data.students.filter(entry => entry.id !== student.id);
      write(data);
      return data.students;
    },
    async saveAttendance(uid, date, student, record, newStudents) {
      const data = read();
      if (!data.students.some(entry => entry.id === student.id)) throw new Error('student-removed');
      data.days[date] ??= {};
      data.days[date][student.id] = { ...record, ...studentDetails(student) };
      saveRoster(data, date, newStudents);
      write(data);
      return readDay(data, date);
    },
    async markAllPresent(uid, date, students, newStudents, { overwrite, bulkId }) {
      const data = read();
      const activeIds = new Set(data.students.map(student => student.id));
      const attendance = data.days[date] ??= {};
      const results = students.map(student => {
        if (!activeIds.has(student.id)) return { change: student, error: true };
        const previous = attendance[student.id];
        if (!canMarkPresent(previous, overwrite)) return { change: student };
        attendance[student.id] = { ...presentRecord, ...studentDetails(student), bulkId };
        return { value: { student, previous: previousAttendance(previous) } };
      });
      if (results.some(result => result.value)) saveRoster(data, date, newStudents);
      write(data);
      return { day: readDay(data, date), ...summarizeChanges(results) };
    },
    async undoMarkAll(uid, date, { bulkId, changes }) {
      const data = read();
      const attendance = data.days[date] ?? {};
      const activeIds = new Set(data.students.map(student => student.id));
      const results = changes.map(change => {
        const { student, previous } = change;
        if (attendance[student.id]?.bulkId !== bulkId || !activeIds.has(student.id)) return { change };
        attendance[student.id] = { ...previous, ...studentDetails(student) };
        return { value: change };
      });
      write(data);
      return { day: readDay(data, date), ...summarizeChanges(results) };
    },
  };
}

export async function openStorage(today) {
  if (!firebaseConfig) return openDemo(today);

  const [appApi, authApi, dbApi] = await Promise.all([
    import(sdk + 'firebase-app.js'),
    import(sdk + 'firebase-auth.js'),
    import(sdk + 'firebase-firestore.js'),
  ]);
  const app = appApi.initializeApp(firebaseConfig);
  const auth = authApi.getAuth(app);
  const db = dbApi.getFirestore(app);
  const { collection, doc, onSnapshot, runTransaction, setDoc, writeBatch } = dbApi;

  const studentRef = (uid, seat) => doc(db, 'users', uid, 'students', String(seat));
  const dayRef = (uid, date) => doc(db, 'users', uid, 'days', date);

  function saveAttendance(uid, date, student, record, newStudents = []) {
    const day = dayRef(uid, date);
    const ref = doc(day, 'attendance', student.id);
    const attendance = { ...record, ...studentDetails(student) };
    if (!newStudents.length) return setDoc(ref, attendance);
    const batch = writeBatch(db);
    batch.set(day, { students: rosterById(newStudents) }, { merge: true });
    batch.set(ref, attendance);
    return batch.commit();
  }

  return {
    demo: false,
    watchUser(callback, onError) { return authApi.onAuthStateChanged(auth, callback, onError); },
    signIn(email, password) { return authApi.signInWithEmailAndPassword(auth, email, password); },
    signOut() { return authApi.signOut(auth); },
    watchStudents(uid, callback, onError) {
      return onSnapshot(collection(db, 'users', uid, 'students'), snapshot => {
        callback(snapshot.docs.map(entry => entry.data()));
      }, onError);
    },
    watchDay(uid, date, callback, onError) {
      const ref = dayRef(uid, date);
      let roster;
      let attendance;
      const publish = () => {
        if (roster !== undefined && attendance !== undefined) callback({ roster, attendance });
      };
      const stopRoster = onSnapshot(ref, snapshot => {
        roster = snapshot.data()?.students ?? null;
        publish();
      }, onError);
      const stopAttendance = onSnapshot(collection(ref, 'attendance'), snapshot => {
        attendance = Object.fromEntries(snapshot.docs.map(entry => [entry.id, entry.data()]));
        publish();
      }, onError);
      return () => { stopRoster(); stopAttendance(); };
    },
    async addStudent(uid, student) {
      const ref = studentRef(uid, student.seat);
      await runTransaction(db, async transaction => {
        if ((await transaction.get(ref)).exists()) throw new Error('seat-used');
        transaction.set(ref, student);
      });
    },
    async removeStudent(uid, student) {
      const ref = studentRef(uid, student.seat);
      await runTransaction(db, async transaction => {
        const current = await transaction.get(ref);
        if (current.exists() && current.data().id === student.id) transaction.delete(ref);
      });
    },
    saveAttendance,
    async markAllPresent(uid, date, students, newStudents, { overwrite, bulkId }) {
      if (newStudents.length) {
        await setDoc(dayRef(uid, date), { students: rosterById(newStudents) }, { merge: true });
      }
      // Use a transaction per student to recheck the current status and keep each
      // roster lookup within the Firestore rules access limits.
      return applyChanges(students, student => runTransaction(db, async transaction => {
        const ref = doc(dayRef(uid, date), 'attendance', student.id);
        const previous = (await transaction.get(ref)).data();
        if (!canMarkPresent(previous, overwrite)) return null;
        transaction.set(ref, { ...presentRecord, ...studentDetails(student), bulkId });
        return { student, previous: previousAttendance(previous) };
      }));
    },
    async undoMarkAll(uid, date, { bulkId, changes }) {
      return applyChanges(changes, change => runTransaction(db, async transaction => {
        const { student, previous } = change;
        const ref = doc(dayRef(uid, date), 'attendance', student.id);
        const current = (await transaction.get(ref)).data();
        if (current?.bulkId !== bulkId) return null;
        const active = (await transaction.get(studentRef(uid, student.seat))).data();
        if (active?.id !== student.id) return null;
        transaction.set(ref, { ...previous, ...studentDetails(student) });
        return change;
      }));
    },
  };
}
