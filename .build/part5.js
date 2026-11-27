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
