import { describe, expect, it } from "bun:test";
import {
  FULL_RACE_DISTANCE_M,
  MAX_SPEED_KMH,
  METERS_PER_PULSE,
  MIN_SPEED_KMH,
  SimulatedBike,
  randomSpeedKmh,
} from "./race-simulation";

const kmhToMs = (kmh: number) => kmh / 3.6;

describe("randomSpeedKmh", () => {
  it("is between 50 and 80 km/h", () => {
    expect(MIN_SPEED_KMH).toBe(50);
    expect(MAX_SPEED_KMH).toBe(80);
    expect(randomSpeedKmh(() => 0)).toBe(50);
    expect(randomSpeedKmh(() => 0.5)).toBe(65);
    expect(randomSpeedKmh(() => 0.999999)).toBeLessThanOrEqual(80);
  });
});

describe("SimulatedBike", () => {
  it("starts without any pulse", () => {
    expect(new SimulatedBike().pulsecount).toBe(0);
  });

  it("makes one pulse per 11 cm", () => {
    expect(METERS_PER_PULSE).toBe(0.11);
    const bike = new SimulatedBike();
    bike.advance(1000, () => 0); // 50 km/h for 1 s = 13.89 m
    expect(bike.pulsecount).toBe(Math.floor(kmhToMs(50) / 0.11)); // 126
    bike.advance(1000, () => 1); // 80 km/h for 1 s = 22.22 m
    expect(bike.pulsecount).toBe(Math.floor((kmhToMs(50) + kmhToMs(80)) / 0.11)); // 328
  });

  it("does not lose the distance that is less than one pulse", () => {
    const bike = new SimulatedBike();
    for (let i = 0; i < 1000; i++) {
      bike.advance(1, () => 0); // 1 ms at 50 km/h = 1.4 cm, a tenth of a pulse
    }
    expect(bike.pulsecount).toBe(Math.floor(kmhToMs(50) / 0.11));
  });

  it("averages between 50 and 80 km/h over a whole race, whatever the random numbers are", () => {
    for (const random of [() => 0, () => 1, () => 0.5, Math.random]) {
      const bike = new SimulatedBike();
      let elapsedMs = 0;
      while (bike.pulsecount * METERS_PER_PULSE < FULL_RACE_DISTANCE_M) {
        bike.advance(500, random);
        elapsedMs += 500;
      }
      const averageKmh = (bike.pulsecount * METERS_PER_PULSE) / (elapsedMs / 1000) * 3.6;
      // pulses only count per full 11 cm, so the average may be one pulse short of the exact speed
      const onePulseInKmh = (METERS_PER_PULSE / (elapsedMs / 1000)) * 3.6;
      expect(averageKmh).toBeGreaterThanOrEqual(50 - onePulseInKmh);
      expect(averageKmh).toBeLessThanOrEqual(80);
    }
  });

  it("needs 11 to 18 seconds for the 250 m", () => {
    const duration = (random: () => number) => {
      const bike = new SimulatedBike();
      let ms = 0;
      while (bike.pulsecount * METERS_PER_PULSE < FULL_RACE_DISTANCE_M) {
        bike.advance(10, random);
        ms += 10;
      }
      return ms / 1000;
    };
    expect(duration(() => 1)).toBeCloseTo(11.25, 0);
    expect(duration(() => 0)).toBeCloseTo(18, 0);
  });
});
