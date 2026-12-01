import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const CASK = "sirsjg/whiteboard/whiteboard";
const CASK_URL =
  "https://raw.githubusercontent.com/sirsjg/homebrew-whiteboard/main/Casks/whiteboard.rb";
const BUNDLE_ID = "local.steve.whiteboard";
const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const BREW_PATHS = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"];

export function parseCaskVersion(source) {
  return source.match(/^\s*version\s+"([^"]+)"/m)?.[1] ?? null;
}

// Stable releases only: the tap ignores prereleases, so a prerelease is never "newer".
export function isNewer(latest, current) {
  const parse = (v) =>
    /^\d+\.\d+\.\d+$/.test(v || "") ? v.split(".").map(Number) : null;
  const a = parse(latest),
    b = parse(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

export function createUpdateService({ version, logFile, appPid }) {
  const desktop = Number.isInteger(appPid) && appPid > 1;
  const brew = BREW_PATHS.find((p) => existsSync(p));
  // Only offer in-place upgrades when Homebrew manages this copy of the app.
  const managed =
    desktop &&
    !!brew &&
    existsSync(
      path.join(path.dirname(path.dirname(brew)), "Caskroom/whiteboard"),
    );
  let latest = null,
    checkedAt = 0,
    pending = null,
    state = { status: "idle", error: null };

  async function check(force = false) {
    if (!force && Date.now() - checkedAt < CHECK_INTERVAL) return;
    pending ??= (async () => {
      try {
        const res = await fetch(CASK_URL, {
          signal: AbortSignal.timeout(5000),
          headers: { "User-Agent": "Whiteboard-update-check" },
        });
        if (res.ok) latest = parseCaskVersion(await res.text()) ?? latest;
        checkedAt = Date.now();
      } catch {
        // Offline is normal; try again on the next request after a short delay.
        checkedAt = Date.now() - CHECK_INTERVAL + 10 * 60 * 1000;
      } finally {
        pending = null;
      }
    })();
    await pending;
  }

  async function status(local) {
    await check();
    return {
      version,
      latest,
      available: isNewer(latest, version),
      canInstall: managed && local,
      ...state,
    };
  }

  function install() {
    if (!managed)
      throw new Error("This copy of Whiteboard is not managed by Homebrew.");
    if (state.status === "running") return;
    // Homebrew will not quit an app it is launched from, so it only swaps the
    // bundle. The script then ends this app and its server itself, waits for
    // both to exit so the new app cannot reuse the old server, and reopens.
    // It runs detached so it survives this server shutting down.
    const script = `
      "$BREW" update && "$BREW" upgrade --cask ${CASK} || exit 1
      echo "==> Restarting Whiteboard"
      kill -TERM "$APP_PID" "$SERVER_PID" 2>/dev/null
      i=0
      while { kill -0 "$APP_PID" || kill -0 "$SERVER_PID"; } 2>/dev/null; do
        i=$((i + 1))
        [ "$i" -gt 75 ] && kill -KILL "$APP_PID" "$SERVER_PID" 2>/dev/null
        [ "$i" -gt 100 ] && break
        sleep 0.2
      done
      open -b ${BUNDLE_ID}
    `;
    const child = spawn("/bin/sh", ["-c", `{ ${script}; } >>"$LOG" 2>&1`], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        BREW: brew,
        LOG: logFile,
        APP_PID: String(appPid),
        SERVER_PID: String(process.pid),
        HOMEBREW_NO_INSTALL_CLEANUP: "1",
        PATH: `${path.dirname(brew)}:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
    });
    state = { status: "running", error: null };
    child.on("exit", (code) => {
      state =
        code === 0
          ? { status: "idle", error: null }
          : {
              status: "failed",
              error: `Homebrew could not update Whiteboard. See ${logFile}.`,
            };
      if (code === 0) check(true);
    });
    child.on("error", () => {
      state = { status: "failed", error: "Could not start Homebrew." };
    });
    child.unref();
  }

  return { status, install };
}
