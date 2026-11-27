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
