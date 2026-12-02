import { Component, OnDestroy, OnInit, ChangeDetectionStrategy, computed, signal } from "@angular/core";
import { ActivatedRoute, ParamMap, Router } from "@angular/router";
import { isRaceFinished, Race, RaceService, RaceState } from "projects/backend-api/src/lib/race.service";
import { BikeWon } from "projects/backend-api/src/lib/bike-won";
import { StatisticsService } from "projects/backend-api/src/lib/statistics.service";
import { Show, ShowService } from "projects/backend-api/src/lib/show.service";
import { EncoreSong, EncoreSongService, EncoreState } from "projects/backend-api/src/lib/encore-song.service";
import {
  catchError,
  combineLatest,
  delay,
  EMPTY,
  interval,
  merge,
  startWith,
  Subject,
  Subscription,
  switchMap,
  takeUntil,
  tap,
} from "rxjs";
import { MatSnackBar } from "@angular/material/snack-bar";
import { FormControl } from "@angular/forms";
import { MatSelectChange } from "@angular/material/select";
import { MatDialog } from "@angular/material/dialog";
import { LiveUpdatesService } from "projects/mqtt-broker/src/lib/live-updates.service";
import { YesNoDialogComponent } from "projects/ui/yes-no-dialog/src/lib/yes-no-dialog.component";

export interface RaceWithSongPlayedInfo extends Race {
  song1AlreadyPlayed: boolean;
  song1AlreadyWished: boolean;
  song2AlreadyPlayed: boolean;
  song2AlreadyWished: boolean;
}

/** Races the operator controls in the Steuerung (state machine) right now. */
const RACE_STATES_IN_CONTROL: RaceState[] = [
  RaceState.WAITING_TO_RACE,
  RaceState.RACING,
  RaceState.RACED,
  RaceState.ERROR,
  RaceState.VIDEO_PLAYING,
];

const PONTY_TYPER_REFRESH_TIMER_INTERVAL = "pontyTyperRefreshTimerInterval";

function compareRaceState(race1: Race, race2: Race) {
  const order: Partial<Record<RaceState, number>> = {
    [RaceState.WAITING_TO_RACE]: 1,
    [RaceState.RACING]: 2,
    [RaceState.LISTED]: 3,
    [RaceState.WAITING_FOR_OPPONENT]: 4,
    [RaceState.RACED]: 5,
    [RaceState.DONE]: 5,
    [RaceState.CANCELED]: 6,
  };
  const order1 = (race1.raceState && order[race1.raceState]) ?? Number.MAX_SAFE_INTEGER;
  const order2 = (race2.raceState && order[race2.raceState]) ?? Number.MAX_SAFE_INTEGER;
  if (order1 > order2) {
    return 1;
  }
  if (order1 < order2) {
    return -1;
  }
  return 0;
}

function compareRacesByOrderNumber(race1: Race, race2: Race, direction: "asc" | "desc") {
  if (race1.orderNumber > race2.orderNumber) {
    return 1 * (direction === "asc" ? 1 : -1);
  }
  if (race1.orderNumber < race2.orderNumber) {
    return -1 * (direction === "asc" ? 1 : -1);
  }
  return 0;
}

function sortRacesForList() {
  return (race1: Race, race2: Race): number => {
    const raceStateSortResult = compareRaceState(race1, race2);
    if (raceStateSortResult !== 0) {
      return raceStateSortResult;
    } else if (race1.raceState === RaceState.LISTED || race1.raceState === RaceState.WAITING_FOR_OPPONENT) {
      return compareRacesByOrderNumber(race1, race2, "asc");
    } else if (isRaceFinished(race1) || race1.raceState === RaceState.CANCELED) {
      return compareRacesByOrderNumber(race1, race2, "desc");
    }
    return 0;
  };
}

@Component({
    selector: "lib-show-dashboard",
    templateUrl: "./show-dashboard.component.html",
    styleUrls: ["./show-dashboard.component.scss"],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class ShowDashboardComponent implements OnInit, OnDestroy {
  readonly show = signal<Show | undefined>(undefined);
  readonly races = signal<RaceWithSongPlayedInfo[]>([]);
  /** Exposed for the template, which can only use members of the component. */
  readonly isFinished = isRaceFinished;
  readonly isInControl = (race: Race): boolean => !!race.raceState && RACE_STATES_IN_CONTROL.includes(race.raceState);
  readonly finishedRaces = signal<Race[]>([]);
  readonly encoreSongs = signal<EncoreSong[]>([]);
  readonly encoreColumns = ['order', 'song', 'actions'];
  readonly isEncoreSongPlayed = (encoreSong: EncoreSong): boolean => encoreSong.state === EncoreState.PLAYED;
  readonly firstRaceWaitingToRaceId = signal<string | undefined>(undefined);
  readonly lastRaceWaitingToRaceId = signal<string | undefined>(undefined);
  readonly refreshing = signal(false);
  refreshIntervalFormControl: FormControl<string> = new FormControl<string>(localStorage.getItem(PONTY_TYPER_REFRESH_TIMER_INTERVAL) || "5000", { nonNullable: true });
  refresh$: Subject<void> = new Subject<void>();
  unsubscribe$: Subject<void> = new Subject<void>();
  timerSubscription: Subscription = new Subscription();
  loadRacesSubscription: Subscription = new Subscription();
  /** Refresh interval in ms that drives the countdown bar animation; 0 while refreshing is stopped. */
  readonly refreshIntervalMs = signal(0);
  /** Incremented every refresh cycle so the countdown bar animation restarts. */
  private readonly refreshCycle = signal(0);
  /** Single-element list, so `@for ... track` re-creates the bar (and restarts its animation) per cycle. */
  readonly refreshCycles = computed(() => [this.refreshCycle()]);
  readonly isListFull = signal(false);
  readonly moreThanOnePersonWaitingForOpponent = signal(false);
  readonly lastUpdated = signal<Date | undefined>(undefined);

  constructor(
    private showService: ShowService,
    private raceService: RaceService,
    private encoreSongService: EncoreSongService,
    private statisticsService: StatisticsService,
    private route: ActivatedRoute,
    private router: Router,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
    private liveUpdates: LiveUpdatesService,
  ) {
  }

  ngOnDestroy(): void {
    this.unsubscribe$.next();
    this.unsubscribe$.complete();
  }

  ngOnInit(): void {
    this.statisticsService.isListFull(
      this.route.snapshot.paramMap.get("showId")!,
    ).subscribe(isListFull =>
      this.isListFull.set(isListFull));
    this.setTimer(Number(this.refreshIntervalFormControl.getRawValue()));
    this.loadRaces();
  }

  loadRaces() {
    this.loadRacesSubscription.unsubscribe();
    this.loadRacesSubscription = this.route.paramMap.pipe(
      takeUntil(this.unsubscribe$),
      switchMap((params: ParamMap) => {
        const showId = params.get("showId") as string;
        // reload on the timer / manual refresh, and at once when the backend
        // announces that a race or the show changed state
        return merge(
          this.refresh$,
          this.liveUpdates.raceChanged$,
          this.liveUpdates.showChanged$,
        ).pipe(
          takeUntil(this.unsubscribe$),
          startWith(0),
          // The error is handled per request: an error reaching the outer
          // subscription would end it and with it the polling.
          switchMap(() => combineLatest([
            this.showService.getShow(showId),
            this.raceService.getAllRacesForShow(showId),
            this.encoreSongService.getEncoreSongsForShow(showId),
          ]).pipe(
            catchError((error) => {
              this.refreshing.set(false);
              this.snackBar.open(`Error during loading of Data: ${JSON.stringify(error)}`, "OK", {
                duration: 10000, announcementMessage: `Error`, panelClass: "error",
              });
              return EMPTY;
            }),
          )));
      }),
    ).subscribe({
      next: ([show, races, encoreSongs]) => {
        this.show.set(show);
        this.encoreSongs.set(encoreSongs);
        const finishedRaces = races.filter(isRaceFinished);
        const racesWaitingToRace = races.filter(race => race.raceState === RaceState.LISTED);
        this.lastRaceWaitingToRaceId.set(racesWaitingToRace[racesWaitingToRace.length - 1]?.id);
        this.firstRaceWaitingToRaceId.set(racesWaitingToRace[0]?.id);
        this.finishedRaces.set(finishedRaces);
        this.races.set(this.addAlreadyPlayedInfoToRacesFromFinishedRaces(
          races.sort(sortRacesForList()),
          finishedRaces,
        ));
        this.moreThanOnePersonWaitingForOpponent.set(races.filter((race: Race) => race.raceState === RaceState.WAITING_FOR_OPPONENT).length > 1);
        this.refreshing.set(false);
        this.lastUpdated.set(new Date());
      },
    });
  }

  playEncoreSong(encoreSong: EncoreSong): void {
    this.encoreSongService.markEncoreSongPlayed(encoreSong.id as number).subscribe({
      next: () => this.loadRaces(),
      error: (error) => this.showEncoreError('marking the Encore Song as played', error),
    });
  }

  deleteEncoreSong(encoreSong: EncoreSong): void {
    this.encoreSongService.deleteEncoreSong(encoreSong.id as number).subscribe({
      next: () => this.loadRaces(),
      error: (error) => this.showEncoreError('deleting the Encore Song', error),
    });
  }

  private showEncoreError(action: string, error: unknown): void {
    this.snackBar.open(`Error during ${action}: ${JSON.stringify(error)}`, "OK", {
      duration: 10000, announcementMessage: `Error`, panelClass: "error",
    });
  }

  bikeWon(bike: number, race: Race) {
    if (race.raceState !== RaceState.LISTED) {
      this.snackBar.open(
        `Can't mark Winning Bike if Race is not Waiting to be Raced`,
        "OK",
        { duration: 5000, announcementMessage: `Error`, panelClass: "error" }
      );
    } else {
      this.raceService
        .updateRace({
          ...race,
          bikeWon: bike,
          raceState: RaceState.DONE,
          raceFinishedAt: new Date()
        } as Race)
        .subscribe({
          next: () => {
            this.snackBar.open(`Marked Race as "Bike ${bike} won!" Congrats ${bike === 1 ? race.person1 : race.person2}`, "OK", {
              panelClass: "success",
              duration: 250,
            });
            this.loadRaces();
          },
          error: (error) => {
            this.snackBar.open(`Error during marking of the Race: ${JSON.stringify(error)}`, "OK", {
              duration: 10000, announcementMessage: `Error`, panelClass: "error",
            });
          },
        });
    }

  }

  markRaceAsPlayBoth(race: Race): void {
    this.raceService
      .updateRace({
        ...race,
        raceState: RaceState.DONE,
        bikeWon: BikeWon.BOTH,
        raceFinishedAt: new Date(),
      } as Race)
      .subscribe({
        next: () => {
          this.snackBar.open(`Marked Race as "Both Won"`, "OK", { panelClass: "success", duration: 250 });
          this.loadRaces();
        },
        error: (error) => {
          this.snackBar.open(`Error during Marking of the Race: ${JSON.stringify(error)}`, "OK", {
            duration: 10000, panelClass: "error",
          });
        },
      });
  }

  markRaceAsCanceled(race: Race): void {
    this.raceService
      .updateRace({
        ...race,
        raceState: RaceState.CANCELED,
      } as Race)
      .subscribe({
        next: () => {
          this.snackBar.open(`Marked Race as over`, "OK", { panelClass: "success", duration: 250 });
          this.loadRaces();
        },
        error: (error) => {
          this.snackBar.open(`Error during Marking of the Race: ${JSON.stringify(error)}`, "OK", {
            duration: 10000, panelClass: "error",
          });
        },
      });
  }

  markRaceAsNotRaced(race: Race): void {
    this.raceService
      .updateRace({
        ...race,
        bikeWon: BikeWon.NOT_RACED,
        raceState: RaceState.LISTED,
      } as Race)
      .subscribe({
        next: () => {
          this.snackBar.open(`Marked Race as NOT over`, "OK", { panelClass: "success", duration: 250 });
          this.loadRaces();
        },
        error: (error) => {
          this.snackBar.open(`Error during Marking of the Race: ${JSON.stringify(error)}`, "OK", {
            duration: 10000, panelClass: "error",
          });
        },
      });
  }

  refreshIntervalChange($event: MatSelectChange) {
    localStorage.setItem(PONTY_TYPER_REFRESH_TIMER_INTERVAL, $event.value);
    if ($event.value === "stop") {
      this.stopTimer();
    } else {
      this.setTimer($event.value);
    }
  }

  private addAlreadyPlayedInfoToRacesFromFinishedRaces(races: Race[], finishedRaces: Race[]): RaceWithSongPlayedInfo[] {
    const racesWaitingToRace = races.filter(race => race.raceState === RaceState.LISTED || race.raceState === RaceState.WAITING_FOR_OPPONENT);
    return races.map((race: Race) => ({
      ...race,
      song1AlreadyPlayed: this.getSongAlreadyPlayed(finishedRaces, race.song1Id),
      song1AlreadyWished: this.getSongAlreadyWished(racesWaitingToRace, race.id, race.song1Id),
      song2AlreadyPlayed: this.getSongAlreadyPlayed(finishedRaces, race.song2Id),
      song2AlreadyWished: this.getSongAlreadyWished(racesWaitingToRace, race.id, race.song2Id),
    }));
  }

  private getSongAlreadyPlayed(races: Race[], songId: string | undefined) {
    return races.some((race: Race) =>
      (race.song1Id && race.song1Id === songId && (race.bikeWon === BikeWon.BLACK || race.bikeWon === BikeWon.BOTH))
      ||
      (race.song2Id && race.song2Id === songId && (race.bikeWon === BikeWon.WHITE || race.bikeWon === BikeWon.BOTH)),
    );
  }

  private getSongAlreadyWished(races: Race[], raceId: string | undefined, songId: string | undefined) {
    return races.some((race: Race) =>
      ((race.song1Id && race.song1Id === songId) || (race.song2Id && race.song2Id === songId)) && race.id !== raceId,
    );
  }

  private setTimer(timerInterval: number): void {
    this.refreshIntervalMs.set(timerInterval);
    this.timerSubscription.unsubscribe();
    this.timerSubscription = interval(timerInterval).pipe(
      takeUntil(this.unsubscribe$),
      tap(() => this.refreshing.set(true)),
      delay(600),
    ).subscribe(() => {
      this.refresh$.next();
      this.refreshCycle.update(cycle => cycle + 1);
    });
  }

  private stopTimer(): void {
    this.refreshIntervalMs.set(0);
    this.timerSubscription.unsubscribe();
  }

  manualRefresh(): void {
    this.refreshing.set(true);
    this.refresh$.next();
  }

  deleteShow() {
    const dialog = this.dialog.open(YesNoDialogComponent, {
      data: {
        title: `Do you want to delete the Show "${this.show()?.name}"?`,
        text: `This will delete the Show and all the related Races.`,
        optionYes: "Yes, Delete",
        optionNo: "No, Cancel",
      },
    });
    dialog.afterClosed().subscribe(result => {
      if (result) {
        this.showService.deleteShow(this.show()?.id as string).subscribe({
          next: () => {
            this.snackBar.open(`Show was deleted`, "OK", { panelClass: "success", duration: 250 });
            this.router.navigate(["../"]);
          },
          error: (error) => {
            this.snackBar.open(`Show could not be deleted: ${JSON.stringify(error)}`, "OK", {
              duration: 10000, panelClass: "error",
            });
          },
        });
      }
    });
  }

  mergeTopWaitingForOpponentRaces(race: Race) {
    const race1: Race = race;
    const otherRaceWaitingForOpponent: Race | undefined = this.races().find((otherRace: Race) => race.id !== otherRace.id && otherRace.raceState === RaceState.WAITING_FOR_OPPONENT);
    if (race && otherRaceWaitingForOpponent) {
      const person1 = race.person1 || race.person2;
      const song1Id = race.song1Id || race.song2Id;
      const person2 = otherRaceWaitingForOpponent.person1 || otherRaceWaitingForOpponent.person2;
      const song2Id = otherRaceWaitingForOpponent.song1Id || otherRaceWaitingForOpponent.song2Id;
      combineLatest([
        this.raceService.updateRace({
          ...race1,
          person1,
          song1Id,
          person2,
          song2Id,
          raceState: RaceState.LISTED,
        }),
        this.raceService.updateRace({
          ...otherRaceWaitingForOpponent,
          raceState: RaceState.CANCELED,
          bikeWon: BikeWon.NOT_RACED,
        }),
      ]).subscribe({
        next: () => {
          this.snackBar.open(`Races where merged successfully`, "OK", { panelClass: "success", duration: 250 });
          this.loadRaces();
        },
        error: (error) => {
          this.snackBar.open(`Races could not be merged: ${JSON.stringify(error)}`, "OK", {
            duration: 10000, panelClass: "error",
          });
        },
      });
    }
  }

  moveRaceUp(race: Race, upOrDown: string): void {
    this.raceService
      .moveRaceUpOrDown({ ...race } as Race, upOrDown)
      .subscribe({
        next: () => {
          this.snackBar.open(`Moved Race "${upOrDown}"`, "OK", { panelClass: "success", duration: 250 });
          this.loadRaces();
        },
        error: (error) => {
          this.snackBar.open(`Error Moving Race "${upOrDown}": ${JSON.stringify(error)}`, "OK", {
            duration: 10000, panelClass: "error",
          });
        },
      });
  }

  isRaceLastWaitingToRace(race: Race): boolean {
    return (this.lastRaceWaitingToRaceId() === race.id);
  }

  isRaceFirstWaitingToRace(race: Race) {
    return (this.firstRaceWaitingToRaceId() === race.id);
  }

  /**
   * Starts the countdown like the state machine's own button does: the backend
   * moves race (WAITING_TO_RACE) and show (RACE) together, so the state machine
   * shows the countdown.
   */
  startRace(race: Race): void {
    this.raceService.transition(race.id as string, "countdown").subscribe({
      next: () => {
        this.snackBar.open(`Race started`, "OK", { panelClass: "success", duration: 250 });
        this.loadRaces();
      },
      error: (error) => {
        this.snackBar.open(`Race could not be started: ${JSON.stringify(error)}`, "OK", {
          duration: 10000, panelClass: "error",
        });
      },
    });
  }

  repairOrder() {
    this.raceService.repairOrder(this.show()?.id || "").subscribe({
      next: () => {
        this.snackBar.open(`Race Order Repaired"`, "OK", { panelClass: "success", duration: 250 });
        this.loadRaces();
      },
      error: (error) => {
        this.snackBar.open(`Race Order could not be repaired: ${JSON.stringify(error)}`, "OK", {
          duration: 10000, panelClass: "error",
        });
      },
    });
  }
}
