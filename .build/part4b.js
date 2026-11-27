      /* ---------- Subjects ---------- */
      $("addSubject").onclick = async () => {
        if (!sb || !currentUserId || subjectSaving) return;
        const s = $("newSubject").value.trim();
        if (!s) return;
        if (
          data.subjects.some((x) => x.toLowerCase() === s.toLowerCase())
        ) {
          toast("That subject already exists.");
          return;
        }
        const uid = currentUserId,
          epoch = accountEpoch,
          id = uuid(),
          now = new Date().toISOString(),
          color = COLORS[data.subjects.length % COLORS.length];
        subjectSaving = true;
        $("addSubject").disabled = true;
        beginWrite();
        try {
          const { error } = await sb.from("subjects").insert({
            id,
            user_id: uid,
            name: s,
            color,
            created_at: now,
          });
          endWrite(!error, epoch);
          if (epoch !== accountEpoch) return;
          if (error) {
            toast(`Couldn't add subject. ${friendlyError(error)}`);
            return;
          }
          data.subjects.push(s);
          subjectMeta.set(normalizeName(s), { id, name: s, color });
          subjectById.set(id, { id, name: s, color });
          $("newSubject").value = "";
          renderSubjects();
          render();
          toast("Subject added");
        } catch (err) {
          endWrite(false, epoch);
          if (epoch === accountEpoch)
            toast(`Couldn't add subject. ${friendlyError(err)}`);
          console.error(err);
        } finally {
          subjectSaving = false;
          $("addSubject").disabled = false;
        }
      };
      $("newSubject").addEventListener("keydown", (e) => {
        if (e.key === "Enter") $("addSubject").click();
      });

      $("subjectChips").onclick = async (e) => {
        const b = e.target.closest("[data-remove-subject]");
        if (!b || !sb || !currentUserId) return;
        const s = data.subjects[Number(b.dataset.removeSubject)];
        if (s === undefined) return;
        const meta = subjectMeta.get(normalizeName(s));
        if (!meta) {
          toast("That subject isn't synced yet. Refresh and try again.");
          return;
        }
        const n = data.tasks.filter((t) => t.subject === s).length;
        const ok = await confirmDialog({
          title: `Delete “${s}”?`,
          message: "This subject will be removed from your list.",
          warn: n
            ? `Warning: ${n} ${n === 1 ? "task is" : "tasks are"} added to this subject. They won’t be deleted, but they’ll move to “No subject”.`
            : "",
          okText: "Delete subject",
        });
        if (!ok) return;
        const uid = currentUserId,
          epoch = accountEpoch;
        beginWrite();
        try {
          const { error: unassignError } = await sb
            .from("tasks")
            .update({
              subject_id: null,
              updated_at: new Date().toISOString(),
            })
            .eq("subject_id", meta.id)
            .eq("user_id", uid);
          if (unassignError) {
            endWrite(false, epoch);
            if (epoch === accountEpoch)
              toast(
                `Couldn't remove subject. ${friendlyError(unassignError)}`,
              );
            return;
          }
          const { error } = await sb
            .from("subjects")
            .delete()
            .eq("id", meta.id)
            .eq("user_id", uid);
          endWrite(!error, epoch);
          if (epoch !== accountEpoch) return;
          if (error) {
            try {
              const cloud = await fetchCloud();
              if (epoch === accountEpoch) {
                applyCloud(cloud.subjects, cloud.tasks);
                renderSubjects();
                render();
              }
            } catch {
              /* keep the current view; the sync pill shows the failure */
            }
            toast(`Couldn't delete subject. ${friendlyError(error)}`);
            return;
          }
          data.subjects = data.subjects.filter((x) => x !== s);
          subjectMeta.delete(normalizeName(s));
          subjectById.delete(meta.id);
          data.tasks.forEach((t) => {
            if (
              t.subject === s ||
              t.subject_id === meta.id ||
              normalizeName(t.subject) === normalizeName(s)
            ) {
              t.subject = "";
              t.subject_id = null;
            }
          });
          renderSubjects();
          render();
          toast("Subject deleted");
        } catch (err) {
          endWrite(false, epoch);
          if (epoch === accountEpoch)
            toast(`Couldn't delete subject. ${friendlyError(err)}`);
          console.error(err);
        }
      };

      /* ---------- Backup export / import ---------- */
      $("exportBtn").onclick = () => {
        const plain = {
          tasks: data.tasks.map((t) => ({
            id: t.id,
            name: t.name,
            section: t.section,
            subject: t.subject,
            priority: t.priority,
            due: t.due,
            note: t.note,
            done: t.done,
          })),
          subjects: data.subjects.slice(),
        };
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(plain, null, 2)], {
            type: "application/json",
          }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = `study-desk-backup-${localDate(new Date())}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      $("importBtn").onclick = () => $("importFile").click();

      async function restoreSnapshot(snapshot, uid) {
        try {
          await sb.from("tasks").delete().eq("user_id", uid);
        } catch {
          /* best effort */
        }
        try {
          await sb.from("subjects").delete().eq("user_id", uid);
        } catch {
          /* best effort */
        }
        if (snapshot.subjects.length) {
          const { error } = await sb
            .from("subjects")
            .upsert(snapshot.subjects);
          if (error) throw error;
        }
        for (let i = 0; i < snapshot.tasks.length; i += 100) {
          const { error } = await sb
            .from("tasks")
            .upsert(snapshot.tasks.slice(i, i + 100));
          if (error) throw error;
        }
      }

      async function importBackup(d) {
        const uid = currentUserId;
        if (!uid) throw new Error("Not signed in.");
        const now = Date.now();

        const subjectNames = [],
          subjectSeen = new Set();
        const addSubject = (value) => {
          const name = String(value || "").trim();
          if (!name) return;
          const key = normalizeName(name);
          if (subjectSeen.has(key)) return;
          subjectSeen.add(key);
          subjectNames.push(name);
        };
        (d.subjects || []).forEach(addSubject);
        (d.tasks || []).forEach((t) => addSubject(t && t.subject));

        const subjectRows = subjectNames.map((name, i) => ({
          id: uuid(),
          user_id: uid,
          name,
          color: COLORS[i % COLORS.length],
          created_at: new Date(now + i).toISOString(),
        }));
        const subjectIdByName = new Map(
          subjectRows.map((row) => [normalizeName(row.name), row.id]),
        );

        const taskRows = [];
        (d.tasks || []).forEach((t, i) => {
          if (!t) return;
          const name = String(t.name || "").trim();
          if (!name) return;
          const subject = String(t.subject || "").trim();
          const section = SECTIONS.has(t.section) ? t.section : "Daily";
          const priority = PRIORITIES.has(t.priority)
            ? t.priority
            : "Medium";
          const created = legacyCreatedAt(t.id, i);
          taskRows.push({
            id: uuid(),
            user_id: uid,
            name,
            section,
            subject_id: subject
              ? subjectIdByName.get(normalizeName(subject)) || null
              : null,
            priority,
            due_date: validDate(t.due),
            note: String(t.note || ""),
            done: !!t.done,
            created_at: created,
            updated_at: created,
          });
        });

        const snapshot = await fetchCloud();
        try {
          localStorage.setItem(
            RECOVERY_KEY,
            JSON.stringify({
              at: new Date().toISOString(),
              subjects: snapshot.subjects,
              tasks: snapshot.tasks,
            }),
          );
        } catch {
          /* the safety copy is best effort */
        }

        let started = false;
        try {
          const { error: taskDeleteError } = await sb
            .from("tasks")
            .delete()
            .eq("user_id", uid);
          if (taskDeleteError) throw taskDeleteError;
          started = true;
          const { error: subjectDeleteError } = await sb
            .from("subjects")
            .delete()
            .eq("user_id", uid);
          if (subjectDeleteError) throw subjectDeleteError;
          for (let i = 0; i < subjectRows.length; i += 100) {
            const { error } = await sb
              .from("subjects")
              .insert(subjectRows.slice(i, i + 100));
            if (error) throw error;
          }
          for (let i = 0; i < taskRows.length; i += 100) {
            const { error } = await sb
              .from("tasks")
              .insert(taskRows.slice(i, i + 100));
            if (error) throw error;
          }
          localStorage.removeItem(RECOVERY_KEY);
          return { subjects: subjectRows.length, tasks: taskRows.length };
        } catch (err) {
          if (started) {
            try {
              await restoreSnapshot(snapshot, uid);
              err.rolledBack = true;
              localStorage.removeItem(RECOVERY_KEY);
            } catch (rollbackError) {
              err.rolledBack = false;
              err.rollbackError = rollbackError;
              console.error("Import rollback failed", rollbackError);
            }
          } else {
            err.rolledBack = true;
            localStorage.removeItem(RECOVERY_KEY);
          }
          throw err;
        }
      }

      $("importFile").onchange = async (e) => {
        const f = e.target.files[0];
        e.target.value = "";
        if (!f || !sb || !currentUserId || importing) return;
        let d;
        try {
          d = JSON.parse(await f.text());
          if (!Array.isArray(d.tasks) || !Array.isArray(d.subjects))
            throw new Error("Not a Study Desk backup.");
        } catch {
          toast("That file isn’t a Study Desk backup.");
          return;
        }
        if (
          !confirm(
            `Replace your cloud tasks and subjects with the ${d.tasks.length} tasks in this backup? Your current cloud data will be replaced.`,
          )
        )
          return;
        const epoch = accountEpoch;
        importing = true;
        $("importBtn").disabled = true;
        beginWrite();
        setSync("saving", "Importing…");
        try {
          const counts = await importBackup(d);
          if (epoch !== accountEpoch) return;
          const cloud = await fetchCloud();
          if (epoch !== accountEpoch) return;
          applyCloud(cloud.subjects, cloud.tasks);
          if (editingId && !data.tasks.some((t) => t.id === editingId))
            resetForm();
          renderSubjects();
          render();
          endWrite(true, epoch);
          toast(
            `Backup restored: ${counts.tasks} ${counts.tasks === 1 ? "task" : "tasks"}, ${counts.subjects} ${counts.subjects === 1 ? "subject" : "subjects"}.`,
          );
        } catch (err) {
          endWrite(false, epoch);
          console.error("Import failed", err);
          if (epoch === accountEpoch) {
            if (err.rolledBack)
              toast(
                `Import failed. Your previous data was restored. ${friendlyError(err)}`,
              );
            else {
              const kept = !!localStorage.getItem(RECOVERY_KEY);
              toast(
                `Import failed and automatic recovery failed. ${kept ? "A recovery copy is kept in this browser." : "Please refresh and check your data."} ${friendlyError(err)}`,
              );
            }
            try {
              const cloud = await fetchCloud();
              if (epoch === accountEpoch) {
                applyCloud(cloud.subjects, cloud.tasks);
                renderSubjects();
                render();
              }
            } catch {
              /* the sync pill reports the remaining failure */
            }
          }
        } finally {
          importing = false;
          $("importBtn").disabled = false;
        }
      };
