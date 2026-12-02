import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "crypto";
// extract-zip uses `export =`; this form works with and without esModuleInterop.
// eslint-disable-next-line @typescript-eslint/no-require-imports
import extract = require("extract-zip");
import { createReadStream, promises as fs } from "fs";
import * as path from "path";
import { INSTALL_SCRIPT } from "./install-script";
import { UpdateResult, UpdateStatus } from "./system-update.types";

export const DEFAULT_UPDATE_DIR = "/updates";
export const REQUIRED_FILES = ["images-arm64.tar", "docker-compose.prod.yml"];
/**
 * Handshake with the host-side systemd units (scripts/pi-update):
 *   READY      written here once the update is staged -> host reboots
 *   REBOOTING  host renames READY to this before rebooting; the install unit
 *              runs install.sh on the next boot only while it exists, which
 *              prevents reboot loops. install.sh deletes it.
 */
const STAGED_MARKERS = ["READY", "REBOOTING"];
const LOG_TAIL_LINES = 50;
/** Extracting needs roughly the zip's size again; keep a little headroom. */
const DISK_SPACE_FACTOR = 1.1;

/**
 * Takes an uploaded offline-bundle zip, validates and extracts it into
 * `<UPDATE_DIR>/pending` and hands it over to the Pi host: the host-side
 * systemd units (scripts/pi-update) react to `pending/READY`, reboot, and run
 * the generated `install.sh` on startup.
 */
@Injectable()
export class SystemUpdateService {
  private readonly logger = new Logger(SystemUpdateService.name);
  private busy = false;

  constructor(private readonly config: ConfigService) {}

  get updateDir(): string {
    return this.config.get<string>("UPDATE_DIR", DEFAULT_UPDATE_DIR);
  }

  private get pendingDir(): string {
    return path.join(this.updateDir, "pending");
  }

  async installUpload(zipPath: string): Promise<UpdateResult> {
    try {
      if (this.busy || (await this.hasStagedUpdate())) {
        throw new ConflictException(
          "An update is already waiting to be installed.",
        );
      }
      this.busy = true;
      try {
        return await this.extractAndSchedule(zipPath);
      } catch (error) {
        await fs.rm(this.pendingDir, { recursive: true, force: true });
        throw error;
      } finally {
        this.busy = false;
      }
    } finally {
      await fs.rm(zipPath, { force: true });
    }
  }

  async getStatus(): Promise<UpdateStatus> {
    const log = await this.readLogTail();

    if (await this.hasStagedUpdate()) {
      return { state: "pending", log };
    }
    const result = await this.readTrimmed(path.join(this.updateDir, "status"));
    if (result === "success") return { state: "installed", log };
    if (result === "failed") return { state: "failed", log };
    return { state: "idle", log };
  }

  private async hasStagedUpdate(): Promise<boolean> {
    const found = await Promise.all(
      STAGED_MARKERS.map((marker) =>
        this.exists(path.join(this.pendingDir, marker)),
      ),
    );
    return found.some(Boolean);
  }

  private async extractAndSchedule(zipPath: string): Promise<UpdateResult> {
    await fs.mkdir(this.updateDir, { recursive: true });
    await this.assertEnoughDiskSpace(zipPath);

    await fs.rm(this.pendingDir, { recursive: true, force: true });
    await fs.rm(path.join(this.updateDir, "status"), { force: true });

    try {
      await extract(zipPath, { dir: this.pendingDir });
    } catch (error) {
      throw new BadRequestException(
        `Invalid update zip: ${(error as Error).message}`,
      );
    }

    await this.flattenSingleTopLevelFolder();
    await this.assertNoSymlinks(this.pendingDir);
    await this.assertRequiredFiles();
    const version = await this.verifyManifest();

    // Order matters: the host only acts once READY exists, so install.sh
    // must be complete by then.
    const script = path.join(this.pendingDir, "install.sh");
    await fs.writeFile(script, INSTALL_SCRIPT, { mode: 0o755 });
    await fs.chmod(script, 0o755);
    await fs.writeFile(path.join(this.pendingDir, "READY"), "");

    this.logger.log(
      `Update staged${version ? ` (version ${version})` : ""}; waiting for the host to reboot and install it`,
    );
    return { state: "pending", version };
  }

  private async assertEnoughDiskSpace(zipPath: string): Promise<void> {
    const [{ size }, stats] = await Promise.all([
      fs.stat(zipPath),
      fs.statfs(this.updateDir),
    ]);
    const free = Number(stats.bavail) * Number(stats.bsize);
    if (free < size * DISK_SPACE_FACTOR) {
      throw new HttpException(
        `Not enough free disk space to unpack the update (${Math.round(free / 1e6)} MB free, ${Math.round((size * DISK_SPACE_FACTOR) / 1e6)} MB needed).`,
        HttpStatus.INSUFFICIENT_STORAGE,
      );
    }
  }

  /** Allows `zip -r update.zip offline-bundle/` as well as zipping the contents. */
  private async flattenSingleTopLevelFolder(): Promise<void> {
    const entries = await fs.readdir(this.pendingDir, { withFileTypes: true });
    if (entries.length !== 1 || !entries[0].isDirectory()) return;

    const inner = path.join(this.pendingDir, entries[0].name);
    for (const child of await fs.readdir(inner)) {
      await fs.rename(
        path.join(inner, child),
        path.join(this.pendingDir, child),
      );
    }
    await fs.rmdir(inner);
  }

  private async assertNoSymlinks(dir: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) {
        throw new BadRequestException(
          `Invalid update zip: symbolic links are not allowed (${entry.name}).`,
        );
      }
      if (entry.isDirectory()) {
        await this.assertNoSymlinks(path.join(dir, entry.name));
      }
    }
  }

  private async assertRequiredFiles(): Promise<void> {
    for (const file of REQUIRED_FILES) {
      if (!(await this.exists(path.join(this.pendingDir, file)))) {
        throw new BadRequestException(
          `Invalid update zip: ${file} is missing.`,
        );
      }
    }
  }

  /** manifest.json is optional: { version?: string, sha256?: { file: hash } } */
  private async verifyManifest(): Promise<string | undefined> {
    const manifestPath = path.join(this.pendingDir, "manifest.json");
    if (!(await this.exists(manifestPath))) return undefined;

    let manifest: { version?: unknown; sha256?: Record<string, string> };
    try {
      manifest = JSON.parse(await fs.readFile(manifestPath, "utf-8"));
    } catch {
      throw new BadRequestException(
        "Invalid update zip: manifest.json is not valid JSON.",
      );
    }

    for (const [file, expected] of Object.entries(manifest.sha256 ?? {})) {
      const target = path.resolve(this.pendingDir, file);
      if (!target.startsWith(this.pendingDir + path.sep)) {
        throw new BadRequestException(
          `Invalid update zip: manifest references ${file} outside the bundle.`,
        );
      }
      if (!(await this.exists(target))) {
        throw new BadRequestException(
          `Invalid update zip: manifest lists ${file}, which is missing.`,
        );
      }
      if ((await this.sha256(target)) !== expected.toLowerCase()) {
        throw new BadRequestException(
          `Invalid update zip: checksum mismatch for ${file}; the upload is corrupt.`,
        );
      }
    }
    return typeof manifest.version === "string" ? manifest.version : undefined;
  }

  private sha256(file: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = createHash("sha256");
      createReadStream(file)
        .on("error", reject)
        .on("data", (chunk) => hash.update(chunk))
        .on("end", () => resolve(hash.digest("hex")));
    });
  }

  private async readLogTail(): Promise<string> {
    const log = await this.readTrimmed(
      path.join(this.updateDir, "install.log"),
    );
    return (log ?? "").split("\n").slice(-LOG_TAIL_LINES).join("\n");
  }

  private async readTrimmed(file: string): Promise<string | undefined> {
    try {
      return (await fs.readFile(file, "utf-8")).trim();
    } catch {
      return undefined;
    }
  }

  private exists(target: string): Promise<boolean> {
    return fs.access(target).then(
      () => true,
      () => false,
    );
  }
}
