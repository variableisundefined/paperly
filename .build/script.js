      /* ============================================================
         Study Desk — Supabase-backed version
         ============================================================ */
      const SUPABASE_URL = "https://dgewkwcrimocburfofqy.supabase.co";
      const SUPABASE_PUBLISHABLE_KEY =
        "sb_publishable_suoJvIlvq8YsDRXfuNjq5Q_-kcxNFw3";

      const sb = window.supabase
        ? window.supabase.createClient(
            SUPABASE_URL,
            SUPABASE_PUBLISHABLE_KEY,
            {
              auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true,
              },
            },
          )
        : null;

      const KEY = "study-desk-v1";
      const CKEY = "study-desk-collapsed";
      const MIGRATED_PREFIX = "study-desk-cloud-migrated:";
      const LEGACY_OWNER_KEY = "study-desk-legacy-owner";
      const RECOVERY_KEY = "study-desk-import-recovery";
      const defaults = {
        tasks: [],
        subjects: [
          "Physics",
          "Calculus",
          "Discrete Mathematics",
          "Japanese",
          "ICPDS",
          "BWE",
        ],
      };
      const SECTIONS = new Set([
        "Daily",
        "Completions",
        "Backlog",
        "Chores",
        "Boredom",
        "Hobbies",
        "Prior",
      ]);
      const PRIORITIES = new Set(["High", "Medium", "Low"]);
      const COLORS = [
        "#ff6b76",
        "#4aa3ff",
        "#3ccf8e",
        "#b479ff",
        "#ffb23e",
        "#ef82bb",
        "#26c6da",
        "#8d83ff",
      ];

      let data = { tasks: [], subjects: [] };
      let collapsed = new Set();
      let editingId = null,
        currentView = "Daily",
        undoTimer,
        undoTask;
      let openNote = null;
      let currentUser = null,
        currentUserId = null,
        loadingUserId = null,
        accountEpoch = 0;
      let pendingWrites = 0,
        syncFailed = false;
      let authMode = "login",
        authBusy = false,
        formSaving = false,
        subjectSaving = false,
        importing = false,
        signingOut = false;
      let subjectMeta = new Map(),
        subjectById = new Map();

      const $ = (id) => document.getElementById(id);
      const localDate = (d) => {
        const x = new Date(d);
        return new Date(x.getTime() - x.getTimezoneOffset() * 6e4)
          .toISOString()
          .slice(0, 10);
      };
      const esc = (s) =>
        String(s).replace(
          /[&<>"']/g,
          (c) =>
            ({
              "&": "&amp;",
              "<": "&lt;",
              ">": "&gt;",
              '"': "&quot;",
              "'": "&#39;",
            })[c],
        );
      const uuid = () =>
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
              /[xy]/g,
              (c) => {
                const r = (Math.random() * 16) | 0;
                return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
              },
            );
      const normalizeName = (s) => String(s || "").trim().toLowerCase();
      const validDate = (v) => {
        const s = String(v || "");
        return /^\d{4}-\d{2}-\d{2}$/.test(s) &&
          !Number.isNaN(new Date(s + "T00:00:00").getTime())
          ? s
          : null;
      };
      const taskKey = (t) =>
        [t.name, t.section, t.subject, t.due]
          .map((v) => String(v || "").trim().toLowerCase())
          .join("|");
      const legacyCreatedAt = (id, i) => {
        const n = Number(id);
        if (Number.isFinite(n) && n > 946684800000 && n < Date.now() + 864e5)
          return new Date(n).toISOString();
        return new Date(Date.now() + i).toISOString();
      };
      const colorFor = (s) => {
        if (s === "__none__") return "#6b778c";
        const meta = subjectMeta.get(normalizeName(s));
        if (meta && /^#[0-9a-f]{6}$/i.test(meta.color || ""))
          return meta.color;
        const i = data.subjects.findIndex(
          (x) => x.toLowerCase() === String(s).toLowerCase(),
        );
        return i < 0 && s !== "__none__"
          ? COLORS[data.subjects.length % 8]
          : COLORS[i % 8];
      };
      const taskToRow = (t, uid) => {
        const meta = t.subject
          ? subjectMeta.get(normalizeName(t.subject))
          : null;
        const created = t.created_at || new Date().toISOString();
        return {
          id: t.id || uuid(),
          user_id: uid,
          name: t.name,
          section: SECTIONS.has(t.section) ? t.section : "Daily",
          subject_id: t.subject_id || (meta ? meta.id : null),
          priority: PRIORITIES.has(t.priority) ? t.priority : "Medium",
          due_date: validDate(t.due),
          note: t.note || "",
          done: !!t.done,
          created_at: created,
          updated_at: new Date().toISOString(),
        };
      };
      $("today").textContent = new Date().toLocaleDateString(undefined, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });

      function friendlyError(err) {
        const msg = String((err && err.message) || err || "");
        const code = String((err && err.code) || "");
        if (/Failed to fetch|NetworkError|fetch failed|Load failed/i.test(msg))
          return "Check your connection and try again.";
        if (isAuthError(err))
          return "Your session expired. Please sign in again.";
        if (/row-level security|permission denied|42501/i.test(msg + code))
          return "You don't have permission to do that.";
        if (/duplicate key|23505/i.test(msg + code))
          return "That item already exists.";
        if (/violates check constraint|23514/i.test(msg + code))
          return "Some of those values aren't allowed by the database.";
        if (/invalid input syntax|22P02|22007/i.test(msg + code))
          return "Some of the data isn't in the right format.";
        if (/relation .* does not exist|42P01/i.test(msg + code))
          return "The database table could not be found.";
        return "Please try again.";
      }
      function isAuthError(err) {
        const msg = String((err && err.message) || "");
        const code = String((err && err.code) || "");
        if (
          /permission denied|row-level security|42501/i.test(
            msg + " " + code,
          )
        )
          return false;
        return (
          code === "PGRST301" ||
          code === "401" ||
          (err && err.status === 401) ||
          /JWT expired|invalid JWT|not authenticated|session.*expired/i.test(
            msg,
          )
        );
      }
      function friendlyAuthError(err) {
        const msg = String((err && err.message) || "");
        if (/Invalid login credentials/i.test(msg))
          return "Email or password is incorrect.";
        if (/Email not confirmed/i.test(msg))
          return "Please confirm your email address before signing in. Check your inbox.";
        if (/User already registered/i.test(msg))
          return "An account with this email already exists. Try signing in instead.";
        if (/Password should be at least|Password.*6/i.test(msg))
          return "Password must be at least 6 characters.";
        if (/rate limit|too many/i.test(msg))
          return "Too many attempts. Please wait a few minutes and try again.";
        if (/Failed to fetch|NetworkError|fetch failed|Load failed/i.test(msg))
          return "Network error. Check your connection and try again.";
        if (/signup.*disabled|Signups not allowed/i.test(msg))
          return "New registrations are currently disabled for this project.";
        return msg || "Something went wrong. Please try again.";
      }

      function setSync(state, text) {
        const el = $("syncStatus");
        if (!el) return;
        el.dataset.state = state;
        $("syncText").textContent = text;
        el.title =
          state === "error"
            ? "Sync failed — click to reload from the cloud"
            : "Click to refresh from the cloud";
      }
      function beginWrite() {
        pendingWrites++;
        setSync("saving", "Saving…");
      }
      function endWrite(ok, epoch = accountEpoch) {
        if (epoch !== accountEpoch) return;
        if (!ok) syncFailed = true;
        pendingWrites = Math.max(0, pendingWrites - 1);
        if (pendingWrites) return;
        if (syncFailed) setSync("error", "Sync error");
        else setSync("synced", "Synced");
      }
      function toast(msg, undo) {
        $("toastMsg").textContent = msg;
        $("toastUndo").hidden = !undo;
        $("toast").classList.add("show");
        clearTimeout(undoTimer);
        undoTimer = setTimeout(() => {
          $("toast").classList.remove("show");
          undoTask = null;
        }, 5000);
      }

      /* Confirm dialog: locks page scroll, traps focus, closes on Esc / backdrop / Cancel */
      let mResolve = null,
        mReturn = null,
        mScroll = 0,
        mTimer;
      function lockScroll() {
        const sw = window.innerWidth - document.documentElement.clientWidth,
          s = document.body.style;
        mScroll = window.scrollY;
        s.position = "fixed";
        s.top = `-${mScroll}px`;
        s.left = "0";
        s.right = "0";
        s.paddingRight = sw + "px";
      }
      function unlockScroll() {
        const s = document.body.style;
        s.position = s.top = s.left = s.right = s.paddingRight = "";
        window.scrollTo({ top: mScroll, behavior: "instant" });
      }
      function confirmDialog({ title, message, warn, okText = "Delete" }) {
        return new Promise((res) => {
          if (mResolve) closeModal(false);
          mResolve = res;
          mReturn = document.activeElement;
          clearTimeout(mTimer);
          $("mTitle").textContent = title;
          $("mDesc").textContent = message;
          $("mWarn").textContent = warn || "";
          $("mWarn").hidden = !warn;
          $("mOk").textContent = okText;
          lockScroll();
          const m = $("modal");
          m.hidden = false;
          $("appRoot").inert = true;
          $("fab").inert = true;
          requestAnimationFrame(() => {
            m.classList.add("open");
            $("mCancel").focus();
          });
        });
      }
      function closeModal(result) {
        const m = $("modal");
        if (!mResolve) return;
        m.classList.remove("open");
        $("appRoot").inert = false;
        $("fab").inert = false;
        unlockScroll();
        mTimer = setTimeout(() => {
          m.hidden = true;
        }, 170);
        if (mReturn && document.contains(mReturn))
          mReturn.focus({ preventScroll: true });
        const r = mResolve;
        mResolve = null;
        r(result);
      }
      $("mOk").onclick = () => closeModal(true);
      $("mCancel").onclick = () => closeModal(false);
      $("modal").addEventListener("click", (e) => {
        if (e.target === $("modal")) closeModal(false);
      });
      $("modal").addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          closeModal(false);
        } else if (e.key === "Tab") {
          e.preventDefault();
          const order = [$("mCancel"), $("mOk")],
            i = order.indexOf(document.activeElement);
          order[(i + (e.shiftKey ? -1 : 1) + 2) % 2].focus();
        }
      });

      /* ---------- Authentication screen ---------- */
      function setAuthMessage(text, kind = "") {
        const el = $("authMessage");
        el.textContent = text || "";
        el.className = "auth-msg" + (kind ? " " + kind : "");
        el.hidden = !text;
      }
      function setAuthView(view) {
        $("authTabs").hidden = view !== "form";
        $("authForm").hidden = view !== "form";
        $("authLoading").hidden = view !== "loading";
        $("authExtra").hidden = view !== "error";
        $("resendConfirm").hidden = true;
      }
      function setAuthBusy(busy, label) {
        authBusy = busy;
        const btn = $("authSubmit");
        btn.disabled = busy;
        btn.textContent = busy
          ? label || "Please wait…"
          : authMode === "register"
            ? "Create account"
            : "Sign in";
        ["authEmail", "authPassword", "authConfirm"].forEach((id) => {
          const el = $(id);
          if (el) el.disabled = busy;
        });
        document.querySelectorAll(".auth-tab").forEach((b) => {
          b.disabled = busy;
        });
      }
      function setAuthMode(mode) {
        authMode = mode;
        const register = mode === "register";
        document.querySelectorAll(".auth-tab").forEach((b) => {
          const on = b.dataset.authMode === mode;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
        });
        $("authTitle").textContent = register
          ? "Create your account"
          : "Welcome back";
        $("authSub").textContent = register
          ? "Sync your tasks and subjects across devices."
          : "Sign in to open your Study Desk.";
        $("confirmWrap").hidden = !register;
        $("authConfirm").required = register;
        $("authPassword").autocomplete = register
          ? "new-password"
          : "current-password";
        $("authSubmit").textContent = register ? "Create account" : "Sign in";
        setAuthMessage("");
      }
      function showAuth(message = "", kind = "") {
        $("appRoot").hidden = true;
        $("authScreen").hidden = false;
        setAuthView("form");
        setAuthBusy(false);
        setAuthMode(authMode);
        if (message) setAuthMessage(message, kind);
      }
      function showAuthLoading(text) {
        $("appRoot").hidden = true;
        $("authScreen").hidden = false;
        setAuthView("loading");
        $("authLoadingText").textContent = text || "Loading…";
        setAuthMessage("");
      }
      function showLoadError(message) {
        $("appRoot").hidden = true;
        $("authScreen").hidden = false;
        setAuthView("error");
        $("authTitle").textContent = "Can't load your desk";
        $("authSub").textContent =
          "Your data is safe in the cloud. Check your connection and try again.";
        setAuthMessage(message, "error");
      }
      function showApp() {
        $("authScreen").hidden = true;
        $("appRoot").hidden = false;
        $("fab").hidden = false;
        $("userEmail").textContent = (currentUser && currentUser.email) || "";
        $("logoutBtn").title = currentUser && currentUser.email
          ? `Sign out of ${currentUser.email}`
          : "Sign out";
      }
      function resetLocalState() {
        accountEpoch++;
        currentUser = null;
        currentUserId = null;
        loadingUserId = null;
        data = { tasks: [], subjects: [] };
        subjectMeta.clear();
        subjectById.clear();
        editingId = null;
        openNote = null;
        undoTask = null;
        collapsed = new Set();
        pendingWrites = 0;
        syncFailed = false;
        formSaving = false;
        subjectSaving = false;
        importing = false;
        signingOut = false;
        authMode = "login";
        clearTimeout(undoTimer);
        if (mResolve) {
          mResolve = null;
          $("modal").classList.remove("open");
          $("modal").hidden = true;
          $("appRoot").inert = false;
          $("fab").inert = false;
          unlockScroll();
        }
        resetViewState();
        resetForm();
        $("authPassword").value = "";
        $("authConfirm").value = "";
        $("userEmail").textContent = "";
        $("taskList").innerHTML = "";
        $("subjectChips").innerHTML = "";
        $("toast").classList.remove("show");
        $("fab").hidden = true;
        $("appRoot").hidden = true;
      }
      function handleSignedOut(message) {
        resetLocalState();
        showAuth(message || "", message ? "info" : "");
      }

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

      /* ---------- Authentication actions ---------- */
      document.querySelectorAll(".auth-tab").forEach((b) => {
        b.onclick = () => {
          if (authBusy) return;
          setAuthMode(b.dataset.authMode);
        };
      });

      $("authForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!sb || authBusy) return;
        if (!$("authForm").checkValidity()) {
          setAuthMessage(
            authMode === "register"
              ? "Enter a valid email and a password of at least 6 characters."
              : "Enter a valid email and your password.",
            "error",
          );
          return;
        }
        const email = $("authEmail").value.trim();
        const password = $("authPassword").value;
        if (authMode === "register") {
          if (password.length < 6) {
            setAuthMessage(
              "Password must be at least 6 characters.",
              "error",
            );
            return;
          }
          if (password !== $("authConfirm").value) {
            setAuthMessage("Passwords don’t match.", "error");
            return;
          }
        }
        setAuthMessage("");
        setAuthBusy(
          true,
          authMode === "register" ? "Creating account…" : "Signing in…",
        );
        try {
          if (authMode === "register") {
            const { data: res, error } = await sb.auth.signUp({
              email,
              password,
            });
            if (error) throw error;
            if (res.session && res.session.user) {
              await loadAccount(res.session.user);
              return;
            }
            setAuthMode("login");
            $("authEmail").value = email;
            setAuthMessage(
              "Account created. Check your email to confirm it, then sign in here.",
              "success",
            );
          } else {
            const { data: res, error } =
              await sb.auth.signInWithPassword({ email, password });
            if (error) throw error;
            if (res.session && res.session.user) {
              await loadAccount(res.session.user);
              return;
            }
            setAuthMessage(
              "Signed in, but no session was returned. Please try again.",
              "error",
            );
          }
        } catch (err) {
          console.error("Authentication failed", err);
          setAuthMessage(friendlyAuthError(err), "error");
          $("resendConfirm").hidden = !/confirm/i.test(
            String((err && err.message) || ""),
          );
        } finally {
          setAuthBusy(false);
        }
      });

      $("resendConfirm").onclick = async () => {
        if (!sb || authBusy) return;
        const email = $("authEmail").value.trim();
        if (!email) {
          setAuthMessage("Enter your email first.", "error");
          return;
        }
        authBusy = true;
        $("resendConfirm").disabled = true;
        setAuthMessage("Sending confirmation email…", "info");
        try {
          const { error } = await sb.auth.resend({
            type: "signup",
            email,
          });
          if (error) throw error;
          setAuthMessage(
            "Confirmation email sent. Check your inbox and spam folder.",
            "success",
          );
        } catch (err) {
          console.error("Resend failed", err);
          setAuthMessage(friendlyAuthError(err), "error");
        } finally {
          authBusy = false;
          $("resendConfirm").disabled = false;
        }
      };

      $("authRetry").onclick = () => {
        if (currentUser) loadAccount(currentUser);
        else boot();
      };
      $("authSignOut").onclick = async () => {
        if (!sb) return;
        signingOut = true;
        const { error } = await sb.auth.signOut();
        if (error) {
          signingOut = false;
          setAuthMessage(friendlyAuthError(error), "error");
          return;
        }
        setTimeout(() => {
          if (currentUserId) handleSignedOut("You’re signed out.");
        }, 900);
      };
      $("logoutBtn").onclick = async () => {
        if (!sb || signingOut) return;
        if (pendingWrites > 0) {
          toast("Wait for your changes to finish saving.");
          return;
        }
        signingOut = true;
        setSync("saving", "Signing out…");
        try {
          const { error } = await sb.auth.signOut();
          if (error) {
            signingOut = false;
            toast(`Couldn't sign out. ${friendlyError(error)}`);
            setSync("error", "Sync error");
            return;
          }
          setTimeout(() => {
            if (currentUserId) handleSignedOut("You’re signed out.");
          }, 900);
        } catch (err) {
          signingOut = false;
          toast(`Couldn't sign out. ${friendlyError(err)}`);
          console.error(err);
        }
      };

      $("syncStatus").onclick = () => {
        if (!currentUser) return;
        if (loadingUserId) {
          toast("Still loading your desk…");
          return;
        }
        refreshFromCloud();
      };

      /* ---------- Session lifecycle ---------- */
      if (sb) {
        sb.auth.onAuthStateChange((event, session) => {
          const user = session && session.user;
          if (event === "SIGNED_OUT") {
            const message = signingOut
              ? "You’re signed out."
              : "Your session ended. Please sign in again.";
            signingOut = false;
            setTimeout(() => handleSignedOut(message), 0);
          } else if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
            if (user && user.id !== currentUserId)
              setTimeout(() => loadAccount(user), 0);
          } else if (event === "TOKEN_REFRESHED" && user) {
            currentUser = user;
          } else if (event === "USER_UPDATED" && user) {
            currentUser = user;
            $("userEmail").textContent = user.email || "";
          }
        });
      }

      async function boot() {
        if (!sb) {
          $("authScreen").hidden = false;
          $("appRoot").hidden = true;
          setAuthView("form");
          setAuthMode("login");
          setAuthMessage(
            "Couldn’t load the Supabase client. Check your internet connection and refresh the page.",
            "error",
          );
          $("authSubmit").disabled = true;
          $("authEmail").disabled = true;
          $("authPassword").disabled = true;
          return;
        }
        showAuthLoading("Checking your session…");
        try {
          const { data: res, error } = await sb.auth.getSession();
          if (error) throw error;
          if (res.session && res.session.user) {
            await loadAccount(res.session.user);
          } else {
            showAuth();
          }
        } catch (err) {
          console.error("Could not check session", err);
          showAuth(
            "Couldn’t check your session. Check your connection and refresh the page.",
            "error",
          );
        }
      }

      window.addEventListener("offline", () => {
        if (currentUser) setSync("error", "Offline");
      });
      window.addEventListener("online", () => {
        if (currentUser && !loadingUserId) refreshFromCloud(true);
      });
      window.addEventListener("beforeunload", (e) => {
        if (pendingWrites > 0) {
          e.preventDefault();
          e.returnValue = "";
        }
      });

      $("fab").onclick = () => {
        $("formPanel").scrollIntoView({ block: "center" });
        $("taskName").focus({ preventScroll: true });
      };
      document.addEventListener("keydown", (e) => {
        if (mResolve || $("appRoot").hidden) return;
        const typing = /INPUT|SELECT|TEXTAREA/.test(
          document.activeElement.tagName,
        );
        if (e.key === "/" && !typing) {
          e.preventDefault();
          $("search").focus();
        }
        if (e.key === "Escape" && editingId) {
          resetForm();
        }
      });

      renderSubjects();
      resetForm();
      render();
      boot();
