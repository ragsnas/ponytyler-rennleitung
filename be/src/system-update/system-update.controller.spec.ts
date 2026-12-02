import { BadRequestException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { SystemUpdateController } from "./system-update.controller";
import { SystemUpdateService } from "./system-update.service";
import { zipOnlyFilter } from "./system-update.module";

describe("SystemUpdateController", () => {
  let controller: SystemUpdateController;
  let installUploadMock: jest.Mock;
  let getStatusMock: jest.Mock;

  beforeEach(async () => {
    installUploadMock = jest.fn();
    getStatusMock = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SystemUpdateController],
      providers: [
        {
          provide: SystemUpdateService,
          useValue: {
            installUpload: installUploadMock,
            getStatus: getStatusMock,
          },
        },
      ],
    }).compile();

    controller = module.get(SystemUpdateController);
  });

  it("throws a BadRequestException when no file is uploaded", async () => {
    await expect(
      controller.upload(undefined as unknown as Express.Multer.File),
    ).rejects.toThrow(BadRequestException);

    expect(installUploadMock).not.toHaveBeenCalled();
  });

  it("hands the stored upload to the service", async () => {
    const file = { path: "/updates/incoming/abc.zip" } as Express.Multer.File;
    const result = { state: "pending" };
    installUploadMock.mockResolvedValue(result);

    await expect(controller.upload(file)).resolves.toBe(result);

    expect(installUploadMock).toHaveBeenCalledWith("/updates/incoming/abc.zip");
  });

  it("returns the status from the service", async () => {
    const status = { state: "idle", log: "" };
    getStatusMock.mockResolvedValue(status);

    await expect(controller.status()).resolves.toBe(status);
  });
});

describe("zipOnlyFilter", () => {
  const run = (originalname: string) => {
    const cb = jest.fn();
    zipOnlyFilter({}, { originalname } as Express.Multer.File, cb);
    return cb.mock.calls[0];
  };

  it("accepts .zip files", () => {
    expect(run("update.ZIP")).toEqual([null, true]);
  });

  it("rejects anything else", () => {
    const [error, accepted] = run("update.tar");

    expect(error).toBeInstanceOf(BadRequestException);
    expect(accepted).toBe(false);
  });
});
