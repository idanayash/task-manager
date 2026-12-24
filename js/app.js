'use strict';

/* אתחול וחיבור אירועים. */
(() => {
  const { $ } = UI;
  const NO_FILTERS = { search: '', status: '', priority: '', category: '' };

  /* ---------- מצב ---------- */

  // העדפות שמורות עלולות להיות ישנות או ערוכות ביד, ולכן כל ערך נבדק.
  function readPrefs() {
    const saved = TaskStorage.loadPrefs();
    const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
    const category = typeof saved.category === 'string' && /^(none|c:.+)$/s.test(saved.category) ? saved.category : '';
    return {
      theme: pick(saved.theme, ['system', 'light', 'dark'], 'system'),
      view: pick(saved.view, ['list', 'board'], 'list'),
      filters: {
        search: '',
        status: pick(saved.status, ['open', 'overdue', ...Tasks.STATUSES], ''),
        priority: pick(saved.priority, Tasks.PRIORITIES, ''),
        category,
        sort: pick(saved.sort, Tasks.SORTS, 'due'),
      },
    };
  }

  const state = readPrefs();
  let today = Tasks.today();
  let editingId = null;
  let formSnapshot = '';
  let hasUnsaved = false;

  // טקסט החיפוש לא נשמר: רשימה מסוננת לפי מילה ישנה נראית כמו משימות שנעלמו.
  function savePrefs() {
    const { search, ...filters } = state.filters;
    TaskStorage.savePrefs({ theme: state.theme, view: state.view, ...filters });
  }

  const render = () => UI.render({ filters: state.filters, view: state.view, today });

  function reportSave(error) {
    hasUnsaved = Boolean(error);
    UI.notice('save', error && `${error.message} השינויים האחרונים יאבדו בסגירת הדף. כדאי לייצא אותם לקובץ.`, 'ייצוא לקובץ', exportTasks);
  }

  // כל שינוי בנתונים עובר כאן: דיווח על השמירה ואז ציור.
  function applied(result) {
    if (!result.ok) {
      UI.toast({ text: result.errors.form || Object.values(result.errors)[0] });
      render();
      return false;
    }
    if (!result.unchanged) reportSave(result.saveError);
    render();
    return true;
  }

  function loadTasks() {
    const { error, recovery } = Tasks.init();
    if (recovery) {
      const found = recovery.kept
        ? `חלק מהנתונים השמורים היו פגומים. נטענו: ${UI.taskCount(recovery.kept)}. לא נטענו: ${UI.taskCount(recovery.lost)}.`
        : 'הנתונים השמורים היו פגומים, ולכן הרשימה מתחילה ריקה.';
      const kept = recovery.backupKey ? ' עותק מלא של הנתונים המקוריים נשמר בדפדפן, ואפשר גם להוריד אותו.' : ' כדאי להוריד עותק שלהם עכשיו.';
      UI.notice('recovery', found + kept, 'הורדת העותק', () => download(recovery.raw, `task-manager-damaged-${today}.json`));
    }
    if (error) reportSave(error);
  }

  /* ---------- משימות ---------- */

  function openForm(id = null) {
    const task = id && Tasks.getTask(id);
    if (id && !task) return render();
    editingId = id;
    UI.openForm(task);
    formSnapshot = JSON.stringify(UI.readForm());
  }

  function closeForm() {
    const isDirty = JSON.stringify(UI.readForm()) !== formSnapshot;
    if (!isDirty) return $('task-dialog').close();
    UI.confirm({
      title: 'לסגור בלי לשמור?',
      text: 'מה שנכתב בטופס יימחק.',
      yes: 'סגירה בלי שמירה',
      no: 'המשך עריכה',
    }).then((yes) => { if (yes) $('task-dialog').close(); });
  }

  function submitForm(event) {
    event.preventDefault();
    const input = UI.readForm();
    // תאריך שהוקלד חלקית מגיע כערך ריק, ובלי הבדיקה הזו הוא היה נעלם בשקט.
    if ($('field-dueDate').validity.badInput) input.dueDate = 'partial';

    const isNew = editingId === null;
    const result = isNew ? Tasks.createTask(input) : Tasks.updateTask(editingId, input);
    if (!result.ok) return UI.showErrors(result.errors);

    $('task-dialog').close();
    applied(result);
    // הכפתור שפתח את הטופס אולי כבר לא קיים, למשל זה של הרשימה הריקה.
    if (document.activeElement === document.body) $('add').focus();

    const isVisible = UI.cards().some((card) => card.dataset.id === result.task.id);
    const message = (isNew ? 'המשימה נוספה.' : 'השינויים נשמרו.') + nextText(result.next);
    if (result.saveError) return;
    if (isVisible && result.next) UI.toast({ text: message });
    else if (isVisible) UI.announce(message);
    else UI.toast({ text: `${message} הסינון הנוכחי מסתיר אותה.`, actionLabel: 'ניקוי סינון', onAction: clearFilters });
  }

  const nextText = (next) => (next ? ` המועד הבא: ${UI.formatDay(next.dueDate, today)}.` : '');

  function setStatus(id, status) {
    const result = Tasks.updateTask(id, { status });
    if (!applied(result)) return;
    if (result.next) UI.toast({ text: `המשימה בוצעה.${nextText(result.next)}` });
    else UI.announce(`הסטטוס שונה: ${UI.STATUS_LABELS[status]}`);
  }

  function deleteTask(id) {
    const position = UI.cards().findIndex((card) => card.dataset.id === id);
    const result = Tasks.deleteTask(id);
    if (!applied(result)) return;

    const toast = UI.toast({
      text: 'נמחקה:',
      name: result.task.title,
      actionLabel: 'ביטול',
      onAction: () => {
        applied(Tasks.restoreTask(result.task, result.index));
        UI.restoreFocus({ id, action: 'delete', index: position });
        UI.announce('המשימה שוחזרה.');
      },
      onExpire: (hadFocus) => { if (hadFocus) UI.restoreFocus({ id, action: 'edit', index: position }); },
    });
    // הפוקוס עובר לביטול, כדי שגם מי שעובד במקלדת יספיק ללחוץ בתוך 5 שניות.
    toast.querySelector('button').focus();
  }

  /* ---------- סינון ותצוגה ---------- */

  function setFilters(changes) {
    Object.assign(state.filters, changes);
    savePrefs();
    const shown = render();
    UI.announce(shown ? `מוצגות: ${UI.taskCount(shown)}` : 'לא נמצאו משימות');
  }

  function clearFilters() {
    $('search').value = '';
    UI.setDirection($('search'));
    setFilters(NO_FILTERS);
    $('search').focus();
  }

  function setView(view) {
    state.view = view;
    savePrefs();
    render();
  }

  function setTheme(theme) {
    state.theme = theme;
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    document.querySelector(`[name="theme"][value="${theme}"]`).checked = true;
  }

  /* ---------- גיבוי ---------- */

  function download(text, filename) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function exportTasks() {
    download(Tasks.exportData(), `task-manager-${today}.json`);
    UI.toast({ text: `קובץ הגיבוי מוכן, עם ${UI.taskCount(Tasks.getAll().length)}.` });
  }

  async function importTasks(file) {
    let parsed;
    try {
      parsed = Tasks.parseImport(await file.text());
    } catch {
      parsed = { ok: false, error: 'לא היה אפשר לקרוא את הקובץ.' };
    }
    if (!parsed.ok) {
      return UI.notice('import', `הייבוא לא בוצע והמשימות הקיימות לא השתנו. ${parsed.error}`, 'בחירת קובץ אחר', chooseImportFile);
    }
    UI.notice('import', '');

    const existing = Tasks.getAll().length;
    const approved = existing === 0 || await UI.confirm({
      title: 'להחליף את המשימות הקיימות?',
      text: `בקובץ יש ${UI.taskCount(parsed.tasks.length)}. הייבוא ימחק את מה שיש עכשיו (${UI.taskCount(existing)}) ואי אפשר לבטל אותו.`,
      yes: 'החלפת המשימות',
      no: 'ביטול',
    });
    if (!approved) return;
    applied(Tasks.replaceAll(parsed.tasks));
    UI.toast({ text: `הייבוא הושלם: ${UI.taskCount(parsed.tasks.length)}.` });
  }

  const chooseImportFile = () => $('import-file').click();

  /* ---------- אירועים ---------- */

  function bindTasks() {
    const view = $('view');
    const idOf = (target) => target.closest('.task').dataset.id;

    view.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.empty === 'add') openForm();
      if (button.dataset.empty === 'clear') clearFilters();
      if (button.dataset.action === 'edit') openForm(idOf(button));
      if (button.dataset.action === 'delete') deleteTask(idOf(button));
    });

    view.addEventListener('change', (event) => {
      const { target } = event;
      if (target.dataset.action === 'status') setStatus(idOf(target), target.value);
      if (target.dataset.action === 'toggle') setStatus(idOf(target), target.checked ? 'done' : 'todo');
    });
  }

  function bindDragAndDrop() {
    const view = $('view');
    let draggedId = null;

    const markColumn = (column) => {
      for (const node of view.querySelectorAll('.column')) node.classList.toggle('drop-target', node === column);
    };

    view.addEventListener('dragstart', (event) => {
      const card = event.target.closest?.('.task[draggable]');
      if (!card) return;
      draggedId = card.dataset.id;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', draggedId);
      card.classList.add('dragging');
    });

    view.addEventListener('dragover', (event) => {
      if (!draggedId) return;
      const column = event.target.closest('.column');
      markColumn(column);
      if (!column) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    });

    view.addEventListener('dragleave', (event) => {
      if (!view.contains(event.relatedTarget)) markColumn(null);
    });

    view.addEventListener('drop', (event) => {
      const column = event.target.closest('.column');
      if (!draggedId || !column) return;
      event.preventDefault();
      const id = draggedId;
      draggedId = null;
      setStatus(id, column.dataset.column);
    });

    // על document: אחרי drop הכרטיס המקורי כבר הוחלף.
    document.addEventListener('dragend', () => {
      draggedId = null;
      markColumn(null);
      view.querySelector('.dragging')?.classList.remove('dragging');
    });
  }

  function bindForm() {
    const dialog = $('task-dialog');
    $('add').addEventListener('click', () => openForm());
    $('task-form').addEventListener('submit', submitForm);
    $('task-form').addEventListener('input', ({ target }) => {
      UI.clearError(target.name);
      if (target.name === 'repeat') {
        UI.updateRepeat();
        UI.clearError('dueDate'); // תאריך היעד הוא חובה רק כשיש חזרה
      }
      if (target.name === 'title' || target.name === 'description') UI.updateCounter(target.name);
      if (['title', 'description', 'category'].includes(target.name)) UI.setDirection(target);
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeForm();
    });
    for (const button of dialog.querySelectorAll('[data-close]')) button.addEventListener('click', closeForm);
  }

  function bindToolbar() {
    $('search').addEventListener('input', ({ target }) => {
      UI.setDirection(target);
      setFilters({ search: target.value });
    });
    for (const select of document.querySelectorAll('[data-filter]')) {
      select.addEventListener('change', () => setFilters({ [select.dataset.filter]: select.value }));
    }
    for (const button of document.querySelectorAll('[data-counter]')) {
      const status = button.dataset.counter;
      button.addEventListener('click', () => setFilters({ status: state.filters.status === status ? '' : status }));
    }
    for (const button of document.querySelectorAll('[data-view]')) {
      button.addEventListener('click', () => setView(button.dataset.view));
    }
    $('clear-filters').addEventListener('click', clearFilters);
    $('filters-toggle').addEventListener('click', ({ currentTarget }) => {
      const isOpen = $('filters').classList.toggle('open');
      currentTarget.setAttribute('aria-expanded', String(isOpen));
    });
  }

  function bindMenu() {
    const menu = $('menu');
    document.addEventListener('click', (event) => {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !menu.open) return;
      menu.open = false;
      menu.querySelector('summary').focus();
    });
    menu.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
    });
    for (const radio of menu.querySelectorAll('[name="theme"]')) {
      radio.addEventListener('change', () => { setTheme(radio.value); savePrefs(); });
    }
    $('export').addEventListener('click', () => { menu.open = false; exportTasks(); });
    $('import').addEventListener('click', () => { menu.open = false; chooseImportFile(); });
    $('import-file').addEventListener('change', ({ target }) => {
      const [file] = target.files;
      if (file) importTasks(file).finally(() => { target.value = ''; });
    });
  }

  function bindPage() {
    // שינוי בלשונית אחרת: טוענים מחדש, אחרת השמירה הבאה כאן הייתה דורסת אותו.
    window.addEventListener('storage', (event) => {
      if (hasUnsaved || (event.key !== null && event.key !== TaskStorage.TASKS_KEY)) return;
      loadTasks();
      render();
    });
    window.addEventListener('beforeunload', (event) => {
      if (hasUnsaved) event.preventDefault();
    });

    // דף שנשאר פתוח אחרי חצות צריך לעדכן מה באיחור ומה להיום.
    const checkDay = () => {
      if (Tasks.today() === today) return;
      today = Tasks.today();
      render();
    };
    setInterval(checkDay, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
  }

  setTheme(state.theme);
  loadTasks();
  bindTasks();
  bindDragAndDrop();
  bindForm();
  bindToolbar();
  bindMenu();
  bindPage();
  render();
})();
