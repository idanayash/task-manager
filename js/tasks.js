'use strict';

/* לוגיקה: יצירה, עדכון, מחיקה, חזרה, אימות, סינון, מיון וגיבוי. לא נוגע במסך. */
window.Tasks = (() => {
  const STATUSES = ['todo', 'doing', 'done'];
  const PRIORITIES = ['low', 'medium', 'high'];
  const SORTS = ['due', 'priority', 'created'];
  const FREQUENCIES = ['daily', 'weekly', 'monthly'];
  const INTERVAL_MAX = 999;
  const TITLE_MAX = 120;
  const DESCRIPTION_MAX = 1000;
  const EDITABLE = ['title', 'description', 'status', 'priority', 'dueDate', 'category', 'recurrence'];
  const DEFAULTS = { title: '', description: '', status: 'todo', priority: 'medium', dueDate: null, category: '', recurrence: null };

  let tasks = [];

  /* ---------- תאריכים ---------- */

  // תאריך מקומי. toISOString מחזיר UTC, ובישראל הוא מאחר ביום אחרי חצות.
  function today(now = new Date()) {
    const pad = (n, length) => String(n).padStart(length, '0');
    return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
  }

  function isValidDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const [year, month, day] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(2000, 0, 1));
    date.setUTCFullYear(year, month - 1, day);
    return year > 0 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }

  /* ---------- חזרה ---------- */

  // חישוב ב-UTC, כדי שמעבר לשעון קיץ לא יזיז תאריך ביום.
  function utcDate(year, monthIndex, day) {
    const date = new Date(0);
    date.setUTCFullYear(year, monthIndex, day);
    return date;
  }

  const splitDay = (day) => day.split('-').map(Number);
  const formatUtc = (date) => `${String(date.getUTCFullYear()).padStart(4, '0')}-${date.toISOString().slice(-19, -14)}`;
  const daysInMonth = (year, monthIndex) => utcDate(year, monthIndex + 1, 0).getUTCDate();

  /**
   * המועד הראשון בסדרה שאחרי dueDate ועוד לא עבר. מועד של היום עצמו נחשב כזה.
   * מחזיר null אם הוא מעבר לשנת 9999.
   */
  function nextDueDate(dueDate, { freq, interval, anchorDay }, day = today()) {
    const [year, month, date] = splitDay(dueDate);
    const [nowYear, nowMonth, nowDate] = splitDay(day);
    let next;
    if (freq === 'monthly') {
      const occurrence = (step) => {
        const first = utcDate(year, month - 1 + step * interval, 1);
        const [y, m] = [first.getUTCFullYear(), first.getUTCMonth()];
        return utcDate(y, m, Math.min(anchorDay, daysInMonth(y, m)));
      };
      const months = (nowYear - year) * 12 + nowMonth - month;
      const step = Math.max(1, Math.ceil(months / interval));
      next = occurrence(step);
      if (next < utcDate(nowYear, nowMonth - 1, nowDate)) next = occurrence(step + 1);
    } else {
      const length = interval * (freq === 'weekly' ? 7 : 1);
      const passed = (utcDate(nowYear, nowMonth - 1, nowDate) - utcDate(year, month - 1, date)) / 864e5;
      next = utcDate(year, month - 1, date + length * Math.max(1, Math.ceil(passed / length)));
    }
    return next.getUTCFullYear() > 9999 ? null : formatUtc(next);
  }

  // anchorDay נשמר רק אם הוא מתאים לתאריך היעד; אחרת היום נקבע לפי התאריך.
  function cleanRecurrence({ freq, interval, anchorDay }, dueDate) {
    if (freq !== 'monthly') return { freq, interval };
    const [year, month, date] = splitDay(dueDate);
    const fits = Number.isInteger(anchorDay) && anchorDay <= 31 && Math.min(anchorDay, daysInMonth(year, month - 1)) === date;
    return { freq, interval, anchorDay: fits ? anchorDay : date };
  }

  const isTimestamp = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));

  /* ---------- אימות ---------- */

  // מחזיר { values, errors }. ‏errors ריק כשהקלט תקין.
  function validate(input) {
    const errors = {};
    const values = {};
    const text = (field) => {
      const value = input[field] ?? '';
      if (typeof value === 'string') return value.trim();
      errors[field] = 'הערך צריך להיות טקסט.';
      return '';
    };

    values.title = text('title');
    if (!errors.title && !values.title) errors.title = 'צריך לכתוב כותרת למשימה.';
    if (values.title.length > TITLE_MAX) {
      errors.title = `הכותרת ארוכה מדי: ${values.title.length} תווים מתוך ${TITLE_MAX}.`;
    }

    values.description = text('description');
    if (values.description.length > DESCRIPTION_MAX) {
      errors.description = `התיאור ארוך מדי: ${values.description.length} תווים מתוך ${DESCRIPTION_MAX}.`;
    }

    values.status = input.status;
    if (!STATUSES.includes(input.status)) errors.status = 'צריך לבחור סטטוס מהרשימה.';

    values.priority = input.priority;
    if (!PRIORITIES.includes(input.priority)) errors.priority = 'צריך לבחור עדיפות מהרשימה.';

    values.dueDate = input.dueDate || null;
    if (values.dueDate !== null && !isValidDate(values.dueDate)) {
      errors.dueDate = 'התאריך לא תקין. אפשר לתקן אותו או להשאיר ריק.';
    }

    values.category = text('category');

    values.recurrence = null;
    const repeat = input.recurrence ?? null;
    if (repeat !== null) {
      if (!FREQUENCIES.includes(repeat.freq)) {
        errors.recurrence = 'צריך לבחור תדירות מהרשימה.';
      } else if (!Number.isInteger(repeat.interval) || repeat.interval < 1 || repeat.interval > INTERVAL_MAX) {
        errors.recurrence = `צריך לכתוב מספר שלם בין 1 ל-${INTERVAL_MAX}.`;
      }
      if (!values.dueDate) errors.dueDate = 'משימה חוזרת צריכה תאריך יעד.';
      if (!errors.recurrence && !errors.dueDate) values.recurrence = cleanRecurrence(repeat, values.dueDate);
    }
    return { values, errors };
  }

  // רשומה מהאחסון או מקובץ ייבוא: מחזיר משימה נקייה, או null אם היא לא תקינה.
  function parseTask(record) {
    if (!record || typeof record !== 'object') return null;
    if (typeof record.id !== 'string' || !record.id) return null;
    if (!isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) return null;
    const { values, errors } = validate(record);
    if (Object.keys(errors).length) return null;
    return { id: record.id, ...values, createdAt: record.createdAt, updatedAt: record.updatedAt };
  }

  /* ---------- פעולות ---------- */

  function createId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // השינוי נשאר בזיכרון גם כשהשמירה נכשלת, כדי שהמשתמש יוכל לייצא אותו.
  function commit(next, result = {}) {
    tasks = next;
    return { ok: true, ...result, saveError: TaskStorage.saveTasks(tasks).error };
  }

  function init() {
    const loaded = TaskStorage.loadTasks(parseTask);
    tasks = loaded.tasks;
    return loaded;
  }

  const getAll = () => tasks.slice();
  const getTask = (id) => tasks.find((task) => task.id === id) || null;
  const notFound = () => ({ ok: false, errors: { form: 'המשימה כבר לא קיימת. ייתכן שנמחקה בלשונית אחרת.' } });

  /**
   * משימה חוזרת שבוצעה: החזרה עוברת ממנה למופע הבא. בכל רגע רק משימה אחת בסדרה
   * מחזיקה את החזרה, ולכן סימון חוזר של אותה משימה לא יוצר כפילות.
   */
  function completeRecurring(task, now, day) {
    if (task.status !== 'done' || !task.recurrence) return { task, next: null };
    const dueDate = nextDueDate(task.dueDate, task.recurrence, day);
    if (!dueDate) return { task, next: null };
    return {
      task: { ...task, recurrence: null },
      next: { ...task, id: createId(), status: 'todo', dueDate, createdAt: now, updatedAt: now },
    };
  }

  // next בתוצאה הוא המופע הבא שנוצר, או null.
  function createTask(input = {}, day = today()) {
    const { values, errors } = validate({ ...DEFAULTS, ...input });
    if (Object.keys(errors).length) return { ok: false, errors };
    const now = new Date().toISOString();
    const { task, next } = completeRecurring({ id: createId(), ...values, createdAt: now, updatedAt: now }, now, day);
    return commit([...tasks, task, ...(next ? [next] : [])], { task, next });
  }

  function updateTask(id, changes = {}, day = today()) {
    const current = getTask(id);
    if (!current) return notFound();
    const merged = { ...current, ...changes };
    // הטופס לא מכיר את anchorDay. בלי שינוי בתאריך, משימה של ה-31 נשארת כזו גם כשהיא בסוף פברואר.
    if (changes.recurrence && merged.dueDate === current.dueDate) {
      merged.recurrence = { anchorDay: current.recurrence?.anchorDay, ...changes.recurrence };
    }
    const { values, errors } = validate(merged);
    if (Object.keys(errors).length) return { ok: false, errors };
    if (EDITABLE.every((field) => JSON.stringify(values[field]) === JSON.stringify(current[field]))) {
      return { ok: true, task: current, saveError: null, unchanged: true };
    }
    const now = new Date().toISOString();
    const { task, next } = completeRecurring({ ...current, ...values, updatedAt: now }, now, day);
    const updated = tasks.map((item) => (item.id === id ? task : item));
    return commit(next ? [...updated, next] : updated, { task, next });
  }

  function deleteTask(id) {
    const index = tasks.findIndex((task) => task.id === id);
    if (index === -1) return notFound();
    return commit(tasks.filter((task) => task.id !== id), { task: tasks[index], index });
  }

  // ביטול מחיקה: המשימה חוזרת בדיוק כפי שהייתה, לאותו מקום.
  function restoreTask(task, index = tasks.length) {
    if (getTask(task.id)) return { ok: true, task, saveError: null };
    const next = tasks.slice();
    next.splice(index, 0, task);
    return commit(next, { task });
  }

  /* ---------- סינון ומיון ---------- */

  const isOverdue = (task, day = today()) => Boolean(task.dueDate) && task.dueDate < day && task.status !== 'done';
  const isDueToday = (task, day = today()) => task.dueDate === day && task.status !== 'done';

  // מתעלם מניקוד ומאותיות גדולות וקטנות.
  const normalize = (text) => text.normalize('NFC').replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, '').toLowerCase();

  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const byCreated = (a, b) => byText(b.createdAt, a.createdAt);
  const byPriority = (a, b) => PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority);
  const byDue = (a, b) => {
    if (!a.dueDate || !b.dueDate) return (a.dueDate ? 0 : 1) - (b.dueDate ? 0 : 1);
    return byText(a.dueDate, b.dueDate);
  };
  const COMPARATORS = {
    due: (a, b) => byDue(a, b) || byPriority(a, b) || byCreated(a, b),
    priority: (a, b) => byPriority(a, b) || byDue(a, b) || byCreated(a, b),
    created: byCreated,
  };

  /**
   * search: טקסט חופשי; כל המילים צריכות להופיע בכותרת או בתיאור.
   * status: '' | todo | doing | done | open | overdue
   * priority: '' | low | medium | high
   * category: '' | 'none' | 'c:<שם>'. הקידומת מונעת התנגשות עם שמות שהמשתמש בחר.
   */
  function query({ search = '', status = '', priority = '', category = '', sort = 'due' } = {}, day = today()) {
    const words = normalize(search).split(/\s+/).filter(Boolean);
    const matchesStatus = (task) => {
      if (!status) return true;
      if (status === 'open') return task.status !== 'done';
      if (status === 'overdue') return isOverdue(task, day);
      return task.status === status;
    };
    const matchesCategory = (task) => !category || (category === 'none' ? !task.category : category === `c:${task.category}`);

    return tasks
      .filter((task) => {
        if (!matchesStatus(task) || !matchesCategory(task)) return false;
        if (priority && task.priority !== priority) return false;
        if (!words.length) return true;
        const text = normalize(`${task.title}\n${task.description}`);
        return words.every((word) => text.includes(word));
      })
      .sort(COMPARATORS[sort] || COMPARATORS.due);
  }

  function counts(day = today()) {
    const done = tasks.filter((task) => task.status === 'done').length;
    return {
      total: tasks.length,
      open: tasks.length - done,
      overdue: tasks.filter((task) => isOverdue(task, day)).length,
      done,
    };
  }

  const categories = () => [...new Set(tasks.map((task) => task.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he'));

  /* ---------- גיבוי ---------- */

  const exportData = () => JSON.stringify({ version: TaskStorage.VERSION, tasks }, null, 2);

  // בודק קובץ בלי לשנות דבר. קובץ עם משימה פגומה אחת נדחה כולו.
  function parseImport(text) {
    let data;
    try {
      data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      return { ok: false, error: 'הקובץ אינו JSON תקין.' };
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.tasks)) {
      return { ok: false, error: 'זה לא קובץ גיבוי של המערכת: לא נמצאה בו רשימת משימות.' };
    }
    if (!TaskStorage.canRead(data.version)) {
      return { ok: false, error: 'הקובץ נוצר בגרסה שהמערכת הזו לא מכירה.' };
    }
    const imported = [];
    const ids = new Set();
    for (const [index, record] of data.tasks.entries()) {
      const task = parseTask(record);
      if (!task) return { ok: false, error: `משימה מספר ${index + 1} בקובץ אינה תקינה.` };
      if (ids.has(task.id)) return { ok: false, error: `משימה מספר ${index + 1} בקובץ מופיעה פעמיים.` };
      ids.add(task.id);
      imported.push(task);
    }
    return { ok: true, tasks: imported };
  }

  const replaceAll = (next) => commit(next.slice());

  return {
    STATUSES, PRIORITIES, SORTS, FREQUENCIES, TITLE_MAX, DESCRIPTION_MAX,
    today, isOverdue, isDueToday, nextDueDate,
    init, getAll, getTask, createTask, updateTask, deleteTask, restoreTask,
    query, counts, categories, exportData, parseImport, replaceAll,
  };
})();
