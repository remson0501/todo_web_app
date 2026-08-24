(function () {
  "use strict";

  // ─────────────────────────────────────
  // Storage
  // ─────────────────────────────────────
  const STORAGE_KEY = "glacier-todos-v1";
  const SORT_KEY = "glacier-todos-sort";

  function loadTasks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      return data;
    } catch {
      return [];
    }
  }

  function saveTasks(tasks) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }

  function loadSort() {
    const saved = localStorage.getItem(SORT_KEY);
    return saved === "priority" || saved === "due" ? saved : "manual";
  }

  function ensureManualSort() {
    if (sort === "manual") return;
    // Reorder the tasks array to match the currently displayed (sorted) order
    const visible = getVisibleTasks();
    const visibleIds = new Set(visible.map((t) => t.id));
    const hidden = tasks.filter((t) => !visibleIds.has(t.id));
    tasks = [...visible, ...hidden];
    saveTasks(tasks);
    sort = "manual";
    sortSelect.value = "manual";
    localStorage.setItem(SORT_KEY, sort);
    showToast("Switched to manual order");
  }

  // ─────────────────────────────────────
  // State
  // ─────────────────────────────────────
  let tasks = loadTasks();
  let filter = "all";
  let sort = loadSort();
  let calendarMode = false;
  let selectedDate = null;
  const calendarState = { viewDate: new Date() };
  let dragSrcIndex = null;
  let pendingRemovals = new Set();
  let previousTaskIds = new Set();
  const touchDragState = { active: false, startY: 0, startX: 0, clone: null, srcLi: null, srcId: null, srcIndex: -1, placeholder: null, currentTargetIndex: -1 };

  // ─────────────────────────────────────
  // DOM refs
  // ─────────────────────────────────────
  const form = document.getElementById("task-form");
  const input = document.getElementById("task-input");
  const prioritySelect = document.getElementById("priority-select");
  const dueInput = document.getElementById("due-input");
  const taskList = document.getElementById("task-list");
  const emptyState = document.getElementById("empty-state");
  const taskCounter = document.getElementById("task-counter");
  const clearCompletedBtn = document.getElementById("clear-completed");
  const filterBtns = document.querySelectorAll(".filter-btn");
  const sortSelect = document.getElementById("sort-select");
  const toastContainer = document.getElementById("toast-container");

  // ─────────────────────────────────────
  // Helpers
  // ─────────────────────────────────────
  function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function isOverdue(dueDate, completed) {
    if (!dueDate || completed) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return new Date(dueDate) < today;
  }

  function formatDate(dueDate) {
    if (!dueDate) return "";
    const d = new Date(dueDate);
    const now = new Date();
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (isToday) return "Today";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // ─────────────────────────────────────
  // Filtering / Sorting
  // ─────────────────────────────────────
  function getVisibleTasks() {
    let list = tasks.filter((t) => !pendingRemovals.has(t.id));

    if (filter === "active") {
      list = list.filter((t) => !t.completed);
    } else if (filter === "completed") {
      list = list.filter((t) => t.completed);
    }

    if (calendarMode && selectedDate) {
      list = list.filter((t) => t.due === selectedDate);
    }

    if (sort === "priority") {
      const order = { high: 0, medium: 1, low: 2 };
      list.sort((a, b) => order[a.priority] - order[b.priority]);
    } else if (sort === "due") {
      list.sort((a, b) => {
        if (!a.due && !b.due) return 0;
        if (!a.due) return 1;
        if (!b.due) return -1;
        return new Date(a.due) - new Date(b.due);
      });
    }
    // manual: keep array order

    return list;
  }

  // ─────────────────────────────────────
  // Rendering
  // ─────────────────────────────────────
  function render() {
    const calendarView = document.getElementById("calendar-view");
    calendarView.hidden = !calendarMode;
    if (calendarMode) renderCalendar();

    const visible = getVisibleTasks();
    taskList.innerHTML = "";
    const currentIds = new Set();

    visible.forEach((task, index) => {
      currentIds.add(task.id);
      const isNew = !previousTaskIds.has(task.id);
      const li = document.createElement("li");
      li.className = "task-item";
      if (isNew) li.classList.add("task-enter");
      if (sort !== "manual") li.classList.add("no-drag");
      li.setAttribute("data-id", task.id);
      li.setAttribute("draggable", sort === "manual" ? "true" : "false");
      if (task.completed) li.classList.add("completed");
      if (isOverdue(task.due, task.completed)) li.classList.add("overdue");

      li.innerHTML = `
        <button class="drag-handle" aria-label="Drag to reorder, or press Ctrl+Arrow to move" tabindex="0" type="button">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="9" cy="5" r="1.5" fill="currentColor" stroke="none"/>
            <circle cx="15" cy="5" r="1.5" fill="currentColor" stroke="none"/>
            <circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none"/>
            <circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none"/>
            <circle cx="9" cy="19" r="1.5" fill="currentColor" stroke="none"/>
            <circle cx="15" cy="19" r="1.5" fill="currentColor" stroke="none"/>
          </svg>
        </button>
        <label class="task-checkbox" aria-label="Mark task ${escapeHtml(task.title)} as ${task.completed ? "incomplete" : "complete"}">
          <input type="checkbox" ${task.completed ? "checked" : ""} data-action="toggle" />
          <span class="checkmark" aria-hidden="true"></span>
        </label>
        <div class="task-content">
          <span class="task-title" data-action="edit">${escapeHtml(task.title)}</span>
          <div class="task-meta">
            <span class="task-priority priority-${task.priority}">${task.priority}</span>
            ${task.due ? `<span class="task-due ${isOverdue(task.due, task.completed) ? "overdue" : ""}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                <line x1="16" y1="2" x2="16" y2="6"/>
                <line x1="8" y1="2" x2="8" y2="6"/>
                <line x1="3" y1="10" x2="21" y2="10"/>
              </svg>
              ${escapeHtml(formatDate(task.due))}
            </span>` : ""}
          </div>
        </div>
        <div class="task-actions">
          <button class="icon-btn" data-action="edit" aria-label="Edit task">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
          </button>
          <button class="icon-btn danger" data-action="delete" aria-label="Delete task">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
        </div>
      `;

      taskList.appendChild(li);
    });

    previousTaskIds = currentIds;

    emptyState.hidden = true;

    updateCounter();
  }

  function updateCounter() {
    const remaining = tasks.filter((t) => !t.completed && !pendingRemovals.has(t.id)).length;
    const newText = `${remaining} task${remaining === 1 ? "" : "s"} left`;
    if (taskCounter.textContent !== newText) {
      taskCounter.textContent = newText;
      taskCounter.classList.remove("pulse");
      void taskCounter.offsetWidth;
      taskCounter.classList.add("pulse");
    }
  }

  // ─────────────────────────────────────
  // Actions
  // ─────────────────────────────────────
  function addTask(title, priority, due) {
    const task = {
      id: generateId(),
      title: title.trim(),
      priority: priority || "medium",
      due: due || "",
      completed: false,
      createdAt: Date.now(),
    };
    tasks.unshift(task);
    saveTasks(tasks);
    render();
  }

  function toggleTask(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    saveTasks(tasks);
    render();
  }

  function updateTask(id, title) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.title = title.trim();
    saveTasks(tasks);
    render();
  }

  function removeTaskFromState(id) {
    const idx = tasks.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const removed = tasks[idx];
    tasks.splice(idx, 1);
    saveTasks(tasks);
    return { removed, index: idx };
  }

  function deleteTask(id) {
    const result = removeTaskFromState(id);
    if (!result) return;
    const { removed, index } = result;
    render();
    showToast("Task deleted", "Undo", () => {
      tasks.splice(index, 0, removed);
      saveTasks(tasks);
      render();
    });
  }

  function animateDelete(id) {
    const li = taskList.querySelector(`[data-id="${id}"]`);
    if (!li) {
      deleteTask(id);
      return;
    }
    const deleteBtn = li.querySelector("[data-action='delete']");
    if (deleteBtn) deleteBtn.disabled = true;
    li.classList.add("removing");

    setTimeout(() => {
      pendingRemovals.delete(id);
      deleteTask(id);
    }, 180);
  }

  function clearCompleted() {
    const toClear = tasks.filter((t) => t.completed && !pendingRemovals.has(t.id));
    const completedCount = toClear.length;
    if (completedCount === 0) return;
    const keepIds = new Set(toClear.map((t) => t.id));
    tasks = tasks.filter((t) => !keepIds.has(t.id));
    saveTasks(tasks);
    render();
    showToast(`Cleared ${completedCount} completed task${completedCount === 1 ? "" : "s"}`);
  }

  // ─────────────────────────────────────
  // Inline editing
  // ─────────────────────────────────────
  function startEditing(li) {
    const titleEl = li.querySelector(".task-title");
    const id = li.getAttribute("data-id");
    const task = tasks.find((t) => t.id === id);
    if (!task) return;

    const inputEl = document.createElement("input");
    inputEl.type = "text";
    inputEl.className = "task-edit-input";
    inputEl.value = task.title;
    inputEl.maxLength = 200;

    titleEl.replaceWith(inputEl);
    inputEl.focus();
    inputEl.select();

    function finish() {
      const newTitle = inputEl.value.trim();
      if (newTitle && newTitle !== task.title) {
        updateTask(id, newTitle);
      } else {
        render();
      }
    }

    inputEl.addEventListener("blur", finish);
    inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        inputEl.blur();
      } else if (e.key === "Escape") {
        render();
      }
    });
  }

  // ─────────────────────────────────────
  // Drag and drop (manual sort)
  // ─────────────────────────────────────
  function handleDragStart(e) {
    if (!e.target.closest(".drag-handle")) {
      e.preventDefault();
      return;
    }
    ensureManualSort();
    const li = e.target.closest(".task-item");
    if (!li) return;
    const draggedTask = tasks.find(t => t.id === li.getAttribute("data-id"));
    if (!draggedTask) return;
    dragSrcIndex = tasks.indexOf(draggedTask);
    li.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(dragSrcIndex));
  }

  function handleDragOver(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const li = e.target.closest(".task-item");
    if (!li) return;
    
    const list = [...taskList.children];
    const srcDomIndex = list.findIndex(el => el.getAttribute("data-id") === tasks[dragSrcIndex]?.id);
    const targetDomIndex = list.indexOf(li);
    
    if (targetDomIndex === srcDomIndex || srcDomIndex === -1) return;

    if (targetDomIndex > srcDomIndex) {
      li.parentNode.insertBefore(taskList.children[srcDomIndex], li.nextSibling);
    } else {
      li.parentNode.insertBefore(taskList.children[srcDomIndex], li);
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    const targetLi = e.target.closest(".task-item");
    if (!targetLi) return;

    // Rebuild tasks array from the final DOM order (DOM was moved during drag)
    const domOrder = [...taskList.children]
      .filter((el) => el.classList.contains("task-item"))
      .map((el) => el.getAttribute("data-id"));

    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const reordered = domOrder.map((id) => taskMap.get(id)).filter(Boolean);
    const others = tasks.filter((t) => !domOrder.includes(t.id));
    tasks = [...reordered, ...others];

    taskList.querySelectorAll(".task-item").forEach((li) => li.classList.remove("dragging"));
    dragSrcIndex = null;
    saveTasks(tasks);
    render();
  }

  function handleDragEnd(e) {
    const li = e.target.closest(".task-item");
    if (li) li.classList.remove("dragging");
    dragSrcIndex = null;
  }

  // ─────────────────────────────────────
  // Touch drag support
  // ─────────────────────────────────────
  function initTouchDrag(li, e) {
    const touch = e.touches[0];
    touchDragState.startX = touch.clientX;
    touchDragState.startY = touch.clientY;
    touchDragState.srcLi = li;
    touchDragState.srcId = li.getAttribute("data-id");
    touchDragState.srcIndex = -1;
    touchDragState.active = false;
    touchDragState.currentTargetIndex = -1;
    touchDragState.clone = null;
    touchDragState.placeholder = null;

    document.addEventListener("touchmove", handleTouchMove, { passive: false });
    document.addEventListener("touchend", handleTouchEnd);
    document.addEventListener("touchcancel", handleTouchEnd);
  }

  function handleTouchMove(e) {
    if (!touchDragState.srcLi) return;
    const touch = e.touches[0];

    if (!touchDragState.active) {
      const dy = Math.abs(touch.clientY - touchDragState.startY);
      const dx = Math.abs(touch.clientX - touchDragState.startX);
      if (dy < 10 && dx < 10) return;
      touchDragState.active = true;
      ensureManualSort();
      touchDragState.srcIndex = tasks.findIndex(t => t.id === touchDragState.srcId);
      touchDragState.currentTargetIndex = touchDragState.srcIndex;

      const li = touchDragState.srcLi;
      touchDragState.placeholder = document.createElement("li");
      touchDragState.placeholder.className = "drag-placeholder";
      li.parentNode.insertBefore(touchDragState.placeholder, li.nextSibling);

      touchDragState.clone = li.cloneNode(true);
      touchDragState.clone.style.cssText = `
        position: fixed;
        z-index: 1000;
        pointer-events: none;
        opacity: 0.92;
        transform: scale(1.03);
        box-shadow: 0 12px 28px rgba(27,31,35,0.18);
        width: ${li.offsetWidth}px;
        left: ${li.getBoundingClientRect().left}px;
        top: ${li.getBoundingClientRect().top}px;
        transition: none;
        background: var(--color-surface, #fff);
        border-radius: var(--radius-md, 12px);
        padding: 12px 16px;
      `;
      document.body.appendChild(touchDragState.clone);

      li.style.opacity = "0.25";
    }

    e.preventDefault();

    touchDragState.clone.style.left = (touch.clientX - 24) + "px";
    touchDragState.clone.style.top = (touch.clientY - 12) + "px";

    touchDragState.clone.style.display = "none";
    const elBelow = document.elementFromPoint(touch.clientX, touch.clientY);
    touchDragState.clone.style.display = "";

    const targetLi = elBelow ? elBelow.closest(".task-item") : null;
    if (!targetLi || targetLi.getAttribute("data-id") === touchDragState.srcId) {
      const srcLi = taskList.querySelector(`[data-id="${touchDragState.srcId}"]`);
      if (srcLi && touchDragState.placeholder.parentNode) {
        srcLi.parentNode.insertBefore(touchDragState.placeholder, srcLi.nextSibling);
      }
      touchDragState.currentTargetIndex = touchDragState.srcIndex;
      return;
    }

    const targetTask = tasks.find(t => t.id === targetLi.getAttribute("data-id"));
    if (!targetTask) return;
    const targetIndex = tasks.indexOf(targetTask);
    if (targetIndex === touchDragState.currentTargetIndex) return;

    touchDragState.currentTargetIndex = targetIndex;

    if (targetIndex > touchDragState.srcIndex) {
      targetLi.parentNode.insertBefore(touchDragState.placeholder, targetLi.nextSibling);
    } else {
      targetLi.parentNode.insertBefore(touchDragState.placeholder, targetLi);
    }
  }

  function handleTouchEnd(e) {
    document.removeEventListener("touchmove", handleTouchMove, { passive: false });
    document.removeEventListener("touchend", handleTouchEnd);
    document.removeEventListener("touchcancel", handleTouchEnd);

    if (!touchDragState.clone) return;

    if (touchDragState.active) {
      const placeholder = touchDragState.placeholder;
      const nextLi = placeholder.nextElementSibling;
      let insertBeforeTaskId = null;
      if (nextLi && nextLi.classList.contains("task-item")) {
        insertBeforeTaskId = nextLi.getAttribute("data-id");
      }

      if (placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
      if (touchDragState.clone.parentNode) touchDragState.clone.parentNode.removeChild(touchDragState.clone);
      const srcLi = taskList.querySelector(`[data-id="${touchDragState.srcId}"]`);
      if (srcLi) srcLi.style.opacity = "";

      if (insertBeforeTaskId) {
        const insertBeforeTask = tasks.find(t => t.id === insertBeforeTaskId);
        const insertBeforeIndex = tasks.indexOf(insertBeforeTask);
        const [moved] = tasks.splice(touchDragState.srcIndex, 1);
        let newIndex = insertBeforeIndex;
        if (newIndex > touchDragState.srcIndex) newIndex--;
        tasks.splice(newIndex, 0, moved);
        saveTasks(tasks);
      } else {
        const [moved] = tasks.splice(touchDragState.srcIndex, 1);
        tasks.push(moved);
        saveTasks(tasks);
      }
    } else {
      if (touchDragState.placeholder.parentNode) touchDragState.placeholder.parentNode.removeChild(touchDragState.placeholder);
      if (touchDragState.clone.parentNode) touchDragState.clone.parentNode.removeChild(touchDragState.clone);
      const srcLi = taskList.querySelector(`[data-id="${touchDragState.srcId}"]`);
      if (srcLi) srcLi.style.opacity = "";
    }

    touchDragState.clone = null;
    touchDragState.placeholder = null;
    touchDragState.active = false;
    touchDragState.srcLi = null;

    render();
  }

  // ─────────────────────────────────────
  // Keyboard reorder support
  // ─────────────────────────────────────
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const active = document.activeElement;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) return;
      const taskItem = active.closest(".task-item");
      if (!taskItem) return;

      e.preventDefault();
      const id = taskItem.getAttribute("data-id");
      const visible = getVisibleTasks();
      const currentVisibleIndex = visible.findIndex(t => t.id === id);
      if (currentVisibleIndex === -1) return;

      const currentTask = visible[currentVisibleIndex];
      const actualIndex = tasks.indexOf(currentTask);

      let targetTask = null;
      if (e.key === "ArrowUp") {
        for (let i = actualIndex - 1; i >= 0; i--) {
          if (!pendingRemovals.has(tasks[i].id)) {
            targetTask = tasks[i];
            break;
          }
        }
      } else {
        for (let i = actualIndex + 1; i < tasks.length; i++) {
          if (!pendingRemovals.has(tasks[i].id)) {
            targetTask = tasks[i];
            break;
          }
        }
      }

      if (!targetTask) return;

      ensureManualSort();

      const targetActualIndex = tasks.indexOf(targetTask);
      const [moved] = tasks.splice(actualIndex, 1);
      tasks.splice(targetActualIndex, 0, moved);
      saveTasks(tasks);
      render();

      setTimeout(() => {
        const newItem = taskList.querySelector(`[data-id="${id}"]`);
        if (newItem) newItem.focus();
      }, 0);
    }
  });

  // ─────────────────────────────────────
  // Calendar
  // ─────────────────────────────────────
  function renderCalendar() {
    const year = calendarState.viewDate.getFullYear();
    const month = calendarState.viewDate.getMonth();

    const monthLabel = document.getElementById("cal-month-label");
    monthLabel.textContent = calendarState.viewDate.toLocaleDateString(undefined, { month: "long", year: "numeric" });

    const grid = document.getElementById("calendar-grid");
    grid.innerHTML = "";

    const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
    weekdays.forEach(day => {
      const el = document.createElement("div");
      el.className = "cal-weekday";
      el.textContent = day;
      grid.appendChild(el);
    });

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const todayStr = new Date().toISOString().split("T")[0];
    const datesWithTasks = getDatesWithTasks();

    for (let i = 0; i < firstDay; i++) {
      const el = document.createElement("div");
      el.className = "cal-day cal-day-empty";
      grid.appendChild(el);
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const el = document.createElement("button");
      el.className = "cal-day";
      el.textContent = d;
      el.setAttribute("data-date", dateStr);

      if (dateStr === todayStr) el.classList.add("cal-today");
      if (dateStr === selectedDate) {
        el.classList.add("cal-selected");
        el.setAttribute("aria-selected", "true");
      } else {
        el.setAttribute("aria-selected", "false");
      }
      if (datesWithTasks.has(dateStr)) el.classList.add("cal-has-tasks");

      el.addEventListener("click", () => handleCalendarDateClick(dateStr));
      grid.appendChild(el);
    }
  }

  function handleCalendarDateClick(dateStr) {
    if (selectedDate === dateStr) {
      selectedDate = null;
    } else {
      selectedDate = dateStr;
    }
    renderCalendar();
    render();
  }

  function changeCalendarMonth(delta) {
    calendarState.viewDate.setMonth(calendarState.viewDate.getMonth() + delta);
    renderCalendar();
  }

  function getDatesWithTasks() {
    const dates = new Set();
    tasks.forEach(t => {
      if (t.due && !pendingRemovals.has(t.id)) {
        dates.add(t.due);
      }
    });
    return dates;
  }

  function clearDateFilter() {
    selectedDate = null;
    renderCalendar();
    render();
  }

  // ─────────────────────────────────────
  // Toast notifications
  // ─────────────────────────────────────
  let toastTimers = new Map();

  function showToast(message, actionLabel, actionCb) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.innerHTML = `
      <span>${escapeHtml(message)}</span>
      ${actionLabel ? `<button class="toast-action" type="button">${escapeHtml(actionLabel)}</button>` : ""}
    `;

    toastContainer.appendChild(toast);

    const actionBtn = toast.querySelector(".toast-action");
    if (actionBtn && actionCb) {
      actionBtn.addEventListener("click", () => {
        actionCb();
        removeToast(toast);
      });
    }

    const timer = setTimeout(() => removeToast(toast), 5000);
    toastTimers.set(toast, timer);
  }

  function removeToast(toast) {
    if (toastTimers.has(toast)) {
      clearTimeout(toastTimers.get(toast));
      toastTimers.delete(toast);
    }
    toast.classList.add("removing");
    toast.addEventListener("animationend", () => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    });
  }

  // ─────────────────────────────────────
  // Event wiring
  // ─────────────────────────────────────
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    const priority = prioritySelect.value;
    const due = dueInput.value;
    if (!due) {
      showToast("Date is missing");
      dueInput.focus();
      return;
    }
    addTask(title, priority, due);
    input.value = "";
    dueInput.value = "";
    input.focus();
  });

  taskList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const li = btn.closest(".task-item");
    if (!li) return;
    const id = li.getAttribute("data-id");
    const action = btn.getAttribute("data-action");

    if (action === "toggle") {
      toggleTask(id);
    } else if (action === "edit") {
      startEditing(li);
    } else if (action === "delete") {
      pendingRemovals.add(id);
      animateDelete(id);
    }
  });

  taskList.addEventListener("dblclick", (e) => {
    const titleEl = e.target.closest(".task-title");
    if (!titleEl) return;
    const li = titleEl.closest(".task-item");
    if (!li) return;
    startEditing(li);
  });

  taskList.addEventListener("dragstart", handleDragStart);
  taskList.addEventListener("dragover", handleDragOver);
  taskList.addEventListener("drop", handleDrop);
  taskList.addEventListener("dragend", handleDragEnd);

  sortSelect.value = sort;

  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      filterBtns.forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      const newFilter = btn.getAttribute("data-filter");

      if (newFilter === "calendar") {
        calendarMode = true;
        filter = "all";
      } else {
        calendarMode = false;
        selectedDate = null;
        filter = newFilter;
      }

      render();
      if (calendarMode) renderCalendar();
    });
  });

  sortSelect.addEventListener("change", () => {
    sort = sortSelect.value;
    localStorage.setItem(SORT_KEY, sort);
    render();
  });

  clearCompletedBtn.addEventListener("click", clearCompleted);

  document.getElementById("cal-prev").addEventListener("click", () => changeCalendarMonth(-1));
  document.getElementById("cal-next").addEventListener("click", () => changeCalendarMonth(1));
  document.getElementById("cal-clear").addEventListener("click", clearDateFilter);

  taskList.addEventListener("touchstart", (e) => {
    const handle = e.target.closest(".drag-handle");
    if (!handle) return;
    const li = handle.closest(".task-item");
    if (!li) return;
    initTouchDrag(li, e);
  }, { passive: false });

  // ─────────────────────────────────────
  // Init
  // ─────────────────────────────────────
  render();
  if (calendarMode) renderCalendar();
})();
