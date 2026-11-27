      /* ---------- Rendering (kept from the original app) ---------- */
      function dueLabel(due, now) {
        const d = Math.round(
          (new Date(due + "T00:00:00") - new Date(now + "T00:00:00")) / 864e5,
        );
        if (d === 0) return ["Today", "soon"];
        if (d === 1) return ["Tomorrow", "soon"];
        if (d === -1) return ["Overdue by 1 day", "late"];
        if (d < 0) return [`Overdue by ${-d} days`, "late"];
        return [
          new Date(due + "T00:00:00").toLocaleDateString(undefined, {
            day: "numeric",
            month: "short",
          }),
          "",
        ];
      }
      function renderSubjects() {
        const selected = $("subject").value;
        $("subject").innerHTML =
          '<option value="">No subject</option>' +
          data.subjects
            .map((s) => `<option value="${esc(s)}">${esc(s)}</option>`)
            .join("");
        if (selected && data.subjects.includes(selected))
          $("subject").value = selected;
        $("subjectChips").innerHTML =
          data.subjects
            .map(
              (s, i) =>
                `<span class="chip"><span class="dot" style="background:${colorFor(s)}"></span>${esc(s)}<button title="Remove ${esc(s)}" aria-label="Remove ${esc(s)}" data-remove-subject="${i}">×</button></span>`,
            )
            .join("") ||
          '<span class="count">No subjects yet. Add one above to group your tasks.</span>';
      }
      function noteMarkup(t) {
        const lines = String(t.note || "")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (!lines.length) return "";
        const ico =
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
          arr =
            '<svg class="arr" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
          id = esc(t.id);
        if (openNote !== t.id)
          return `<div class="note"><button type="button" class="note-toggle" data-note="${id}" aria-expanded="false">${ico}<span class="txt"><b>Note:</b> ${esc(lines[0].replace(/^[-*•]\s+/, ""))}</span>${arr}</button></div>`;
        let html = "",
          list = false;
        for (const l of lines) {
          const m = l.match(/^[-*•]\s+(.*)/);
          if (m) {
            if (!list) {
              html += "<ul>";
              list = true;
            }
            html += `<li>${esc(m[1])}</li>`;
          } else {
            if (list) {
              html += "</ul>";
              list = false;
            }
            html += `<p>${esc(l)}</p>`;
          }
        }
        if (list) html += "</ul>";
        return `<div class="note"><div class="note-panel"><button type="button" class="note-toggle" data-note="${id}" aria-expanded="true">${ico}<span class="txt">Note</span>${arr}</button><div class="note-body">${html}</div></div></div>`;
      }
      function taskMarkup(t, now) {
        const late = !t.done && t.due && t.due < now,
          dl = t.due ? dueLabel(t.due, now) : null;
        return `<article class="task ${t.done ? "done" : ""}">
  <input class="check" type="checkbox" data-done="${esc(t.id)}" ${t.done ? "checked" : ""} aria-label="Mark “${esc(t.name)}” complete">
  <div class="task-body"><div class="task-title">${esc(t.name)}</div>
   <div class="meta"><span class="prio ${esc(t.priority)}">${esc(t.priority)}</span>${currentView === "All" || !t.subject ? `<span class="sec">${esc(t.section === "Boredom" ? "When bored" : t.section)}</span>` : ""}${dl ? `<span class="due ${t.done ? "" : dl[1]}">${dl[0]}</span>` : ""}</div>
  </div>
  <div class="actions">
   <button class="icon-btn" data-edit="${esc(t.id)}" title="Edit" aria-label="Edit task"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4.2-.9L19 8.3 15.7 5 4.9 15.8 4 20z"/><path d="M14.8 5.9l3.3 3.3"/></svg></button>
   <button class="icon-btn" data-delete="${esc(t.id)}" title="Delete" aria-label="Delete task">×</button>
  </div>
  ${noteMarkup(t)}
 </article>`;
      }
      function render() {
        const q = $("search").value.toLowerCase(),
          status = $("filter").value,
          now = localDate(new Date()),
          all = data.tasks,
          pr = $("prioFilter").value;
        const open = all.filter((t) => !t.done),
          late = open.filter((t) => t.due && t.due < now).length,
          dueToday = open.filter((t) => t.due === now).length;
        $("openCount").textContent = open.length;
        $("doneCount").textContent = all.length - open.length;
        $("todayCount").textContent = dueToday;
        $("overdueCount").textContent = late;
        $("overdueBox").classList.toggle("warn", late > 0);
        $("headline").textContent = late
          ? `${late} overdue ${late === 1 ? "task needs" : "tasks need"} you.`
          : dueToday
            ? `${dueToday} due today.`
            : open.length
              ? `${open.length} open ${open.length === 1 ? "task" : "tasks"}.`
              : all.length
                ? "All clear."
                : "Make today count.";
        document.querySelectorAll(".tab").forEach((b) => {
          const v = b.dataset.view;
          b.classList.toggle("active", v === currentView);
          b.querySelector("i").textContent =
            open.filter((t) => v === "All" || t.section === v).length || "";
        });
        let items = all.filter(
          (t) =>
            (currentView === "All" || t.section === currentView) &&
            (status === "all" || (status === "done" ? t.done : !t.done)) &&
            `${t.name} ${t.subject || ""} ${t.section}`
              .toLowerCase()
              .includes(q) &&
            (pr === "all" || t.priority === pr),
        );
        const rank = { High: 0, Medium: 1, Low: 2 };
        const dir = $("sortBy").value === "low" ? -1 : 1;
        items.sort(
          (a, b) =>
            a.done - b.done ||
            dir * ((rank[a.priority] ?? 1) - (rank[b.priority] ?? 1)) ||
            (a.due || "9999").localeCompare(b.due || "9999"),
        );
        $("listTitle").textContent =
          {
            All: "All tasks",
            Boredom: "When bored",
            Hobbies: "Hobbies",
            Prior: "Prior tasks",
          }[currentView] || currentView + " tasks";
        $("prioText").textContent =
          pr === "all" ? "Priority" : "Priority: " + pr;
        $("prioPill").classList.toggle("active", pr !== "all");
        const lowFirst = $("sortBy").value === "low";
        $("sortText").textContent = lowFirst ? "Sort: Low → High" : "Sort";
        $("sortPill").classList.toggle("active", lowFirst);
        $("listSub").textContent = `${items.length} ${items.length === 1 ? "task" : "tasks"} ${currentView === "All" ? "across your subjects" : "in " + (currentView === "Boredom" ? "When bored" : currentView)}`;
        if (!items.length) {
          $("taskList").innerHTML = `<div class="empty"><b>${q || status !== "all" || pr !== "all" ? "No tasks match." : "Nothing here yet."}</b>${q || status !== "all" || pr !== "all" ? "Clear the search or filters to see more." : "Add a task with the form, or enjoy the breathing room."}</div>`;
          return;
        }
        const groups = new Map();
        items.forEach((t) => {
          const k = t.subject && t.subject.trim() ? t.subject : "__none__";
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(t);
        });
        const idx = (s) =>
          data.subjects.findIndex(
            (x) => x.toLowerCase() === s.toLowerCase(),
          );
        const ordered = [...groups].sort((a, b) =>
          a[0] === "__none__"
            ? 1
            : b[0] === "__none__"
              ? -1
              : (idx(a[0]) < 0) - (idx(b[0]) < 0) ||
                idx(a[0]) - idx(b[0]) ||
                a[0].localeCompare(b[0]),
        );
        $("taskList").innerHTML = ordered
          .map(([s, ts]) => {
            const title = s === "__none__" ? "No subject" : s,
              isC = collapsed.has(title),
              done = ts.filter((t) => t.done).length;
            return `<section class="group ${isC ? "collapsed" : ""}" style="--c:${colorFor(s)}">
   <button class="group-head" type="button" data-toggle-group="${esc(title)}" aria-expanded="${!isC}">
    <span class="dot"></span><span class="group-name">${esc(title)}</span>
    <span class="group-stat"><span class="bar"><i style="width:${Math.round((done / ts.length) * 100)}%"></i></span>${done}/${ts.length}</span>
    <span class="chev" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>
   </button>
   <div class="group-tasks">${ts.map((t) => taskMarkup(t, now)).join("")}</div>
  </section>`;
          })
          .join("");
      }
      function resetViewState() {
        currentView = "Daily";
        $("search").value = "";
        $("filter").value = "all";
        $("prioFilter").value = "all";
        $("sortBy").value = "high";
        $("newSubject").value = "";
        openNote = null;
      }
      function resetForm() {
        editingId = null;
        $("taskForm").reset();
        $("section").value = currentView === "All" ? "Daily" : currentView;
        $("priority").value = "Medium";
        $("formTitle").textContent = "Add a task";
        $("saveBtn").textContent = "Add task";
        $("cancelEdit").hidden = true;
      }
