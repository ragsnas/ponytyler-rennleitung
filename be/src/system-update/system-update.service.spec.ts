import {
  BadRequestException,
  ConflictException,
  HttpException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash } from "crypto";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import { buildZip, ZipEntry } from "../../test/helpers/build-zip";
import { INSTALL_SCRIPT } from "./install-script";
import { SystemUpdateService } from "./system-update.service";

const VALID_ENTRIES: ZipEntry[] = [
  { name: "images-arm64.tar", data: "image-data" },
  { name: "docker-compose.prod.yml", data: "services: {}" },
];

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

describe("SystemUpdateService", () => {
  let updateDir: string;
  let service: SystemUpdateService;

  const exists = (p: string) =>
    fs.access(p).then(
      () => true,
      () => false,
    );

  /** Writes a zip into <updateDir>/incoming like the upload would. */
  const upload = async (content: Buffer | string, name = "update.zip") => {
    const dir = path.join(updateDir, "incoming");
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, name);
    await fs.writeFile(file, content);
    return file;
  };

  beforeEach(async () => {
    updateDir = await fs.mkdtemp(path.join(os.tmpdir(), "system-update-"));
    service = new SystemUpdateService(
      new ConfigService({ UPDATE_DIR: updateDir }),
    );
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(updateDir, { recursive: true, force: true });
  });

  describe("installUpload", () => {
    it("extracts the bundle to pending/ and removes the uploaded zip", async () => {
      const file = await upload(buildZip(VALID_ENTRIES));

      const result = await service.installUpload(file);

      expect(result.state).toBe("pending");
      expect(
        await fs.readFile(
          path.join(updateDir, "pending", "images-arm64.tar"),
          "utf-8",
        ),
      ).toBe("image-data");
      expect(await exists(file)).toBe(false);
    });

    it("writes an executable install.sh from the template, then the READY marker", async () => {
      const file = await upload(buildZip(VALID_ENTRIES));
      const writes: string[] = [];
      const realWriteFile = fs.writeFile.bind(fs);
      jest.spyOn(fs, "writeFile").mockImplementation(async (p, ...rest) => {
        writes.push(path.basename(String(p)));
        return realWriteFile(p, ...(rest as [string]));
      });

      await service.installUpload(file);

      const script = path.join(updateDir, "pending", "install.sh");
      expect(await fs.readFile(script, "utf-8")).toBe(INSTALL_SCRIPT);
      expect((await fs.stat(script)).mode & 0o111).not.toBe(0);
      expect(writes.indexOf("READY")).toBeGreaterThan(
        writes.indexOf("install.sh"),
      );
      expect(await exists(path.join(updateDir, "pending", "READY"))).toBe(true);
    });

    it("never lets an install.sh from the zip survive", async () => {
      const file = await upload(
        buildZip([...VALID_ENTRIES, { name: "install.sh", data: "evil" }]),
      );

      await service.installUpload(file);

      expect(
        await fs.readFile(
          path.join(updateDir, "pending", "install.sh"),
          "utf-8",
        ),
      ).toBe(INSTALL_SCRIPT);
    });

    it("accepts a zip whose files sit in a single top-level folder", async () => {
      const file = await upload(
        buildZip(
          VALID_ENTRIES.map((e) => ({
            ...e,
            name: `offline-bundle/${e.name}`,
          })),
        ),
      );

      await service.installUpload(file);

      expect(
        await exists(path.join(updateDir, "pending", "images-arm64.tar")),
      ).toBe(true);
    });

    it("reports the version from manifest.json", async () => {
      const file = await upload(
        buildZip([
          ...VALID_ENTRIES,
          { name: "manifest.json", data: JSON.stringify({ version: "1.2.3" }) },
        ]),
      );

      const result = await service.installUpload(file);

      expect(result.version).toBe("1.2.3");
    });

    it("accepts a manifest whose sha256 sums match", async () => {
      const file = await upload(
        buildZip([
          ...VALID_ENTRIES,
          {
            name: "manifest.json",
            data: JSON.stringify({
              sha256: { "images-arm64.tar": sha256("image-data") },
            }),
          },
        ]),
      );

      await expect(service.installUpload(file)).resolves.toBeDefined();
    });

    it("rejects a manifest whose sha256 sums do not match", async () => {
      const file = await upload(
        buildZip([
          ...VALID_ENTRIES,
          {
            name: "manifest.json",
            data: JSON.stringify({ sha256: { "images-arm64.tar": "00" } }),
          },
        ]),
      );

      await expect(service.installUpload(file)).rejects.toThrow(
        BadRequestException,
      );
      expect(await exists(path.join(updateDir, "pending"))).toBe(false);
    });

    it("rejects something that is not a zip and cleans up", async () => {
      const file = await upload("definitely not a zip");

      await expect(service.installUpload(file)).rejects.toThrow(
        BadRequestException,
      );
      expect(await exists(file)).toBe(false);
      expect(await exists(path.join(updateDir, "pending"))).toBe(false);
    });

    it("rejects path traversal (zip slip) entries", async () => {
      const file = await upload(
        buildZip([...VALID_ENTRIES, { name: "../evil.txt", data: "x" }]),
      );

      await expect(service.installUpload(file)).rejects.toThrow(
        /invalid relative path|out of bound/i,
      );
      expect(await exists(path.join(updateDir, "..", "evil.txt"))).toBe(false);
      expect(await exists(path.join(updateDir, "pending"))).toBe(false);
    });

    it("rejects archives containing symlinks", async () => {
      const file = await upload(
        buildZip([
          ...VALID_ENTRIES,
          { name: "link", data: "/etc", mode: 0o120777 },
        ]),
      );

      await expect(service.installUpload(file)).rejects.toThrow(
        /symbolic links/,
      );
      expect(await exists(path.join(updateDir, "pending"))).toBe(false);
    });

    it.each(["images-arm64.tar", "docker-compose.prod.yml"])(
      "rejects a bundle without %s",
      async (missing) => {
        const file = await upload(
          buildZip(VALID_ENTRIES.filter((e) => e.name !== missing)),
        );

        await expect(service.installUpload(file)).rejects.toThrow(
          new RegExp(missing),
        );
        expect(await exists(path.join(updateDir, "pending"))).toBe(false);
      },
    );

    it("answers 507 when there is not enough free disk space", async () => {
      const file = await upload(buildZip(VALID_ENTRIES));
      jest
        .spyOn(fs, "statfs")
        .mockResolvedValue({ bavail: 1, bsize: 1 } as never);

      const error = await service.installUpload(file).catch((e) => e);

      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(507);
      expect(await exists(file)).toBe(false);
    });

    it("refuses a second update while one is waiting for the reboot", async () => {
      await service.installUpload(await upload(buildZip(VALID_ENTRIES)));
      const second = await upload(buildZip(VALID_ENTRIES), "second.zip");

      await expect(service.installUpload(second)).rejects.toThrow(
        ConflictException,
      );
      expect(await exists(second)).toBe(false);
    });

    it("refuses a new update while the previous one is still being installed", async () => {
      await fs.mkdir(path.join(updateDir, "pending"), { recursive: true });
      await fs.writeFile(path.join(updateDir, "pending", "REBOOTING"), "");
      const file = await upload(buildZip(VALID_ENTRIES));

      await expect(service.installUpload(file)).rejects.toThrow(
        ConflictException,
      );
      expect(await exists(path.join(updateDir, "pending", "REBOOTING"))).toBe(
        true,
      );
    });

    it("replaces leftovers of an earlier failed update", async () => {
      await fs.mkdir(path.join(updateDir, "pending"), { recursive: true });
      await fs.writeFile(path.join(updateDir, "pending", "stale.txt"), "old");

      await service.installUpload(await upload(buildZip(VALID_ENTRIES)));

      expect(await exists(path.join(updateDir, "pending", "stale.txt"))).toBe(
        false,
      );
      expect(await exists(path.join(updateDir, "pending", "READY"))).toBe(true);
    });

    it("clears the previous result so the UI does not show stale status", async () => {
      await fs.writeFile(path.join(updateDir, "status"), "failed\n");

      await service.installUpload(await upload(buildZip(VALID_ENTRIES)));

      expect((await service.getStatus()).state).toBe("pending");
    });
  });

  describe("getStatus", () => {
    it("is idle when nothing has happened", async () => {
      expect(await service.getStatus()).toEqual({ state: "idle", log: "" });
    });

    it("is pending while READY exists", async () => {
      await fs.mkdir(path.join(updateDir, "pending"), { recursive: true });
      await fs.writeFile(path.join(updateDir, "pending", "READY"), "");

      expect((await service.getStatus()).state).toBe("pending");
    });

    it("stays pending while the host installs after the reboot (REBOOTING)", async () => {
      await fs.mkdir(path.join(updateDir, "pending"), { recursive: true });
      await fs.writeFile(path.join(updateDir, "pending", "REBOOTING"), "");

      expect((await service.getStatus()).state).toBe("pending");
    });

    it.each([
      ["success", "installed"],
      ["failed", "failed"],
    ])("maps the status file %s to %s", async (fileContent, state) => {
      await fs.writeFile(path.join(updateDir, "status"), `${fileContent}\n`);

      expect((await service.getStatus()).state).toBe(state);
    });

    it("returns the tail of install.log", async () => {
      const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`);
      await fs.writeFile(path.join(updateDir, "install.log"), lines.join("\n"));

      const { log } = await service.getStatus();

      expect(log).toContain("line 99");
      expect(log).not.toContain("line 0\n");
      expect(log.split("\n").length).toBeLessThanOrEqual(50);
    });
  });
});
