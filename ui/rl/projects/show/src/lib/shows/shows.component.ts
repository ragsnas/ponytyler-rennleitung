import { Component, Inject, LOCALE_ID, OnInit, Renderer2, ChangeDetectionStrategy } from "@angular/core";
import { Show, ShowService, ShowState } from "projects/backend-api/src/lib/show.service";
import { forkJoin, Observable, of } from "rxjs";
import { MatSnackBar } from "@angular/material/snack-bar";
import { formatDate } from "@angular/common";
import { BackupService } from "projects/backend-api/src/public-api";
import { RaceService } from "projects/backend-api/src/lib/race.service";
import { EncoreSongService } from "projects/backend-api/src/lib/encore-song.service";
import { environment } from "../../../../../src/environments/environment";
import { buildSetlistCsv, setlistFileName } from "./setlist-csv";

@Component({
    selector: "lib-shows",
    templateUrl: "./shows.component.html",
    styleUrls: ["./shows.component.scss"],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ShowsComponent implements OnInit {
  shows$: Observable<Show[]> | undefined;
  downloadBackupPossible$: Observable<boolean> = of();

  constructor(
    private showService: ShowService,
    private snackBar: MatSnackBar,
    private renderer: Renderer2,
    private backupService: BackupService,
    private raceService: RaceService,
    private encoreSongService: EncoreSongService,

    @Inject(LOCALE_ID) public locale: string,
  ) {
  }

  ngOnInit(): void {
    this.shows$ = this.showService.getAllShows();
    this.downloadBackupPossible$ = this.backupService.isDownloadPossible();
  }

  startShow(show: Show): void {
    this.showService.updateShow({
      ...show,
      active: true,
      showState: ShowState.BEFORE_RACE,
    }).subscribe({
      next: () => {
        this.shows$ = this.showService.getAllShows();
      },
      error: (error) => {
        this.snackBar.open(`Error staarting Show: ${JSON.stringify(error)}`, "OK", {
          duration: 10000, announcementMessage: `Error`, panelClass: "error",
        });
      },
    });
  }

  stopShow(show: Show): void {
    this.showService.updateShow({
      ...show,
      active: false,
      showState: ShowState.SHOW_FINISHED,
    }).subscribe({
      next: () => {
        this.shows$ = this.showService.getAllShows();
      },
      error: (error) => {
        this.snackBar.open(`Error staarting Show: ${JSON.stringify(error)}`, "OK", {
          duration: 10000, announcementMessage: `Error`, panelClass: "error",
        });
      },
    });
  }

  setFinished(show: Show) {
    this.showService.updateShow({
      ...show,
      active: false,
      showState: ShowState.SHOW_FINISHED
    }).subscribe({
      next: () => {
        this.shows$ = this.showService.getAllShows();
      },
      error: (error) => {
        this.snackBar.open(`Error during toggling of Show Status: ${JSON.stringify(error)}`, "OK", {
          duration: 10000, announcementMessage: `Error`, panelClass: "error",
        });
      },
    });
  }

  downloadDatabaseBackup() {
    const link = this.renderer.createElement("a");
    link.setAttribute("target", "_blank");

    link.setAttribute("href", `${environment.apiUrl}api/backup/download`);
    link.setAttribute(
      "download",
      `rl-backup_download_${formatDate(new Date(), "yyyy-MM-dd_HH-mm-ss-SSS", this.locale)}.db`,
    );
    link.click();
    link.remove();
  }

  downloadSetlist(show: Show) {
    forkJoin([
      this.raceService.getAllRacesForShow(show.id as string),
      this.encoreSongService.getEncoreSongsForShow(show.id as string),
    ]).subscribe({
      next: ([races, encoreSongs]) => {
        const fileName = setlistFileName(show.name, formatDate(new Date(), "yyyy-MM-dd_HH-mm-ss", this.locale));
        const url = URL.createObjectURL(new Blob([buildSetlistCsv(races, encoreSongs)], { type: "text/csv;charset=utf-8" }));
        const link = this.renderer.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `${fileName}.csv`);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      },
      error: (error) => {
        this.snackBar.open(`Error downloading Setlist: ${JSON.stringify(error)}`, "OK", {
          duration: 10000, announcementMessage: `Error`, panelClass: "error",
        });
      },
    });
  }

  uploadDatabaseBackup(event: Event) {
    console.log(`uploadDatabaseBackup: `, event);
    const target = event.target as HTMLInputElement;
    if (target?.files) {
      const files: FileList = target.files;
      console.log(`filesChanged:`, files);

    }
  }
}
