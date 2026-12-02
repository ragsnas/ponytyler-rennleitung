/**
 * Wires up only the SystemUpdateModule (no database / MQTT broker) and uploads
 * real multipart requests through multer's disk storage.
 */
import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import request from "supertest";
import { SystemUpdateModule } from "../src/system-update/system-update.module";
import { buildZip } from "./helpers/build-zip";

describe("SystemUpdate (e2e)", () => {
  let app: INestApplication;
  let updateDir: string;

  const exists = (p: string) =>
    fs.access(p).then(
      () => true,
      () => false,
    );

  const bundle = () =>
    buildZip([
      { name: "images-arm64.tar", data: "image-data" },
      { name: "docker-compose.prod.yml", data: "services: {}" },
    ]);

  beforeEach(async () => {
    updateDir = await fs.mkdtemp(path.join(os.tmpdir(), "system-update-e2e-"));
    process.env.UPDATE_DIR = updateDir;

    const moduleFixture = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true }),
        SystemUpdateModule,
      ],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    delete process.env.UPDATE_DIR;
    await fs.rm(updateDir, { recursive: true, force: true });
  });

  it("GET /api/system-update/status is idle initially", () =>
    request(app.getHttpServer())
      .get("/api/system-update/status")
      .expect(200)
      .expect({ state: "idle", log: "" }));

  it("POST /api/system-update/upload stages a valid bundle for the host", async () => {
    await request(app.getHttpServer())
      .post("/api/system-update/upload")
      .attach("file", bundle(), "update.zip")
      .expect(201)
      .expect({ state: "pending" });

    expect(await exists(path.join(updateDir, "pending", "READY"))).toBe(true);
    expect(await exists(path.join(updateDir, "pending", "install.sh"))).toBe(
      true,
    );
    expect(await fs.readdir(path.join(updateDir, "incoming"))).toEqual([]);

    await request(app.getHttpServer())
      .get("/api/system-update/status")
      .expect(200)
      .expect((res) => expect(res.body.state).toBe("pending"));
  });

  it("rejects a request without a file", () =>
    request(app.getHttpServer()).post("/api/system-update/upload").expect(400));

  it("rejects files that are not .zip", () =>
    request(app.getHttpServer())
      .post("/api/system-update/upload")
      .attach("file", Buffer.from("x"), "update.tar")
      .expect(400));

  it("rejects a corrupt zip and leaves nothing behind", async () => {
    await request(app.getHttpServer())
      .post("/api/system-update/upload")
      .attach("file", Buffer.from("not a zip"), "update.zip")
      .expect(400);

    expect(await exists(path.join(updateDir, "pending"))).toBe(false);
    expect(await fs.readdir(path.join(updateDir, "incoming"))).toEqual([]);
  });

  it("answers 409 when an update is already waiting", async () => {
    await request(app.getHttpServer())
      .post("/api/system-update/upload")
      .attach("file", bundle(), "update.zip")
      .expect(201);

    await request(app.getHttpServer())
      .post("/api/system-update/upload")
      .attach("file", bundle(), "second.zip")
      .expect(409);
  });
});
