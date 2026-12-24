'use strict';

/* קריאה וכתיבה ל-localStorage. הקובץ היחיד שנוגע באחסון. */
window.TaskStorage = (() => {
  const TASKS_KEY = 'task-manager';
  const PREFS_KEY = 'task-manager-prefs';
  const BACKUP_PREFIX = 'task-manager-backup-';
  const VERSION = 2;
  // גרסה 1 זהה, רק בלי השדה recurrence. המשימות מומרות בקריאה ונכתבות כגרסה 2 בשמירה הבאה.
  const READABLE_VERSIONS = [1, VERSION];

  // נדלק כשנמצאו נתונים פגומים ולא הצלחנו לגבות אותם: אסור לדרוס אותם.
  let writeLocked = false;

  const canRead = (version) => READABLE_VERSIONS.includes(version);

  function describeError(error) {
    if (writeLocked) return { code: 'locked', message: 'הנתונים השמורים פגומים ולא היה אפשר לגבות אותם, ולכן השמירה מושהית.' };
    const isFull = error && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    return isFull
      ? { code: 'full', message: 'האחסון של הדפדפן מלא.' }
      : { code: 'blocked', message: 'הדפדפן חוסם שמירת נתונים באתר הזה.' };
  }

  /**
   * קורא את המשימות.
   * parseTask מקבלת רשומה גולמית ומחזירה משימה תקינה או null.
   * מחזיר { tasks, error, recovery }; ‏recovery קיים רק אם נמצאו נתונים פגומים.
   */
  function loadTasks(parseTask = (task) => task) {
    writeLocked = false;
    let raw;
    try {
      raw = localStorage.getItem(TASKS_KEY);
    } catch (error) {
      return { tasks: [], error: describeError(error), recovery: null };
    }
    if (raw === null) return { tasks: [], error: null, recovery: null };

    let tasks = [];
    let lost = null; // כמה רשומות נפסלו; null אם כל המבנה פגום
    try {
      const data = JSON.parse(raw);
      if (data && canRead(data.version) && Array.isArray(data.tasks)) {
        const ids = new Set();
        for (const record of data.tasks) {
          const task = parseTask(record);
          if (task && !ids.has(task.id)) {
            ids.add(task.id);
            tasks.push(task);
          }
        }
        lost = data.tasks.length - tasks.length;
      }
    } catch {
      tasks = [];
    }
    if (lost === 0) return { tasks, error: null, recovery: null };

    const recovery = { raw, lost, kept: tasks.length, backupKey: BACKUP_PREFIX + Date.now() };
    try {
      localStorage.setItem(recovery.backupKey, raw);
    } catch (error) {
      writeLocked = true;
      return { tasks, error: describeError(error), recovery: { ...recovery, backupKey: null } };
    }
    // כותבים את הרשימה הנקייה כבר עכשיו, כדי שרענון לא ייצור גיבוי נוסף.
    return { tasks, error: saveTasks(tasks).error, recovery };
  }

  function saveTasks(tasks) {
    if (writeLocked) return { ok: false, error: describeError() };
    try {
      localStorage.setItem(TASKS_KEY, JSON.stringify({ version: VERSION, tasks }));
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: describeError(error) };
    }
  }

  function loadPrefs() {
    try {
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY));
      return prefs && typeof prefs === 'object' ? prefs : {};
    } catch {
      return {};
    }
  }

  // כשל בשמירת העדפות לא מאבד מידע, ולכן לא מדווח למשתמש.
  function savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch { /* ההעדפות יישארו עד סגירת הדף */ }
  }

  return { TASKS_KEY, VERSION, canRead, loadTasks, saveTasks, loadPrefs, savePrefs };
})();
