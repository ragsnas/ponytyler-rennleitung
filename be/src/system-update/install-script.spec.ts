import { spawnSync } from "child_process";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import { INSTALL_SCRIPT } from "./install-script";

/**
 * Runs the generated install script for real, with a stub `docker` on the
 * PATH that records its calls. Layout mirrors the Pi:
 *   <stack>/docker-compose.prod.yml
 *   <stack>/updates/pending/{install.sh,READY,images-arm64.tar,...}
 */
describe("INSTALL_SCRIPT", () => {
  let root: string;
  let stackDir: string;
  let updatesDir: string;
  let pendingDir: string;
  let callsFile: string;

  const run = (env: Record<string, string> = {}) =>
    spawnSync("bash", [path.join(pendingDir, "install.sh")], {
      env: {
        ...process.env,
        PATH: `${path.join(root, "bin")}:${process.env.PATH}`,
        INSTALL_RETRY_DELAY: "0",
        ...env,
      },
      encoding: "utf-8",
    });

  const calls = async () =>
    (await fs.readFile(callsFile, "utf-8")).trim().split("\n").filter(Boolean);

  const exists = (p: string) =>
    fs.access(p).then(
      () => true,
      () => false,
    );

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "install-script-"));
    stackDir = path.join(root, "stack");
    updatesDir = path.join(stackDir, "updates");
    pendingDir = path.join(updatesDir, "pending");
    callsFile = path.join(root, "calls");

    await fs.mkdir(path.join(root, "bin"), { recursive: true });
    await fs.mkdir(pendingDir, { recursive: true });
    await fs.writeFile(callsFile, "");
    await fs.writeFile(
      path.join(root, "bin", "docker"),
      `#!/usr/bin/env bash
echo "$*" >> "${callsFile}"
case "$*" in
  *"$STUB_FAIL_ON"*) [ -n "\${STUB_FAIL_ON:-}" ] && exit 1 ;;
esac
exit 0
`,
      { mode: 0o755 },
    );
    await fs.writeFile(path.join(stackDir, "docker-compose.prod.yml"), "old");
    await fs.writeFile(path.join(pendingDir, "docker-compose.prod.yml"), "new");
    await fs.writeFile(path.join(pendingDir, "images-arm64.tar"), "tar");
    await fs.writeFile(path.join(pendingDir, "install.sh"), INSTALL_SCRIPT, {
      mode: 0o755,
    });
    await fs.writeFile(path.join(pendingDir, "READY"), "");
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("loads the images, restarts the stack and migrates, in that order", async () => {
    const result = run();

    expect(result.status).toBe(0);
    const compose = path.join(stackDir, "docker-compose.prod.yml");
    const recorded = await calls();
    const idx = (needle: string) =>
      recorded.findIndex((c) => c.includes(needle));
    expect(idx("load -i images-arm64.tar")).toBeGreaterThanOrEqual(0);
    expect(idx(`compose -f ${compose} up -d`)).toBeGreaterThan(
      idx("load -i images-arm64.tar"),
    );
    expect(idx("exec -T backend npx prisma migrate deploy")).toBeGreaterThan(
      idx("up -d"),
    );
  });

  it("installs the new compose file, keeping a backup of the old one", async () => {
    run();

    expect(
      await fs.readFile(
        path.join(stackDir, "docker-compose.prod.yml"),
        "utf-8",
      ),
    ).toBe("new");
    expect(
      await fs.readFile(
        path.join(stackDir, "docker-compose.prod.yml.bak"),
        "utf-8",
      ),
    ).toBe("old");
  });

  it("records success, moves pending to done and drops the big image tar", async () => {
    run();

    expect(
      (await fs.readFile(path.join(updatesDir, "status"), "utf-8")).trim(),
    ).toBe("success");
    expect(await exists(pendingDir)).toBe(false);
    expect(await exists(path.join(updatesDir, "done", "install.sh"))).toBe(
      true,
    );
    expect(
      await exists(path.join(updatesDir, "done", "images-arm64.tar")),
    ).toBe(false);
    expect(await exists(path.join(updatesDir, "done", "READY"))).toBe(false);
  });

  it("writes everything it does to install.log", async () => {
    run();

    const log = await fs.readFile(
      path.join(updatesDir, "install.log"),
      "utf-8",
    );
    expect(log).toContain("Installing update");
  });

  it("consumes the REBOOTING marker the host left behind", async () => {
    await fs.rename(
      path.join(pendingDir, "READY"),
      path.join(pendingDir, "REBOOTING"),
    );

    const result = run({ STUB_FAIL_ON: "load" });

    expect(result.status).not.toBe(0);
    expect(await exists(path.join(pendingDir, "REBOOTING"))).toBe(false);
  });

  it("removes READY first so a failing update is not retried on every boot", async () => {
    const result = run({ STUB_FAIL_ON: "load" });

    expect(result.status).not.toBe(0);
    expect(await exists(path.join(pendingDir, "READY"))).toBe(false);
  });

  it("records failure and leaves the stack alone when loading the images fails", async () => {
    run({ STUB_FAIL_ON: "load" });

    expect(
      (await fs.readFile(path.join(updatesDir, "status"), "utf-8")).trim(),
    ).toBe("failed");
    expect((await calls()).some((c) => c.includes("up -d"))).toBe(false);
    expect(
      await fs.readFile(
        path.join(stackDir, "docker-compose.prod.yml"),
        "utf-8",
      ),
    ).toBe("old");
    expect(await exists(pendingDir)).toBe(true);
  });

  it("records failure when the migration keeps failing", async () => {
    const result = run({ STUB_FAIL_ON: "migrate" });

    expect(result.status).not.toBe(0);
    expect(
      (await fs.readFile(path.join(updatesDir, "status"), "utf-8")).trim(),
    ).toBe("failed");
  });
});
