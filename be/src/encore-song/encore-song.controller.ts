import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from "@nestjs/common";
import {
  CreateEncoreSongInput,
  EncoreSongService,
} from "../prisma-api/encore-song.service";

@Controller("api/encore-song")
export class EncoreSongController {
  constructor(private readonly encoreSongService: EncoreSongService) {}

  @Post()
  create(@Body() data: CreateEncoreSongInput) {
    return this.encoreSongService.createEncoreSong(data);
  }

  @Get("for-show/:showId")
  findForShow(@Param("showId") showId: string) {
    return this.encoreSongService.encoreSongsForShow(Number(showId));
  }

  @Patch(":id/played")
  markPlayed(@Param("id") id: string) {
    return this.encoreSongService.markEncoreSongPlayed(Number(id));
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.encoreSongService.deleteEncoreSong(Number(id));
  }
}
