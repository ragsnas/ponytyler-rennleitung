import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Show } from './show.service';
import { Song } from './song.service';
import { environment } from 'src/environments/environment';

export interface Race {
  id?: string;
  createdAt?: Date | string;
  showId: string;
  person1: string;
  song1Id?: string;
  song1?: Song;
  person2: string;
  song2Id?: string;
  song2?: Song;
  orderNumber: string;
  raceState?: RaceState;
  raceStartedAt?: Date | string;
  raceFinishedAt?: Date | string;
  bikeWon: number;
}

export enum RaceState {
  WAITING_FOR_OPPONENT = "WAITING_FOR_OPPONENT",
  CANCELED = "CANCELED",
  LISTED = "LISTED",
  WAITING_TO_RACE = "WAITING_TO_RACE",
  RACING = "RACING",
  RACED = "RACED",
  ERROR = "ERROR",
  VIDEO_PLAYING = "VIDEO_PLAYING",
  DONE = "DONE"
}

/**
 * A race that has been raced: `RACED` until the operator has played the video
 * (lyrics) and checked it off (video-done), then `DONE`. Both carry the result in `bikeWon`.
 */
export function isRaceFinished(race: Pick<Race, 'raceState'>): boolean {
  return race.raceState === RaceState.RACED || race.raceState === RaceState.DONE;
}

/** What the operator can do with the current race; the backend decides whether it fits the race's state. */
export type RaceAction = 'countdown' | 'start' | 'finish' | 'stop' | 'skip' | 'lyrics' | 'video-done';

/** The race and its show as they are after an action. */
export interface RaceTransitionResult {
  race: Race;
  show: Show;
}

@Injectable({
  providedIn: 'root',
})
export class RaceService {
  constructor(private http: HttpClient) {}

  getRacesForShow(showId: string, raced: boolean = false): Observable<Race[]> {
    return this.http.get<Race[]>(
      environment.apiUrl + 'api/race/for-show/' + showId + (raced ? '?raced=true' : '')
    );
  }

  getAllRacesForShow(showId: string): Observable<Race[]> {
    return this.http.get<Race[]>(
      `${environment.apiUrl}api/race/for-show/${showId}/all`
    );
  }

  createRace(race: Race) {
    return this.http.post( environment.apiUrl +  'api/race', {
      showId: race.showId,
      person1: race.person1,
      song1Id: race.song1?.id,
      person2: race.person2,
      song2Id: race.song2?.id,
      raceState: race.raceState,
    });
  }

  /** Moves the race and its show together, atomically; rejects with 409 if the action does not fit the race's state. */
  transition(raceId: string, action: RaceAction): Observable<RaceTransitionResult> {
    return this.http.post<RaceTransitionResult>(`${environment.apiUrl}api/race/${raceId}/transition`, { action });
  }

  updateRace(race: Race) {
    return this.http.patch(`${environment.apiUrl}api/race/${race.id}`, {
      ...race,
    });
  }

  repairOrder(showId: string) {
    return this.http.patch(`${environment.apiUrl}api/show/repair-races-for/${showId}`, {});
  }

  moveRaceUpOrDown(race: Race, upOrDown: string) {
    return this.http.patch(`${environment.apiUrl}api/race/${race.id}/${upOrDown}`, {
      ...race,
    });
  }

  getRace(raceId: string | undefined): Observable<Race> {
    return this.http.get<Race>(
      environment.apiUrl + `api/race/${raceId}/with-songs`
    );
  }

  getUpcommingRace() {
    return this.http.get<Race>(
      environment.apiUrl + `api/race/upcoming-race-with-songs`
    );
  }

  getUpcommingRaces() {
    return this.http.get<Race[]>(
      environment.apiUrl + `api/race/upcoming-races-with-songs`
    );
  }

  averageRacesPerHour() {
    return this.http.get<number>(
      environment.apiUrl + `api/race/average-races-per-hour`
    );
  }

  getCurrentRace(showId: string) {
    return this.http.get<Race>(
      environment.apiUrl + `api/race/current/${showId}`
    );
  }
}
