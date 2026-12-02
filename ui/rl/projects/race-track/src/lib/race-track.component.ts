import { ChangeDetectionStrategy, Component, Input } from "@angular/core";
import { RaceState } from "projects/backend-api/src/lib/race.service";

export interface BikeData {
  pulsecount: number;
  progressInMm: number;
  progressInPercent: number;
  averageSpeedInKmh: number;
  timeInSeconds: number;
}

@Component({
    selector: 'lib-race-track',
    templateUrl: 'race-track.component.html',
    styleUrls: ['race-track.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class RaceTrackComponent {

  @Input()
  raceState: RaceState = RaceState.RACING;

  @Input()
  bike1: BikeData | null = {
    pulsecount: 0,
    progressInMm: 0,
    averageSpeedInKmh: 0,
    progressInPercent: 0,
    timeInSeconds: 0
  };

  @Input()
  bike2: BikeData | null = {
    pulsecount: 0,
    progressInMm: 0,
    averageSpeedInKmh: 0,
    progressInPercent: 0,
    timeInSeconds: 0
  }
}
