      /* ---------- Task actions ---------- */
      $("taskForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!sb || !currentUserId || formSaving) return;
        const name = $("taskName").value.trim();
        if (!name) return;
        const wasEditing = !!editingId;
        const old = wasEditing
          ? data.tasks.find((t) => t.id === editingId)
          : null;
        if (wasEditing && !old) {
          resetForm();
          return;
        }
        const task = {
          name,
          section: $("section").value,
          subject: $("subject").value,
          priority: $("priority").value,
          due: $("due").value,
          note: $("note").value.trim(),
          done: wasEditing ? !!old.done : false,
        };
        const uid = currentUserId,
          epoch = accountEpoch;
        const meta = task.subject
          ? subjectMeta.get(normalizeName(task.subject))
          : null;
        const subjectId = meta ? meta.id : null;
        formSaving = true;
        $("saveBtn").disabled = true;
        beginWrite();
        try {
          let error;
          if (wasEditing) {
            const res = await sb
              .from("tasks")
              .update({
                name: task.name,
                section: task.section,
                subject_id: subjectId,
                priority: task.priority,
                due_date: task.due || null,
                note: task.note,
                done: task.done,
                updated_at: new Date().toISOString(),
              })
              .eq("id", old.id)
              .eq("user_id", uid);
            error = res.error;
            if (!error) {
              data.tasks = data.tasks.map((t) =>
                t.id === old.id
                  ? {
                      ...t,
                      ...task,
                      subject_id: subjectId,
                      due: task.due || "",
                    }
                  : t,
              );
            }
          } else {
            const id = uuid(),
              now = new Date().toISOString();
            const res = await sb.from("tasks").insert({
              id,
              user_id: uid,
              name: task.name,
              section: task.section,
              subject_id: subjectId,
              priority: task.priority,
              due_date: task.due || null,
              note: task.note,
              done: false,
              created_at: now,
              updated_at: now,
            });
            error = res.error;
            if (!error) {
              data.tasks.push({
                ...task,
                id,
                subject_id: subjectId,
                done: false,
                created_at: now,
              });
            }
          }
          endWrite(!error, epoch);
          if (epoch !== accountEpoch) return;
          if (error) {
            toast(
              `Couldn't ${wasEditing ? "save changes" : "add task"}. ${friendlyError(error)}`,
            );
            return;
          }
          if (currentView !== "All" && task.section !== currentView)
            currentView = task.section;
          render();
          resetForm();
          toast(wasEditing ? "Changes saved" : "Task added");
        } catch (err) {
          endWrite(false, epoch);
          if (epoch === accountEpoch)
            toast(
              `Couldn't ${wasEditing ? "save changes" : "add task"}. ${friendlyError(err)}`,
            );
          console.error(err);
        } finally {
          formSaving = false;
          $("saveBtn").disabled = false;
        }
      });
      $("cancelEdit").onclick = resetForm;
      $("tabs").onclick = (e) => {
        const b = e.target.closest("[data-view]");
        if (!b) return;
        currentView = b.dataset.view;
        resetForm();
        render();
      };
      $("search").oninput = render;
      $("filter").onchange = render;
      $("prioFilter").onchange = render;
      $("sortBy").onchange = render;

      $("taskList").onclick = async (e) => {
        const nt = e.target.closest("[data-note]");
        if (nt) {
          const id = nt.dataset.note;
          openNote = openNote === id ? null : id;
          render();
          const b = document.querySelector(
            `[data-note="${CSS.escape(id)}"]`,
          );
          if (b) b.focus({ preventScroll: true });
          return;
        }
        const tg = e.target.closest("[data-toggle-group]");
        if (tg) {
          const k = tg.dataset.toggleGroup;
          collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k);
          saveCollapsed();
          render();
          return;
        }
        const dn = e.target.closest("[data-done]");
        if (dn) {
          if (!sb || !currentUserId) return;
          const t = data.tasks.find((t) => t.id === dn.dataset.done);
          if (!t) return;
          const next = dn.checked,
            prev = t.done;
          if (next === prev) return;
          const seq = (t._seq || 0) + 1;
          t._seq = seq;
          t.done = next;
          render();
          const uid = currentUserId,
            epoch = accountEpoch;
          beginWrite();
          try {
            const { error } = await sb
              .from("tasks")
              .update({
                done: next,
                updated_at: new Date().toISOString(),
              })
              .eq("id", t.id)
              .eq("user_id", uid);
            endWrite(!error, epoch);
            if (epoch !== accountEpoch) return;
            if (error && t._seq === seq) {
              t.done = prev;
              render();
              toast(`Couldn't update task. ${friendlyError(error)}`);
            }
          } catch (err) {
            endWrite(false, epoch);
            if (epoch !== accountEpoch) return;
            if (t._seq === seq) {
              t.done = prev;
              render();
            }
            toast(`Couldn't update task. ${friendlyError(err)}`);
            console.error(err);
          }
          return;
        }
        const del = e.target.closest("[data-delete]");
        if (del) {
          if (!sb || !currentUserId) return;
          const id = del.dataset.delete,
            idx = data.tasks.findIndex((t) => t.id === id);
          if (idx < 0) return;
          const task = data.tasks[idx];
          const ok = await confirmDialog({
            title: "Delete this task?",
            message: `“${task.name}” will be permanently deleted.`,
            okText: "Delete task",
          });
          if (!ok) return;
          const uid = currentUserId,
            epoch = accountEpoch;
          const removed = data.tasks[idx];
          undoTask = { t: { ...removed }, i: idx };
          data.tasks.splice(idx, 1);
          if (editingId === id) resetForm();
          render();
          beginWrite();
          try {
            const { error } = await sb
              .from("tasks")
              .delete()
              .eq("id", id)
              .eq("user_id", uid);
            endWrite(!error, epoch);
            if (epoch !== accountEpoch) return;
            if (error) {
              undoTask = null;
              data.tasks.splice(Math.min(idx, data.tasks.length), 0, removed);
              render();
              toast(`Couldn't delete task. ${friendlyError(error)}`);
              return;
            }
            toast("Task deleted", true);
          } catch (err) {
            endWrite(false, epoch);
            if (epoch !== accountEpoch) return;
            undoTask = null;
            data.tasks.splice(Math.min(idx, data.tasks.length), 0, removed);
            render();
            toast(`Couldn't delete task. ${friendlyError(err)}`);
            console.error(err);
          }
          return;
        }
        const ed = e.target.closest("[data-edit]");
        if (ed) {
          const t = data.tasks.find((t) => t.id === ed.dataset.edit);
          if (!t) return;
          editingId = t.id;
          $("taskName").value = t.name;
          $("section").value = t.section;
          $("subject").value = t.subject || "";
          $("priority").value = t.priority;
          $("due").value = t.due || "";
          $("note").value = t.note || "";
          $("formTitle").textContent = "Edit task";
          $("saveBtn").textContent = "Save changes";
          $("cancelEdit").hidden = false;
          $("formPanel").scrollIntoView({ block: "nearest" });
          $("taskName").focus();
        }
      };

      $("toastUndo").onclick = async () => {
        if (!undoTask || !sb || !currentUserId) return;
        const { t, i } = undoTask;
        undoTask = null;
        const uid = currentUserId,
          epoch = accountEpoch;
        beginWrite();
        try {
          const { error } = await sb
            .from("tasks")
            .insert(taskToRow(t, uid));
          endWrite(!error, epoch);
          if (epoch !== accountEpoch) return;
          if (error) {
            if (/duplicate key|23505/i.test(String(error.message))) {
              await refreshFromCloud(true);
              toast("That task already exists.");
            } else {
              toast(`Couldn't restore task. ${friendlyError(error)}`);
            }
            return;
          }
          if (!data.tasks.some((x) => x.id === t.id))
            data.tasks.splice(Math.min(i, data.tasks.length), 0, t);
          render();
          toast("Task restored");
        } catch (err) {
          endWrite(false, epoch);
          if (epoch !== accountEpoch) return;
          toast(`Couldn't restore task. ${friendlyError(err)}`);
          console.error(err);
        }
      };
