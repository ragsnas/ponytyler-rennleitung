/** One pulse of the sensor per 11 cm the bike travels. */
export const METERS_PER_PULSE = 0.11;
export const FULL_RACE_DISTANCE_M = 250;
export const MIN_SPEED_KMH = 50;
export const MAX_SPEED_KMH = 80;

/** A speed between 50 and 80 km/h; `random` returns a number in [0, 1]. */
export function randomSpeedKmh(random: () => number = Math.random): number {
  return MIN_SPEED_KMH + random() * (MAX_SPEED_KMH - MIN_SPEED_KMH);
}

/** A bike that pedals with a new random speed (50 to 80 km/h) for every step of the simulation. */
export class SimulatedBike {
  private distanceM = 0;

  /** Pulses counted so far; the distance below one pulse is kept, not lost. */
  get pulsecount(): number {
    return Math.floor(this.distanceM / METERS_PER_PULSE);
  }

  advance(elapsedMs: number, random: () => number = Math.random): void {
    this.distanceM += (randomSpeedKmh(random) / 3.6) * (elapsedMs / 1000);
  }
}
