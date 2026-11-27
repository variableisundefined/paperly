      /* ---------- Cloud data ---------- */
      function applyCloud(subjectRows, taskRows) {
        subjectMeta.clear();
        subjectById.clear();
        const names = [],
          seen = new Set();
        (subjectRows || []).forEach((row) => {
          const name = String(row.name || "").trim();
          if (!name) return;
          const meta = {
            id: row.id,
            name,
            color: row.color || "",
          };
          subjectById.set(row.id, meta);
          const key = normalizeName(name);
          if (!subjectMeta.has(key)) subjectMeta.set(key, meta);
          if (!seen.has(key)) {
            seen.add(key);
            names.push(name);
          }
        });
        data.subjects = names;
        data.tasks = (taskRows || []).map((row) => {
          const subj = row.subject_id
            ? subjectById.get(row.subject_id)
            : null;
          return {
            id: row.id,
            name: row.name || "",
            section: SECTIONS.has(row.section) ? row.section : "Daily",
            subject: subj ? subj.name : "",
            subject_id: row.subject_id || null,
            priority: PRIORITIES.has(row.priority) ? row.priority : "Medium",
            due: row.due_date || "",
            note: row.note || "",
            done: !!row.done,
            created_at: row.created_at || "",
          };
        });
        data.tasks.sort((a, b) =>
          String(a.created_at).localeCompare(String(b.created_at)),
        );
      }

      async function fetchCloud() {
        if (!sb || !currentUserId)
          throw new Error("Not signed in.");
        const uid = currentUserId;
        const [subjects, tasks] = await Promise.all([
          sb
            .from("subjects")
            .select("*")
            .eq("user_id", uid)
            .order("created_at", { ascending: true }),
          sb
            .from("tasks")
            .select("*")
            .eq("user_id", uid)
            .order("created_at", { ascending: true }),
        ]);
        if (subjects.error) throw subjects.error;
        if (tasks.error) throw tasks.error;
        return {
          subjects: subjects.data || [],
          tasks: tasks.data || [],
        };
      }

      function collapsedKey() {
        return currentUserId ? `${CKEY}:${currentUserId}` : CKEY;
      }
      function loadCollapsed() {
        try {
          const scoped = localStorage.getItem(collapsedKey());
          const raw = scoped !== null ? scoped : localStorage.getItem(CKEY);
          collapsed = new Set(JSON.parse(raw || "[]"));
        } catch {
          collapsed = new Set();
        }
      }
      function saveCollapsed() {
        try {
          localStorage.setItem(collapsedKey(), JSON.stringify([...collapsed]));
        } catch {
          /* UI-only state; ignore storage failures */
        }
      }

      async function seedDefaultSubjects(user) {
        const now = Date.now();
        const rows = defaults.subjects.map((name, i) => ({
          id: uuid(),
          user_id: user.id,
          name,
          color: COLORS[i % COLORS.length],
          created_at: new Date(now + i).toISOString(),
        }));
        const { error } = await sb.from("subjects").insert(rows);
        if (error) throw error;
      }

      async function migrateLegacy(user, legacy, cloud) {
        const existing = new Map();
        (cloud.subjects || []).forEach((row) => {
          existing.set(normalizeName(row.name), row);
        });

        const wanted = [],
          wantedSeen = new Set();
        const addSubject = (value) => {
          const name = String(value || "").trim();
          if (!name) return;
          const key = normalizeName(name);
          if (existing.has(key) || wantedSeen.has(key)) return;
          wantedSeen.add(key);
          wanted.push({
            id: uuid(),
            user_id: user.id,
            name,
            color: COLORS[(existing.size + wanted.length) % COLORS.length],
            created_at: new Date(Date.now() + wanted.length).toISOString(),
          });
        };
        (legacy.subjects || []).forEach(addSubject);
        (legacy.tasks || []).forEach((t) => addSubject(t && t.subject));

        for (let i = 0; i < wanted.length; i += 100) {
          const { error } = await sb
            .from("subjects")
            .insert(wanted.slice(i, i + 100));
          if (error) throw error;
        }

        const subjectIdByName = new Map();
        (cloud.subjects || []).forEach((row) => {
          subjectIdByName.set(normalizeName(row.name), row.id);
        });
        wanted.forEach((row) => {
          subjectIdByName.set(normalizeName(row.name), row.id);
        });

        const cloudSubjectName = new Map();
        (cloud.subjects || []).forEach((row) => {
          cloudSubjectName.set(row.id, row.name);
        });
        const existingTasks = new Set();
        (cloud.tasks || []).forEach((row) => {
          existingTasks.add(
            taskKey({
              name: row.name,
              section: row.section,
              subject: cloudSubjectName.get(row.subject_id) || "",
              due: row.due_date || "",
            }),
          );
        });

        const rows = [],
          localSeen = new Set();
        (legacy.tasks || []).forEach((t, i) => {
          if (!t) return;
          const name = String(t.name || "").trim();
          if (!name) return;
          const section = SECTIONS.has(t.section) ? t.section : "Daily";
          const subject = String(t.subject || "").trim();
          const priority = PRIORITIES.has(t.priority)
            ? t.priority
            : "Medium";
          const due = validDate(t.due);
          const key = taskKey({ name, section, subject, due: due || "" });
          if (existingTasks.has(key) || localSeen.has(key)) return;
          localSeen.add(key);
          const created = legacyCreatedAt(t.id, i);
          rows.push({
            id: uuid(),
            user_id: user.id,
            name,
            section,
            subject_id: subject
              ? subjectIdByName.get(normalizeName(subject)) || null
              : null,
            priority,
            due_date: due,
            note: String(t.note || ""),
            done: !!t.done,
            created_at: created,
            updated_at: created,
          });
        });

        for (let i = 0; i < rows.length; i += 100) {
          const { error } = await sb
            .from("tasks")
            .insert(rows.slice(i, i + 100));
          if (error) throw error;
        }
        return wanted.length > 0 || rows.length > 0;
      }

      async function maybeMigrate(user, cloud) {
        const markerKey = MIGRATED_PREFIX + user.id;
        if (localStorage.getItem(markerKey)) return false;

        const owner = localStorage.getItem(LEGACY_OWNER_KEY);
        if (owner && owner !== user.id) {
          localStorage.setItem(markerKey, new Date().toISOString());
          return false;
        }

        let legacy = null;
        try {
          const raw = localStorage.getItem(KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (
              parsed &&
              Array.isArray(parsed.tasks) &&
              Array.isArray(parsed.subjects)
            )
              legacy = parsed;
          }
        } catch (err) {
          console.warn("Could not read legacy Study Desk data.", err);
        }

        const hasLegacy =
          !!legacy &&
          (legacy.tasks.length > 0 || legacy.subjects.length > 0);
        const cloudEmpty =
          (cloud.subjects || []).length === 0 &&
          (cloud.tasks || []).length === 0;

        if (!hasLegacy) {
          let seeded = false;
          if (cloudEmpty && localStorage.getItem(KEY) === null) {
            await seedDefaultSubjects(user);
            seeded = true;
          }
          localStorage.setItem(markerKey, new Date().toISOString());
          return seeded;
        }

        localStorage.setItem(LEGACY_OWNER_KEY, user.id);
        await migrateLegacy(user, legacy, cloud);
        localStorage.setItem(markerKey, new Date().toISOString());
        return true;
      }

      async function loadAccount(user) {
        if (!sb || !user) return;
        if (loadingUserId === user.id) return;
        if (currentUserId === user.id && !$("appRoot").hidden) {
          currentUser = user;
          return;
        }
        const epoch = ++accountEpoch;
        currentUser = user;
        currentUserId = user.id;
        loadingUserId = user.id;
        pendingWrites = 0;
        syncFailed = false;
        setSync("saving", "Loading…");
        showAuthLoading("Loading your desk…");
        try {
          let cloud = await fetchCloud();
          if (epoch !== accountEpoch) return;
          let migrated = false,
            migrationError = null;
          try {
            migrated = await maybeMigrate(user, cloud);
          } catch (err) {
            migrationError = err;
            migrated = true;
            console.error("Legacy migration failed", err);
          }
          if (epoch !== accountEpoch) return;
          if (migrated) {
            cloud = await fetchCloud();
            if (epoch !== accountEpoch) return;
          }
          applyCloud(cloud.subjects, cloud.tasks);
          loadCollapsed();
          resetViewState();
          resetForm();
          renderSubjects();
          render();
          showApp();
          if (migrationError) {
            syncFailed = true;
            setSync("error", "Import failed");
            toast(
              `Couldn't import saved browser data. ${friendlyError(migrationError)}`,
            );
          } else {
            setSync("synced", "Synced");
            if (migrated) toast("Your saved browser data was imported.");
          }
        } catch (err) {
          if (epoch !== accountEpoch) return;
          console.error("Could not load account", err);
          if (isAuthError(err)) {
            try {
              await sb.auth.signOut();
            } catch {
              /* ignore */
            }
            handleSignedOut("Your session expired. Please sign in again.");
            return;
          }
          setSync("error", "Load failed");
          showLoadError(friendlyError(err));
        } finally {
          if (loadingUserId === user.id) loadingUserId = null;
        }
      }

      async function refreshFromCloud(quiet = false) {
        if (!currentUser || !currentUserId) return;
        if (pendingWrites > 0) {
          if (!quiet) toast("Wait for your changes to finish saving.");
          return;
        }
        const epoch = accountEpoch;
        setSync("saving", "Refreshing…");
        try {
          let cloud = await fetchCloud();
          if (epoch !== accountEpoch) return;
          let migrated = false;
          if (currentUser) {
            migrated = await maybeMigrate(currentUser, cloud);
            if (epoch !== accountEpoch) return;
            if (migrated) {
              cloud = await fetchCloud();
              if (epoch !== accountEpoch) return;
            }
          }
          applyCloud(cloud.subjects, cloud.tasks);
          if (editingId && !data.tasks.some((t) => t.id === editingId))
            resetForm();
          renderSubjects();
          render();
          showApp();
          syncFailed = false;
          setSync("synced", "Synced");
          if (!quiet)
            toast(
              migrated
                ? "Saved browser data imported and synced"
                : "Synced with the cloud",
            );
        } catch (err) {
          if (epoch !== accountEpoch) return;
          console.error("Refresh failed", err);
          if (isAuthError(err)) {
            try {
              await sb.auth.signOut();
            } catch {
              /* ignore */
            }
            handleSignedOut("Your session expired. Please sign in again.");
            return;
          }
          setSync("error", "Sync error");
          if (!quiet) toast(`Couldn't refresh. ${friendlyError(err)}`);
        }
      }
