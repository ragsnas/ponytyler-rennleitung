import { Test, TestingModule } from "@nestjs/testing";
import { EncoreSongController } from "./encore-song.controller";
import { EncoreSongService } from "../prisma-api/encore-song.service";

describe("EncoreSongController", () => {
  let controller: EncoreSongController;
  let createEncoreSongMock: jest.Mock;
  let encoreSongsForShowMock: jest.Mock;
  let markPlayedMock: jest.Mock;
  let deleteMock: jest.Mock;

  beforeEach(async () => {
    createEncoreSongMock = jest.fn();
    encoreSongsForShowMock = jest.fn();
    markPlayedMock = jest.fn();
    deleteMock = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EncoreSongController],
      providers: [
        {
          provide: EncoreSongService,
          useValue: {
            createEncoreSong: createEncoreSongMock,
            encoreSongsForShow: encoreSongsForShowMock,
            markEncoreSongPlayed: markPlayedMock,
            deleteEncoreSong: deleteMock,
          },
        },
      ],
    }).compile();

    controller = module.get(EncoreSongController);
  });

  it("delegates creation to the EncoreSongService", () => {
    const data = { showId: 5, songId: 10 };

    controller.create(data);

    expect(createEncoreSongMock).toHaveBeenCalledWith(data);
  });

  it("delegates fetching a show's encore songs to the EncoreSongService, converting the showId to a number", () => {
    controller.findForShow("5");

    expect(encoreSongsForShowMock).toHaveBeenCalledWith(5);
  });

  it("delegates marking an encore song as played to the EncoreSongService, converting the id to a number", () => {
    controller.markPlayed("7");

    expect(markPlayedMock).toHaveBeenCalledWith(7);
  });

  it("delegates deleting an encore song to the EncoreSongService, converting the id to a number", () => {
    controller.remove("7");

    expect(deleteMock).toHaveBeenCalledWith(7);
  });
});
