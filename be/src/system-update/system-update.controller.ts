import {
  BadRequestException,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { SystemUpdateService } from "./system-update.service";
import { UpdateResult, UpdateStatus } from "./system-update.types";

@Controller("api/system-update")
export class SystemUpdateController {
  constructor(private readonly systemUpdateService: SystemUpdateService) {}

  /**
   * Multer writes the zip to disk (see SystemUpdateModule) because an update
   * is far too big to buffer in memory.
   */
  @Post("upload")
  @UseInterceptors(FileInterceptor("file"))
  async upload(
    @UploadedFile() file: Express.Multer.File,
  ): Promise<UpdateResult> {
    if (!file) {
      throw new BadRequestException(
        'No file uploaded. Send the update zip as multipart form field "file".',
      );
    }
    return this.systemUpdateService.installUpload(file.path);
  }

  @Get("status")
  status(): Promise<UpdateStatus> {
    return this.systemUpdateService.getStatus();
  }
}
