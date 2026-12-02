import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { MatSelectChange } from '@angular/material/select';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import { MatTableModule } from '@angular/material/table';
import { MatButtonModule } from '@angular/material/button';
import { Subject, of, throwError } from 'rxjs';

import { ShowDashboardComponent } from './show-dashboard.component';
import { ShowService, ShowState } from 'projects/backend-api/src/lib/show.service';
import { Race, RaceService, RaceState, RaceTransitionResult } from 'projects/backend-api/src/lib/race.service';
import { StatisticsService } from 'projects/backend-api/src/lib/statistics.service';
import { EncoreSong, EncoreSongService, EncoreState } from 'projects/backend-api/src/lib/encore-song.service';
import { Origin } from 'projects/backend-api/src/lib/song.service';
import { BikeWon } from 'projects/backend-api/src/lib/bike-won';
import { LiveUpdatesService, RaceStateChange, ShowStateChange } from 'projects/mqtt-broker/src/lib/live-updates.service';

describe('ShowDashboardComponent', () => {
  let component: ShowDashboardComponent;
  let fixture: ComponentFixture<ShowDashboardComponent>;
  let showService: jasmine.SpyObj<ShowService>;
  let raceService: jasmine.SpyObj<RaceService>;
  let encoreSongService: jasmine.SpyObj<EncoreSongService>;
  let raceChanged$: Subject<RaceStateChange>;
  let showChanged$: Subject<ShowStateChange>;

  beforeEach(async () => {
    raceChanged$ = new Subject<RaceStateChange>();
    showChanged$ = new Subject<ShowStateChange>();
    localStorage.removeItem('pontyTyperRefreshTimerInterval');
    showService = jasmine.createSpyObj('ShowService', ['getShow', 'deleteShow', 'updateShow']);
    showService.getShow.and.returnValue(of({ id: 'show-1', name: 'Test Show', date: new Date(), duration: 60 }));
    showService.updateShow.and.returnValue(of({ id: 'show-1', name: 'Test Show', date: new Date(), duration: 60 }));

    raceService = jasmine.createSpyObj('RaceService', ['getAllRacesForShow', 'updateRace', 'transition']);
    raceService.getAllRacesForShow.and.returnValue(of([]));
    raceService.updateRace.and.returnValue(of({}));
    raceService.transition.and.returnValue(of({} as RaceTransitionResult));

    const statisticsService = jasmine.createSpyObj('StatisticsService', ['isListFull']);
    statisticsService.isListFull.and.returnValue(of(false));

    encoreSongService = jasmine.createSpyObj('EncoreSongService', ['getEncoreSongsForShow', 'markEncoreSongPlayed', 'deleteEncoreSong']);
    encoreSongService.getEncoreSongsForShow.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      declarations: [ShowDashboardComponent],
      imports: [CommonModule, MatTableModule, MatButtonModule],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: ShowService, useValue: showService },
        { provide: RaceService, useValue: raceService },
        { provide: StatisticsService, useValue: statisticsService },
        { provide: EncoreSongService, useValue: encoreSongService },
        { provide: LiveUpdatesService, useValue: { raceChanged$: raceChanged$.asObservable(), showChanged$: showChanged$.asObservable() } },
        { provide: MatSnackBar, useValue: jasmine.createSpyObj('MatSnackBar', ['open']) },
        { provide: MatDialog, useValue: jasmine.createSpyObj('MatDialog', ['open']) },
        { provide: Router, useValue: jasmine.createSpyObj('Router', ['navigate']) },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ showId: 'show-1' }) },
            paramMap: of(convertToParamMap({ showId: 'show-1' })),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ShowDashboardComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('has no lastUpdated timestamp before the first load completes', () => {
    expect(component.lastUpdated()).toBeUndefined();
  });

  it('sets lastUpdated once the initial load completes', () => {
    fixture.detectChanges();

    expect(component.lastUpdated()).toBeInstanceOf(Date);
  });

  it('shows the lastUpdated time in the template', () => {
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.last-updated')?.textContent).toContain('Last updated');
  });

  it('reloads the races and refreshes lastUpdated when manualRefresh is called', () => {
    fixture.detectChanges();
    raceService.getAllRacesForShow.calls.reset();

    component.manualRefresh();

    expect(raceService.getAllRacesForShow).toHaveBeenCalledTimes(1);
    expect(component.lastUpdated()).toBeInstanceOf(Date);
  });

  it('marks refreshing as true while a manual refresh is in flight and false once it completes', () => {
    const racesSubject = new Subject<[]>();
    raceService.getAllRacesForShow.and.returnValue(racesSubject.asObservable() as never);
    fixture.detectChanges();

    component.manualRefresh();
    expect(component.refreshing()).toBe(true);

    racesSubject.next([]);
    racesSubject.complete();
    expect(component.refreshing()).toBe(false);
  });

  describe('live updates', () => {
    it('reloads at once when a race changes state, without waiting for the timer', () => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.calls.reset();

      raceChanged$.next({ raceId: '5', state: RaceState.RACING });

      expect(raceService.getAllRacesForShow).toHaveBeenCalledTimes(1);
      expect(showService.getShow).toHaveBeenCalledTimes(2);
      expect(component.refreshing()).toBe(false);
    });

    it('reloads at once when the show changes state', () => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.calls.reset();

      showChanged$.next({ showId: 'show-1', state: ShowState.RACE });

      expect(raceService.getAllRacesForShow).toHaveBeenCalledTimes(1);
    });

    it('shows what the reload brought', () => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.and.returnValue(of([
        { id: 'r1', showId: 'show-1', orderNumber: 0, raceState: RaceState.RACED, bikeWon: 1 } as unknown as Race,
      ]));

      raceChanged$.next({ raceId: 'r1', state: RaceState.RACED });

      expect(component.finishedRaces().map((race) => race.id)).toEqual(['r1']);
    });

    it('keeps listening after a reload failed', () => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.and.returnValue(throwError(() => ({ status: 500 })));
      raceChanged$.next({ raceId: '5', state: RaceState.RACING });
      raceService.getAllRacesForShow.calls.reset();
      raceService.getAllRacesForShow.and.returnValue(of([]));

      raceChanged$.next({ raceId: '5', state: RaceState.RACED });

      expect(raceService.getAllRacesForShow).toHaveBeenCalledTimes(1);
    });

    it('stops listening when the page is left', () => {
      fixture.detectChanges();
      fixture.destroy();
      raceService.getAllRacesForShow.calls.reset();

      raceChanged$.next({ raceId: '5', state: RaceState.RACING });
      showChanged$.next({ showId: 'show-1', state: ShowState.RACE });

      expect(raceService.getAllRacesForShow).not.toHaveBeenCalled();
    });
  });

  describe('when loading the data fails', () => {
    const racesOk: Race[] = [
      { id: 'race-1', showId: 'show-1', person1: 'A', person2: 'B', orderNumber: '0', bikeWon: 0, raceState: RaceState.LISTED },
    ];

    it('shows an error and re-enables the buttons (refreshing is reset)', () => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.and.returnValue(throwError(() => new Error('boom')));

      component.manualRefresh();

      expect(component.refreshing()).toBe(false);
      expect(TestBed.inject(MatSnackBar).open).toHaveBeenCalledWith(
        jasmine.stringContaining('Error during loading of Data'), 'OK', jasmine.anything());
    });

    it('keeps polling: the next refresh loads again', () => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.and.returnValue(throwError(() => new Error('boom')));
      component.manualRefresh();

      raceService.getAllRacesForShow.and.returnValue(of(racesOk));
      component.manualRefresh();

      expect(component.races().length).toBe(1);
      expect(component.refreshing()).toBe(false);
    });

    it('keeps polling after the initial load failed', () => {
      raceService.getAllRacesForShow.and.returnValue(throwError(() => new Error('boom')));
      fixture.detectChanges();

      raceService.getAllRacesForShow.and.returnValue(of(racesOk));
      component.manualRefresh();

      expect(component.races().length).toBe(1);
    });

    it('keeps polling on the timer', fakeAsync(() => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.and.returnValue(throwError(() => new Error('boom')));
      tick(5000 + 600);

      raceService.getAllRacesForShow.and.returnValue(of(racesOk));
      tick(5000 + 600);

      expect(component.races().length).toBe(1);

      discardPeriodicTasks();
    }));
  });

  it('triggers manualRefresh when the manual refresh button is clicked', () => {
    fixture.detectChanges();
    spyOn(component, 'manualRefresh');

    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[aria-label="Refresh now"]',
    );
    button?.click();

    expect(component.manualRefresh).toHaveBeenCalled();
  });

  it('disables the manual refresh button while refreshing', () => {
    const racesSubject = new Subject<[]>();
    raceService.getAllRacesForShow.and.returnValue(racesSubject.asObservable() as never);
    fixture.detectChanges();

    component.manualRefresh();
    fixture.detectChanges();

    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[aria-label="Refresh now"]',
    );
    expect(button?.disabled).toBe(true);
  });

  it('starts the countdown through the backend, which moves race (WAITING_TO_RACE) and show (RACE) together, as the state machine does', () => {
    fixture.detectChanges();

    const race: Race = { id: 'race-1', showId: 'show-1', person1: 'A', person2: 'B', orderNumber: '0', bikeWon: 0, raceState: RaceState.LISTED };
    component.startRace(race);

    expect(raceService.transition).toHaveBeenCalledOnceWith('race-1', 'countdown');
    expect(raceService.updateRace).not.toHaveBeenCalled();
    expect(showService.updateShow).not.toHaveBeenCalled();
  });

  it('shows an error and does not reload when the race could not be started', () => {
    fixture.detectChanges();
    raceService.getAllRacesForShow.calls.reset();
    raceService.transition.and.returnValue(throwError(() => ({ status: 409 })));

    component.startRace({ id: 'race-1', showId: 'show-1', person1: 'A', person2: 'B', orderNumber: '0', bikeWon: 0, raceState: RaceState.LISTED });

    expect(TestBed.inject(MatSnackBar).open).toHaveBeenCalledWith(
      jasmine.stringContaining('Race could not be started'), 'OK', jasmine.anything());
    expect(raceService.getAllRacesForShow).not.toHaveBeenCalled();
  });

  it('reloads the races once startRace completes', () => {
    fixture.detectChanges();
    raceService.getAllRacesForShow.calls.reset();

    component.startRace({ id: 'race-1', showId: 'show-1', person1: 'A', person2: 'B', orderNumber: '0', bikeWon: 0, raceState: RaceState.LISTED });

    expect(raceService.getAllRacesForShow).toHaveBeenCalledTimes(1);
  });

  it('shows a "Start Race" button for a race that is waiting to be raced', () => {
    raceService.getAllRacesForShow.and.returnValue(of([
      { id: 'race-1', showId: 'show-1', person1: 'A', person2: 'B', orderNumber: '0', bikeWon: 0, raceState: RaceState.LISTED },
    ]));
    fixture.detectChanges();

    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[aria-label="Start Race"]',
    );
    expect(button).toBeTruthy();
  });

  it('calls startRace when the "Start Race" button is clicked', () => {
    raceService.getAllRacesForShow.and.returnValue(of([
      { id: 'race-1', showId: 'show-1', person1: 'A', person2: 'B', orderNumber: '0', bikeWon: 0, raceState: RaceState.LISTED },
    ]));
    fixture.detectChanges();
    spyOn(component, 'startRace');

    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[aria-label="Start Race"]',
    );
    button?.click();

    expect(component.startRace).toHaveBeenCalled();
  });

  it('loads the encore songs for the show', () => {
    fixture.detectChanges();

    expect(encoreSongService.getEncoreSongsForShow).toHaveBeenCalledWith('show-1');
  });

  it('publishes the loaded encore songs on encoreSongs', () => {
    const encoreSongs: EncoreSong[] = [
      { id: 1, showId: 'show-1', order: 0, song: { id: 1, name: 'Song A', artist: 'Artist A', deleted: false, selectable: true, origin: Origin.LEGACY } },
    ];
    encoreSongService.getEncoreSongsForShow.and.returnValue(of(encoreSongs));

    fixture.detectChanges();

    expect(component.encoreSongs()).toEqual(encoreSongs);
  });

  it('renders the loaded encore songs in the template', () => {
    const encoreSongs: EncoreSong[] = [
      { id: 1, showId: 'show-1', order: 0, song: { id: 1, name: 'Song A', artist: 'Artist A', deleted: false, selectable: true, origin: Origin.LEGACY } },
    ];
    encoreSongService.getEncoreSongsForShow.and.returnValue(of(encoreSongs));

    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('Artist A');
    expect(compiled.textContent).toContain('Song A');
  });

  describe('encore songs list', () => {
    const encoreSong = (id: number, state: EncoreState): EncoreSong => ({
      id, showId: 'show-1', order: id - 1, state,
      song: { id, name: `Song ${id}`, artist: `Artist ${id}`, deleted: false, selectable: true, origin: Origin.LEGACY },
    });
    const render = (encoreSongs: EncoreSong[]) => {
      encoreSongService.getEncoreSongsForShow.and.returnValue(of(encoreSongs));
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const button = (el: HTMLElement, rowIndex: number, label: string) =>
      el.querySelectorAll<HTMLElement>('tr.encore-row')[rowIndex].querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    const lightness = (rgb: string) => {
      const [r, g, b] = rgb.match(/\d+/g)!.map(Number);
      return Math.min(r, g, b);
    };

    describe('row colors', () => {
      let el: HTMLElement;

      beforeEach(() => {
        el = render([1, 2, 3].map((id) => encoreSong(id, EncoreState.SELECTED)));
        document.body.appendChild(el);
      });

      afterEach(() => el.remove());

      const rowColor = (index: number) => getComputedStyle(el.querySelectorAll('tr.encore-row')[index].querySelector('td')!).backgroundColor;

      it('alternates the background between odd and even rows', () => {
        expect(rowColor(0)).not.toBe(rowColor(1));
        expect(rowColor(0)).toBe(rowColor(2));
      });

      it('uses light colors', () => {
        [0, 1].forEach((index) => expect(lightness(rowColor(index))).toBeGreaterThanOrEqual(220));
      });
    });

    it('has an enabled play button for a song that was not played yet', () => {
      const el = render([encoreSong(1, EncoreState.SELECTED)]);

      expect(button(el, 0, 'Play Encore Song').disabled).toBeFalse();
    });

    it('has a disabled play button for a played song', () => {
      const el = render([encoreSong(1, EncoreState.PLAYED)]);

      expect(button(el, 0, 'Play Encore Song').disabled).toBeTrue();
    });

    it('marks the song as played and reloads when the play button is clicked', () => {
      encoreSongService.markEncoreSongPlayed.and.returnValue(of(encoreSong(2, EncoreState.PLAYED)));
      const el = render([encoreSong(1, EncoreState.PLAYED), encoreSong(2, EncoreState.SELECTED)]);
      encoreSongService.getEncoreSongsForShow.calls.reset();

      button(el, 1, 'Play Encore Song').click();

      expect(encoreSongService.markEncoreSongPlayed).toHaveBeenCalledOnceWith(2);
      expect(encoreSongService.getEncoreSongsForShow).toHaveBeenCalledWith('show-1');
    });

    it('deletes the song and reloads when the delete button is clicked', () => {
      encoreSongService.deleteEncoreSong.and.returnValue(of(encoreSong(1, EncoreState.SELECTED)));
      const el = render([encoreSong(1, EncoreState.SELECTED), encoreSong(2, EncoreState.SELECTED)]);
      encoreSongService.getEncoreSongsForShow.calls.reset();

      button(el, 0, 'Delete Encore Song').click();

      expect(encoreSongService.deleteEncoreSong).toHaveBeenCalledOnceWith(1);
      expect(encoreSongService.getEncoreSongsForShow).toHaveBeenCalledWith('show-1');
    });

    it('does not allow deleting a played song', () => {
      const el = render([encoreSong(1, EncoreState.PLAYED)]);

      expect(button(el, 0, 'Delete Encore Song').disabled).toBeTrue();
    });

    it('shows an error and does not reload when playing fails', () => {
      encoreSongService.markEncoreSongPlayed.and.returnValue(throwError(() => ({ status: 500 })));
      const el = render([encoreSong(1, EncoreState.SELECTED)]);
      encoreSongService.getEncoreSongsForShow.calls.reset();

      button(el, 0, 'Play Encore Song').click();

      expect(TestBed.inject(MatSnackBar).open).toHaveBeenCalled();
      expect(encoreSongService.getEncoreSongsForShow).not.toHaveBeenCalled();
    });

    it('shows an error and does not reload when deleting fails', () => {
      encoreSongService.deleteEncoreSong.and.returnValue(throwError(() => ({ status: 500 })));
      const el = render([encoreSong(1, EncoreState.SELECTED)]);
      encoreSongService.getEncoreSongsForShow.calls.reset();

      button(el, 0, 'Delete Encore Song').click();

      expect(TestBed.inject(MatSnackBar).open).toHaveBeenCalled();
      expect(encoreSongService.getEncoreSongsForShow).not.toHaveBeenCalled();
    });
  });

  describe('finished races', () => {
    const song = (id: number) => ({ id, name: `Song ${id}`, artist: `Artist ${id}`, deleted: false, selectable: true, origin: Origin.LEGACY });
    const race = (id: string, orderNumber: number, raceState: RaceState, bikeWon: number, song1Id = '1', song2Id = '2'): Race => ({
      id, showId: 'show-1', person1: 'A', person2: 'B', orderNumber: orderNumber as unknown as string,
      raceState, bikeWon, song1Id, song2Id, song1: song(Number(song1Id)), song2: song(Number(song2Id)),
    });
    const render = (races: Race[]) => {
      raceService.getAllRacesForShow.and.returnValue(of(races));
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };
    const cells = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('td.song-column'));

    [RaceState.RACED, RaceState.DONE].forEach((raceState) => {
      describe(`in state ${raceState}`, () => {
        it('shows both bikes as winners when both won (bikeWon 3)', () => {
          const [black, white] = cells(render([race('r1', 0, raceState, BikeWon.BOTH)]));

          expect(black.classList).toContain('winning-bike');
          expect(white.classList).toContain('winning-bike');
          expect(black.querySelector('.bike-has-won')).toBeTruthy();
          expect(white.querySelector('.bike-has-won')).toBeTruthy();
          expect(black.querySelector('.bike-has-lost')).toBeNull();
          expect(white.querySelector('.bike-has-lost')).toBeNull();
        });

        it('shows the black bike as winner and the white bike as loser (bikeWon 1)', () => {
          const [black, white] = cells(render([race('r1', 0, raceState, BikeWon.BLACK)]));

          expect(black.classList).toContain('winning-bike');
          expect(white.classList).toContain('losing-bike');
          expect(white.querySelector('.bike-has-lost')).toBeTruthy();
        });

        it('is styled and marked as a finished race and can be returned', () => {
          const el = render([race('r1', 0, raceState, BikeWon.BOTH)]);

          expect(el.querySelector('tr.race-state-raced')).toBeTruthy();
          expect(el.querySelector('td mat-icon')?.textContent).toContain('done');
          expect(el.querySelector('button[aria-label="Return Race"]')).toBeTruthy();
        });

        it('counts as finished for the already-played check of other races', () => {
          const el = render([
            race('r1', 0, raceState, BikeWon.BLACK, '1', '2'),
            race('r2', 1, RaceState.LISTED, BikeWon.NOT_RACED, '1', '3'),
          ]);

          expect(component.finishedRaces().map((r) => r.id)).toEqual(['r1']);
          const listedRow = Array.from(el.querySelectorAll('tr.race-state-listed'))[0];
          expect(listedRow.querySelector('td.song-column')?.classList).toContain('alreadyPlayed');
        });
      });
    });

    it('lists done races with the raced ones, newest first, between upcoming and canceled races', () => {
      render([
        race('canceled', 4, RaceState.CANCELED, BikeWon.NOT_RACED),
        race('done', 1, RaceState.DONE, BikeWon.BLACK),
        race('listed', 5, RaceState.LISTED, BikeWon.NOT_RACED),
        race('raced', 2, RaceState.RACED, BikeWon.WHITE),
      ]);

      expect(component.races().map((r) => r.id)).toEqual(['listed', 'raced', 'done', 'canceled']);
    });
  });

  describe('link to the Steuerung (state machine)', () => {
    const raceIn = (raceState: RaceState): Race => ({
      id: 'r1', showId: 'show-1', person1: 'A', person2: 'B', orderNumber: '0', bikeWon: 0, raceState,
    });
    const link = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('button[aria-label="Open Steuerung"]');

    [RaceState.WAITING_TO_RACE, RaceState.RACING, RaceState.RACED, RaceState.ERROR, RaceState.VIDEO_PLAYING].forEach((raceState) => {
      it(`is offered for a race that is ${raceState}`, () => {
        raceService.getAllRacesForShow.and.returnValue(of([raceIn(raceState)]));
        fixture.detectChanges();

        expect(link()).toBeTruthy();
        expect(link()?.getAttribute('routerLink')).toBe('/state-machine');
      });
    });

    [RaceState.LISTED, RaceState.WAITING_FOR_OPPONENT, RaceState.CANCELED, RaceState.DONE].forEach((raceState) => {
      it(`is not offered for a race that is ${raceState}`, () => {
        raceService.getAllRacesForShow.and.returnValue(of([raceIn(raceState)]));
        fixture.detectChanges();

        expect(link()).toBeNull();
      });
    });
  });

  describe('refresh countdown bar', () => {
    const fill = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.refresh-countdown-fill');

    afterEach(() => localStorage.removeItem('pontyTyperRefreshTimerInterval'));

    it('is animated by CSS over the refresh interval instead of a timer-driven value', fakeAsync(() => {
      fixture.detectChanges();

      expect(fill()?.style.animationDuration).toBe('5000ms');
      expect((fixture.nativeElement as HTMLElement).querySelector('mat-progress-bar')).toBeNull();

      discardPeriodicTasks();
    }));

    it('restarts the animation with every refresh cycle', fakeAsync(() => {
      fixture.detectChanges();
      const firstBar = fill();

      tick(5000 + 600);
      fixture.detectChanges();

      expect(fill()).not.toBe(firstBar);

      discardPeriodicTasks();
    }));

    it('does not schedule any periodic render work between refreshes', fakeAsync(() => {
      fixture.detectChanges();
      raceService.getAllRacesForShow.calls.reset();

      tick(4000);

      expect(raceService.getAllRacesForShow).not.toHaveBeenCalled();

      discardPeriodicTasks();
    }));

    it('is hidden while the refresh is stopped', fakeAsync(() => {
      fixture.detectChanges();

      component.refreshIntervalChange({ value: 'stop' } as MatSelectChange);
      fixture.detectChanges();

      expect(fill()).toBeNull();

      discardPeriodicTasks();
    }));
  });
});
