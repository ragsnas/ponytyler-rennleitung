import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { of, throwError } from 'rxjs';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Race, RaceService } from 'projects/backend-api/src/lib/race.service';
import { EncoreSongService } from 'projects/backend-api/src/lib/encore-song.service';
import { Origin, Song } from 'projects/backend-api/src/lib/song.service';
import { BikeWon } from 'projects/backend-api/src/lib/bike-won';

import { ShowsComponent } from './shows.component';

describe('ShowsComponent', () => {
  let component: ShowsComponent;
  let fixture: ComponentFixture<ShowsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [ShowsComponent],
      imports: [ReactiveFormsModule],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ShowsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('downloadSetlist', () => {
    const song = (artist: string, name: string): Song => ({
      artist, name, deleted: false, selectable: true, origin: Origin.FROM_FILE_SYNC,
    });

    let linkClick: jasmine.Spy;
    let blob: Blob | undefined;

    beforeEach(() => {
      blob = undefined;
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date(2026, 10, 12, 23, 12, 23));
      spyOn(URL, 'createObjectURL').and.callFake((b: Blob | MediaSource) => {
        blob = b as Blob;
        return 'blob:setlist';
      });
      spyOn(URL, 'revokeObjectURL');
      linkClick = spyOn(HTMLAnchorElement.prototype, 'click');
    });

    afterEach(() => jasmine.clock().uninstall());

    it('downloads the winner songs of the show as headerless csv named after show and time', async () => {
      const races: Race[] = [
        { showId: '7', person1: 'A', person2: 'B', orderNumber: '1', bikeWon: BikeWon.BOTH, song1: song('A1', 'S1'), song2: song('A2', 'S2') },
        { showId: '7', person1: 'C', person2: 'D', orderNumber: '2', bikeWon: BikeWon.WHITE, song1: song('A3', 'S3'), song2: song('A4', 'S4') },
      ];
      const raceService = TestBed.inject(RaceService);
      const getRaces = spyOn(raceService, 'getAllRacesForShow').and.returnValue(of(races));
      const getEncoreSongs = spyOn(TestBed.inject(EncoreSongService), 'getEncoreSongsForShow')
        .and.returnValue(of([{ showId: '7', order: 0, song: song('E1', 'T1') }, { showId: '7', order: 1, song: song('E2', 'T2') }]));

      component.downloadSetlist({ id: '7', name: 'Pony Tyler at Atlon Hamburg', date: new Date() });

      expect(getRaces).toHaveBeenCalledWith('7');
      expect(getEncoreSongs).toHaveBeenCalledWith('7');
      const clickedLink = linkClick.calls.mostRecent().object as HTMLAnchorElement;
      expect(clickedLink.download).toBe('pony_tyler_at_atlon_hamburg_2026-11-12_23-12-23.csv');
      expect(clickedLink.href).toBe('blob:setlist');
      expect(blob?.type).toContain('text/csv');
      expect(await blob?.text()).toBe('A1 - S1\nA2 - S2\nA4 - S4\nE1 - T1\nE2 - T2\n');
    });

    it('shows an error and downloads nothing when loading the encore songs fails', () => {
      spyOn(TestBed.inject(RaceService), 'getAllRacesForShow').and.returnValue(of([]));
      spyOn(TestBed.inject(EncoreSongService), 'getEncoreSongsForShow').and.returnValue(throwError(() => new Error('boom')));
      const open = spyOn(TestBed.inject(MatSnackBar), 'open');

      component.downloadSetlist({ id: '7', name: 'Show', date: new Date() });

      expect(open).toHaveBeenCalled();
      expect(linkClick).not.toHaveBeenCalled();
    });

    it('shows an error and downloads nothing when loading the races fails', () => {
      const raceService = TestBed.inject(RaceService);
      spyOn(raceService, 'getAllRacesForShow').and.returnValue(throwError(() => new Error('boom')));
      spyOn(TestBed.inject(EncoreSongService), 'getEncoreSongsForShow').and.returnValue(of([]));
      const open = spyOn(TestBed.inject(MatSnackBar), 'open');

      component.downloadSetlist({ id: '7', name: 'Show', date: new Date() });

      expect(open).toHaveBeenCalled();
      expect(linkClick).not.toHaveBeenCalled();
    });
  });
});
