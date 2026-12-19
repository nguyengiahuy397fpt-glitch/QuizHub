export const DATABASE_NAME = 'quiz-hub';
export const DATABASE_VERSION = 2;

const STORE_INDEXES = Object.freeze({
  years: [],
  semesters: [['byAcademicYear', 'academicYear']],
  subjects: [['bySemester', 'semesterId'], ['bySemesterCode', ['semesterId', 'code']]],
  chapters: [['bySubject', 'subjectId']],
  topics: [['byChapter', 'chapterId']],
  quizzes: [['bySubject', 'subjectId'], ['byChapter', 'chapterId']],
  versions: [['byQuiz', 'quizId'], ['byQuizVersion', ['quizId', 'version'], { unique: true }]],
  sessions: [['bySemester', 'semesterId'], ['byQuiz', 'quizId']],
  attempts: [['bySemester', 'semesterId'], ['byQuiz', 'quizId'], ['byCompletedAt', 'completedAt']],
  settings: [],
  backups: [['byCreatedAt', 'createdAt']],
});
export const STORE_NAMES = Object.freeze(Object.keys(STORE_INDEXES));

function upgrade(request) {
  const database = request.result;
  const transaction = request.transaction;
  // v2 fills the export log store and adds lookup indexes to the v1 primary records.
  for (const [name, indexes] of Object.entries(STORE_INDEXES)) {
    const store = database.objectStoreNames.contains(name)
      ? transaction.objectStore(name)
      : database.createObjectStore(name, { keyPath: 'id' });
    for (const [index, key, options] of indexes) {
      if (!store.indexNames.contains(index)) store.createIndex(index, key, options);
    }
  }
}

function resultOf(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('Giao dịch cơ sở dữ liệu đã hủy.'));
  });
}

function wrapDatabase(database) {
  let closed = false;
  function close() {
    closed = true;
    database.close();
  }
  database.onversionchange = close;

  async function transact(stores, mode, run) {
    if (closed) throw new Error('Cơ sở dữ liệu đã đóng. Hãy tải lại Quiz Hub.');
    // Strict durability requests a disk flush before the browser acknowledges a write.
    const transaction = database.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const done = transactionDone(transaction);
    const store = name => transaction.objectStore(name);
    const api = {
      get: (name, key) => resultOf(store(name).get(key)),
      getAll: (name, query, count) => resultOf(store(name).getAll(query, count)),
      indexAll: (name, index, query, count) => resultOf(store(name).index(index).getAll(query, count)),
      count: (name, query) => resultOf(store(name).count(query)),
      add: (name, record) => resultOf(store(name).add(record)),
      put: (name, record) => resultOf(store(name).put(record)),
      delete: (name, key) => resultOf(store(name).delete(key)),
      clear: name => resultOf(store(name).clear()),
    };
    // Work may await IDB requests, but cannot await unrelated I/O while a transaction is open.
    const work = Promise.resolve().then(() => run(api)).catch(error => {
      try { transaction.abort(); } catch { /* IndexedDB may have already aborted. */ }
      throw error;
    });
    const [result] = await Promise.all([work, done]);
    return result;
  }

  return {
    transact,
    get: (name, key) => transact([name], 'readonly', tx => tx.get(name, key)),
    read: (stores = STORE_NAMES) => transact(stores, 'readonly', async tx => Object.fromEntries(
      await Promise.all(stores.map(async name => [name, await tx.getAll(name)])),
    )),
    close,
  };
}

export function openDatabase(name = DATABASE_NAME) {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Trình duyệt hoặc chế độ hiện tại không hỗ trợ cơ sở dữ liệu IndexedDB.'));
      return;
    }
    const request = indexedDB.open(name, DATABASE_VERSION);
    let blocked = false;
    request.onupgradeneeded = () => upgrade(request);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Hãy đóng các thẻ Quiz Hub khác để nâng cấp dữ liệu rồi tải lại trang.'));
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(wrapDatabase(request.result));
    };
  });
}
