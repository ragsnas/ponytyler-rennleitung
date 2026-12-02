import { BadRequestException, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { MulterModule } from "@nestjs/platform-express";
import { randomUUID } from "crypto";
import { mkdirSync } from "fs";
import { diskStorage } from "multer";
import * as path from "path";
import { SystemUpdateController } from "./system-update.controller";
import {
  DEFAULT_UPDATE_DIR,
  SystemUpdateService,
} from "./system-update.service";

/** An update bundle (image tar included) can be a few hundred MB. */
export const MAX_UPDATE_BYTES = 3 * 1024 * 1024 * 1024;

export function zipOnlyFilter(
  _req: unknown,
  file: Express.Multer.File,
  callback: (error: Error | null, acceptFile: boolean) => void,
): void {
  if (/\.zip$/i.test(file.originalname)) {
    callback(null, true);
  } else {
    callback(new BadRequestException("The update must be a .zip file."), false);
  }
}

@Module({
  imports: [
    ConfigModule,
    MulterModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        storage: diskStorage({
          destination: (_req, _file, callback) => {
            const dir = path.join(
              config.get<string>("UPDATE_DIR", DEFAULT_UPDATE_DIR),
              "incoming",
            );
            try {
              mkdirSync(dir, { recursive: true });
              callback(null, dir);
            } catch (error) {
              callback(error as Error, dir);
            }
          },
          filename: (_req, _file, callback) =>
            callback(null, `${randomUUID()}.zip`),
        }),
        fileFilter: zipOnlyFilter,
        limits: { fileSize: MAX_UPDATE_BYTES },
      }),
    }),
  ],
  controllers: [SystemUpdateController],
  providers: [SystemUpdateService],
})
export class SystemUpdateModule {}
