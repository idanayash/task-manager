'use strict';

/* ציור המסך. כל טקסט נכנס כצומת טקסט, אף פעם לא דרך innerHTML. */
window.UI = (() => {
  const STATUS_LABELS = { todo: 'לביצוע', doing: 'בתהליך', done: 'בוצע' };
  const PRIORITY_LABELS = { low: 'עדיפות נמוכה', medium: 'עדיפות בינונית', high: 'עדיפות גבוהה' };
  // [אחת, שתיים, רבים]
  const REPEAT_UNITS = {
    daily: ['יום', 'יומיים', 'ימים'],
    weekly: ['שבוע', 'שבועיים', 'שבועות'],
    monthly: ['חודש', 'חודשיים', 'חודשים'],
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const $ = (id) => document.getElementById(id);

  /* ---------- עזרים ---------- */

  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === false || value == null) continue;
      node.setAttribute(name, value === true ? '' : value);
    }
    node.append(...children.filter((child) => child !== null));
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }

  // טקסט של משתמש: bdi שומר על סדר נכון כשעברית ואנגלית באותה שורה.
  const userText = (text) => el('bdi', {}, text);

  const taskCount = (n) => (n === 1 ? 'משימה אחת' : `${n} משימות`);

  /* ---------- תאריכים ---------- */

  const parseDay = (day) => {
    const [year, month, date] = day.split('-').map(Number);
    return new Date(year, month - 1, date);
  };

  function formatDay(day, today) {
    const sameYear = day.slice(0, 4) === today.slice(0, 4);
    return parseDay(day).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: sameYear ? undefined : 'numeric' });
  }

  function dueText(task, today) {
    const days = Math.round((parseDay(task.dueDate) - parseDay(today)) / 864e5);
    const date = formatDay(task.dueDate, today);
    if (Tasks.isDueToday(task, today)) return 'להיום';
    if (Tasks.isOverdue(task, today)) {
      if (days === -1) return `באיחור של יום, ${date}`;
      if (days === -2) return `באיחור של יומיים, ${date}`;
      return `באיחור של ${-days} ימים, ${date}`;
    }
    if (days === 1) return `מחר, ${date}`;
    return date;
  }

  function repeatText({ freq, interval }) {
    const [one, two, many] = REPEAT_UNITS[freq];
    if (interval === 1) return `כל ${one}`;
    return interval === 2 ? `כל ${two}` : `כל ${interval} ${many}`;
  }

  /* ---------- כרטיס ---------- */

  function renderMeta(task, today) {
    const items = [];
    if (task.dueDate) {
      const overdue = Tasks.isOverdue(task, today);
      const state = overdue ? 'due-overdue' : Tasks.isDueToday(task, today) ? 'due-today' : null;
      items.push(el('li', { class: state }, icon(overdue ? 'alert' : 'calendar'), dueText(task, today)));
    }
    if (task.recurrence) items.push(el('li', {}, icon('repeat'), repeatText(task.recurrence)));
    items.push(el('li', { class: `priority-${task.priority}` }, icon(task.priority), PRIORITY_LABELS[task.priority]));
    if (task.category) {
      items.push(el('li', {}, icon('tag'), el('span', { class: 'visually-hidden' }, 'קטגוריה: '), userText(task.category)));
    }
    return el('ul', { class: 'task-meta' }, ...items);
  }

  function renderTask(task, today, inBoard) {
    const select = el('select', { 'data-action': 'status', 'aria-label': `סטטוס: ${task.title}` },
      ...Tasks.STATUSES.map((status) => el('option', { value: status, selected: status === task.status }, STATUS_LABELS[status])));

    return el('li', { class: 'task', 'data-id': task.id, 'data-status': task.status, draggable: inBoard ? 'true' : null },
      inBoard ? null : el('label', { class: 'task-check' },
        el('input', { type: 'checkbox', 'data-action': 'toggle', 'aria-label': `בוצעה: ${task.title}`, checked: task.status === 'done' })),
      el('div', { class: 'task-body' },
        el('h3', {}, userText(task.title)),
        task.description ? el('p', { class: 'task-description' }, userText(task.description)) : null,
        renderMeta(task, today)),
      el('span', { class: 'select task-status' }, select, icon('chevron')),
      el('div', { class: 'task-actions' },
        el('button', { type: 'button', class: 'button button-quiet', 'data-action': 'edit', 'aria-label': `עריכה: ${task.title}`, title: 'עריכה' }, icon('edit')),
        el('button', { type: 'button', class: 'button button-quiet', 'data-action': 'delete', 'aria-label': `מחיקה: ${task.title}`, title: 'מחיקה' }, icon('trash'))));
  }

  /* ---------- תצוגות ---------- */

  const renderList = (tasks, today) => [
    el('h2', { class: 'visually-hidden' }, 'רשימת משימות'),
    el('ul', { class: 'task-list' }, ...tasks.map((task) => renderTask(task, today, false))),
  ];

  const renderBoard = (tasks, today) => [
    el('div', { class: 'board' }, ...Tasks.STATUSES.map((status) => {
      const items = tasks.filter((task) => task.status === status);
      return el('section', { class: 'column', 'data-column': status, 'aria-labelledby': `column-${status}` },
        el('div', { class: 'column-header' },
          el('h2', { id: `column-${status}` }, STATUS_LABELS[status]),
          el('span', { 'aria-label': taskCount(items.length), role: 'img' }, String(items.length))),
        el('ul', { class: 'column-tasks' }, ...items.map((task) => renderTask(task, today, true))),
        items.length ? null : el('p', { class: 'column-empty' }, 'אין כאן משימות.'));
    })),
  ];

  const renderEmpty = (hasTasks) => [hasTasks
    ? el('div', { class: 'empty' },
      el('h2', {}, 'לא נמצאו משימות'),
      el('p', {}, 'אין משימה שמתאימה לחיפוש ולסינון. אפשר לשנות אותם או להציג שוב את הכול.'),
      el('button', { type: 'button', class: 'button', 'data-empty': 'clear' }, 'ניקוי סינון'))
    : el('div', { class: 'empty' },
      el('h2', {}, 'מה צריך לעשות?'),
      el('p', {}, 'כאן יופיעו המשימות, עם תאריך יעד, עדיפות וקטגוריה. מספיקה כותרת כדי להתחיל.'),
      el('button', { type: 'button', class: 'button button-primary', 'data-empty': 'add' }, icon('plus'), 'הוספת משימה ראשונה')),
  ];

  /* ---------- פוקוס ---------- */

  // הציור מחליף את כל הכרטיסים, ולכן זוכרים איפה היה הפוקוס ומחזירים אותו.
  function captureFocus() {
    const active = document.activeElement;
    const card = active && active.closest('#view .task');
    if (!card) return null;
    return { id: card.dataset.id, action: active.dataset.action, index: cards().indexOf(card) };
  }

  const cards = () => [...$('view').querySelectorAll('.task')];

  // אם המשימה כבר לא מוצגת, הפוקוס עובר לשכנה שתפסה את מקומה.
  function restoreFocus(saved) {
    if (!saved) return;
    const list = cards();
    const same = list.find((card) => card.dataset.id === saved.id);
    const card = same || list[Math.min(saved.index, list.length - 1)];
    const target = card && card.querySelector(`[data-action="${same ? saved.action : 'edit'}"]`);
    (target || $('view').querySelector('[data-empty]') || $('add')).focus({ preventScroll: Boolean(same) });
  }

  /* ---------- ציור מלא ---------- */

  function renderCategories(selected) {
    const names = Tasks.categories();
    $('categories').replaceChildren(...names.map((name) => el('option', { value: name })));

    // קטגוריה שנבחרה נשארת ברשימה גם אם המשימה האחרונה שלה נמחקה.
    if (selected.startsWith('c:') && !names.includes(selected.slice(2))) names.push(selected.slice(2));
    const select = $('filter-category');
    select.replaceChildren(
      el('option', { value: '' }, 'כל הקטגוריות'),
      ...names.map((name) => el('option', { value: `c:${name}` }, name)),
      el('option', { value: 'none' }, 'ללא קטגוריה'));
    select.value = selected;
  }

  function render({ filters, view, today }) {
    const focus = captureFocus();
    const counts = Tasks.counts(today);
    const tasks = Tasks.query(filters, today);
    const activeFilters = ['status', 'priority', 'category'].filter((name) => filters[name]);
    const isFiltered = activeFilters.length > 0 || filters.search.trim() !== '';

    $('today').textContent = parseDay(today).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
    for (const name of ['open', 'overdue', 'done']) $(`count-${name}`).textContent = counts[name];
    for (const button of document.querySelectorAll('[data-counter]')) {
      button.setAttribute('aria-pressed', String(filters.status === button.dataset.counter));
      button.classList.toggle('has-overdue', button.dataset.counter === 'overdue' && counts.overdue > 0);
    }
    for (const button of document.querySelectorAll('[data-view]')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === view));
    }

    renderCategories(filters.category);
    for (const select of document.querySelectorAll('[data-filter]')) {
      select.value = filters[select.dataset.filter];
      select.classList.toggle('active', activeFilters.includes(select.dataset.filter));
    }
    $('filters-toggle-label').textContent = activeFilters.length ? `סינון (${activeFilters.length})` : 'סינון';

    $('toolbar').hidden = counts.total === 0;
    $('results').hidden = !isFiltered || tasks.length === 0;
    $('results-text').textContent = tasks.length === 1
      ? `מוצגת משימה אחת מתוך ${counts.total}`
      : `מוצגות ${tasks.length} מתוך ${taskCount(counts.total)}`;

    const content = tasks.length === 0
      ? renderEmpty(counts.total > 0)
      : view === 'board' ? renderBoard(tasks, today) : renderList(tasks, today);
    $('view').replaceChildren(...content);
    restoreFocus(focus);
    return tasks.length;
  }

  /* ---------- הודעות ---------- */

  let liveTimer;
  function announce(message) {
    clearTimeout(liveTimer);
    $('live').textContent = '';
    liveTimer = setTimeout(() => { $('live').textContent = message; }, 150);
  }

  // הודעה זמנית. name הוא טקסט של משתמש, ומוצג בנפרד כדי שאפשר יהיה לקצר אותו.
  function toast({ text, name, actionLabel, onAction, onExpire, duration = 5000 }) {
    const node = el('div', { class: 'toast' }, el('p', {}, el('span', {}, text), name ? userText(name) : null));
    const close = () => {
      clearTimeout(timer);
      const hadFocus = node.contains(document.activeElement);
      node.remove();
      return hadFocus;
    };
    const timer = setTimeout(() => {
      const hadFocus = close();
      if (onExpire) onExpire(hadFocus);
    }, duration);
    if (actionLabel) {
      const button = el('button', { type: 'button', class: 'button-link' }, actionLabel);
      button.addEventListener('click', () => { close(); onAction(); });
      node.append(button);
    }
    $('toasts').append(node);
    announce(`${text} ${name || ''}${actionLabel ? `. אפשר ללחוץ על ${actionLabel}.` : ''}`);
    return node;
  }

  // הודעה שנשארת על המסך. קריאה עם message ריק מסירה אותה.
  function notice(id, message, actionLabel, onAction) {
    const existing = $(`notice-${id}`);
    if (existing && message && existing.dataset.message === message) return;
    if (existing) existing.remove();
    if (!message) return;
    const node = el('div', { class: 'notice', id: `notice-${id}`, 'data-message': message }, el('p', {}, message));
    if (actionLabel) {
      const button = el('button', { type: 'button', class: 'button' }, actionLabel);
      button.addEventListener('click', onAction);
      node.append(button);
    }
    $('notices').append(node);
  }

  /* ---------- טופס ---------- */

  const FIELDS = ['title', 'description', 'status', 'priority', 'dueDate', 'category'];
  const ERROR_FIELDS = [...FIELDS, 'recurrence'];
  // החזרה היא ערך אחד שמורכב משלושה שדות בטופס.
  const REPEAT_INPUTS = ['repeat', 'interval', 'unit'];
  const inputFor = (name) => $(name === 'recurrence' ? 'field-interval' : `field-${name}`);

  // שדה ריק נשאר מימין לשמאל; שדה עם טקסט מסתדר לפי השפה שלו.
  function setDirection(input) {
    input.dir = input.value ? 'auto' : 'rtl';
  }

  function updateCounter(name) {
    const max = name === 'title' ? Tasks.TITLE_MAX : Tasks.DESCRIPTION_MAX;
    const length = $(`field-${name}`).value.trim().length;
    const counter = $(`counter-${name}`);
    counter.textContent = length > max * 0.8 ? `${length} מתוך ${max}` : '';
    counter.classList.toggle('over', length > max);
  }

  function updateRepeat() {
    const { value } = $('field-repeat');
    $('repeat-custom').hidden = value !== 'custom';
    $('repeat-hint').hidden = value === '';
    $('dueDate-optional').hidden = value !== '';
    $('field-dueDate').required = value !== '';
  }

  function fillRepeat(recurrence) {
    const isCustom = Boolean(recurrence) && recurrence.interval > 1;
    $('field-repeat').value = isCustom ? 'custom' : recurrence ? recurrence.freq : '';
    $('field-interval').value = isCustom ? recurrence.interval : 2;
    $('field-unit').value = isCustom ? recurrence.freq : 'weekly';
    updateRepeat();
  }

  function readRepeat() {
    const freq = $('field-repeat').value;
    if (!freq) return null;
    if (freq !== 'custom') return { freq, interval: 1 };
    return { freq: $('field-unit').value, interval: Number($('field-interval').value) };
  }

  function fillForm(values) {
    const form = $('task-form');
    form.reset();
    for (const name of FIELDS) form.elements[name].value = values[name] ?? '';
    fillRepeat(values.recurrence);
    ['title', 'description', 'category'].forEach((name) => setDirection($(`field-${name}`)));
    ['title', 'description'].forEach(updateCounter);
    showErrors({});
  }

  function readForm() {
    const { elements } = $('task-form');
    return { ...Object.fromEntries(FIELDS.map((name) => [name, elements[name].value])), recurrence: readRepeat() };
  }

  function showErrors(errors) {
    let first = null;
    for (const name of ERROR_FIELDS) {
      $(`error-${name}`).textContent = errors[name] || '';
      const input = inputFor(name);
      if (!input) continue;
      if (errors[name]) {
        input.setAttribute('aria-invalid', 'true');
        first = first || input;
      } else {
        input.removeAttribute('aria-invalid');
      }
    }
    $('error-form').textContent = errors.form || '';
    if (first) first.focus();
  }

  function clearError(inputName) {
    const name = REPEAT_INPUTS.includes(inputName) ? 'recurrence' : inputName;
    $(`error-${name}`).textContent = '';
    const input = inputFor(name);
    if (input) input.removeAttribute('aria-invalid');
  }

  function openForm(task) {
    $('task-dialog-title').textContent = task ? 'עריכת משימה' : 'משימה חדשה';
    $('task-submit').textContent = task ? 'שמירת שינויים' : 'הוספת משימה';
    fillForm(task || { status: 'todo', priority: 'medium' });
    $('task-dialog').showModal();
    $('field-title').focus();
  }

  // מחזיר true רק אם המשתמש אישר. Esc נחשב לסירוב.
  function confirm({ title, text, yes, no }) {
    const dialog = $('confirm-dialog');
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    $('confirm-yes').textContent = yes;
    $('confirm-no').textContent = no;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise((resolve) => {
      // ‏close נשלח באיחור, ולכן אירוע של חלון קודם יכול להגיע כשהחדש כבר פתוח.
      const onClose = () => {
        if (dialog.open) return;
        dialog.removeEventListener('close', onClose);
        resolve(dialog.returnValue === 'yes');
      };
      dialog.addEventListener('close', onClose);
    });
  }

  return {
    STATUS_LABELS, $, taskCount, formatDay, render, restoreFocus, cards,
    announce, toast, notice,
    openForm, readForm, showErrors, clearError, setDirection, updateCounter, updateRepeat, confirm,
  };
})();
