const fs = require("fs");
const path = require("path");
const { JSDOM } = require(
  path.join(process.env.TEMP, "opencode", "sd-test", "node_modules", "jsdom"),
);

const html = fs.readFileSync("study_deskc11 (1).html", "utf8");
const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const errors = [];
process.on("unhandledRejection", (e) => errors.push("unhandled: " + (e && e.message)));

function makeClient({ session = null, store = { subjects: [], tasks: [] }, authResult } = {}) {
  let authCb = null;
  const clone = (v) => JSON.parse(JSON.stringify(v));
  function query(table) {
    let action = { type: "select" };
    let filters = [];
    const matches = (row) => filters.every(([col, val]) => row[col] === val);
    const q = {
      select() { return q; },
      eq(col, val) { filters.push([col, val]); return q; },
      order() { return q; },
      insert(rows) {
        action = { type: "insert", rows: Array.isArray(rows) ? rows : [rows] };
        return q;
      },
      update(row) {
        action = { type: "update", row };
        return q;
      },
      delete() {
        action = { type: "delete" };
        return q;
      },
      then(resolve, reject) {
        try {
          if (action.type === "select") {
            resolve({ data: clone((store[table] || []).filter(matches)), error: null });
          } else if (action.type === "insert") {
            for (const row of action.rows) store[table].push(clone(row));
            resolve({ data: null, error: null });
          } else if (action.type === "update") {
            store[table] = (store[table] || []).map((row) =>
              matches(row) ? { ...row, ...clone(action.row) } : row,
            );
            resolve({ data: null, error: null });
          } else if (action.type === "delete") {
            store[table] = (store[table] || []).filter((row) => !matches(row));
            resolve({ data: null, error: null });
          }
        } catch (e) {
          reject(e);
        }
      },
    };
    return q;
  }
  return {
    client: {
      auth: {
        getSession: async () => ({ data: { session }, error: null }),
        onAuthStateChange: (cb) => {
          authCb = cb;
          return { data: { subscription: { unsubscribe() {} } } };
        },
        signInWithPassword: async () =>
          authResult || { data: { session, user: session && session.user }, error: null },
        signUp: async () => ({
          data: { user: { id: "new-user", email: "new@example.com" }, session: null },
          error: null,
        }),
        resend: async () => ({ error: null }),
        signOut: async () => {
          setTimeout(() => authCb && authCb("SIGNED_OUT", null), 0);
          return { error: null };
        },
      },
      from: query,
    },
    get authCb() {
      return authCb;
    },
  };
}

function bootDom(stub) {
  const dom = new JSDOM(html, {
    runScripts: "dangerously",
    url: "http://localhost:5500/study.html",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.supabase = { createClient: () => stub.client };
      window.scrollTo = () => {};
      window.Element.prototype.scrollIntoView = () => {};
      window.addEventListener("error", (e) => {
        errors.push("window error: " + (e.error && e.error.stack ? e.error.stack : e.message));
      });
    },
  });
  return dom;
}

(async () => {
  const results = [];

  // Scenario 1: signed out, register + login error
  {
    const stub = makeClient();
    const dom = bootDom(stub);
    const w = dom.window;
    const d = w.document;
    await wait(150);
    results.push(["signed-out auth screen visible", d.getElementById("authScreen").hidden === false]);
    results.push(["signed-out app hidden", d.getElementById("appRoot").hidden === true]);
    results.push(["signed-out fab hidden", d.getElementById("fab").hidden === true]);
    d.querySelector('[data-auth-mode="register"]').click();
    results.push(["register tab shows confirm", d.getElementById("confirmWrap").hidden === false]);
    d.getElementById("authEmail").value = "new@example.com";
    d.getElementById("authPassword").value = "secret123";
    d.getElementById("authConfirm").value = "secret123";
    d.getElementById("authForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await wait(150);
    results.push(["signup success message", /Account created/.test(d.getElementById("authMessage").textContent)]);
    results.push(["switched back to login", d.getElementById("authTitle").textContent === "Welcome back"]);
    d.getElementById("authEmail").value = "new@example.com";
    d.getElementById("authPassword").value = "wrongpass";
    stub.client.auth.signInWithPassword = async () => ({
      data: { session: null, user: null },
      error: { message: "Invalid login credentials" },
    });
    d.getElementById("authForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await wait(120);
    results.push(["login error shown", /Email or password is incorrect/.test(d.getElementById("authMessage").textContent)]);
    dom.window.close();
  }

  // Scenario 2: restored session with data, toggle, add, delete, sign out
  {
    const session = { user: { id: "u1", email: "student@example.com" } };
    const store = {
      subjects: [
        { id: "s1", user_id: "u1", name: "Physics", color: "#ff6b76", created_at: "2026-11-01T00:00:00Z" },
      ],
      tasks: [
        {
          id: "t1", user_id: "u1", name: "Revise limits", section: "Daily",
          subject_id: "s1", priority: "High", due_date: "2026-11-27", note: "Key points",
          done: false, created_at: "2026-11-01T00:00:01Z", updated_at: "2026-11-01T00:00:01Z",
        },
      ],
    };
    const stub = makeClient({ session, store });
    const dom = bootDom(stub);
    const w = dom.window;
    const d = w.document;
    await wait(250);
    results.push(["restored app visible", d.getElementById("appRoot").hidden === false]);
    results.push(["restored auth hidden", d.getElementById("authScreen").hidden === true]);
    results.push(["email shown", d.getElementById("userEmail").textContent === "student@example.com"]);
    results.push(["open count 1", d.getElementById("openCount").textContent === "1"]);
    results.push(["task rendered", d.getElementById("taskList").textContent.includes("Revise limits")]);
    results.push(["subject chip", d.getElementById("subjectChips").textContent.includes("Physics")]);

    const check = d.querySelector('[data-done="t1"]');
    check.checked = true;
    check.dispatchEvent(new w.Event("click", { bubbles: true }));
    await wait(120);
    results.push(["toggle persisted", store.tasks[0].done === true]);
    results.push(["done count 1", d.getElementById("doneCount").textContent === "1"]);

    d.getElementById("taskName").value = "New task";
    d.getElementById("section").value = "Daily";
    d.getElementById("subject").value = "Physics";
    d.getElementById("priority").value = "High";
    d.getElementById("taskForm").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    await wait(150);
    results.push(["add persisted", store.tasks.length === 2]);
    results.push(["add rendered", d.getElementById("taskList").textContent.includes("New task")]);

    const delBtn = d.querySelector('[data-delete="t1"]');
    delBtn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    await wait(60);
    d.getElementById("mOk").click();
    await wait(150);
    results.push(["delete persisted", store.tasks.length === 1]);
    results.push(["delete rendered", !d.getElementById("taskList").textContent.includes("Revise limits")]);

    d.getElementById("logoutBtn").click();
    await wait(150);
    results.push(["signout auth visible", d.getElementById("authScreen").hidden === false]);
    results.push(["signout app hidden", d.getElementById("appRoot").hidden === true]);
    results.push(["signout cleared list", d.getElementById("taskList").innerHTML === ""]);
    dom.window.close();
  }

  console.log(results.map(([name, ok]) => `${ok ? "PASS" : "FAIL"}  ${name}`).join("\n"));
  if (errors.length) console.log("\nERRORS:\n" + errors.join("\n"));
  const failed = results.filter(([, ok]) => !ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length || errors.length ? 1 : 0);
})();
