import { Race } from 'projects/backend-api/src/lib/race.service';
import { Origin, Song } from 'projects/backend-api/src/lib/song.service';
import { BikeWon } from 'projects/backend-api/src/lib/bike-won';
import { buildSetlistCsv, setlistFileName } from './setlist-csv';

function song(artist: string, name: string): Song {
  return { artist, name, deleted: false, selectable: true, origin: Origin.FROM_FILE_SYNC };
}

function race(bikeWon: number, song1?: Song, song2?: Song): Race {
  return { showId: '1', person1: 'A', person2: 'B', orderNumber: '1', bikeWon, song1, song2 };
}

describe('buildSetlistCsv', () => {
  const a = song('Artist A', 'Song A');
  const b = song('Artist B', 'Song B');

  it('lists the song of the black bike (song 1) when it won', () => {
    expect(buildSetlistCsv([race(BikeWon.BLACK, a, b)])).toBe('Artist A - Song A\n');
  });

  it('lists the song of the white bike (song 2) when it won', () => {
    expect(buildSetlistCsv([race(BikeWon.WHITE, a, b)])).toBe('Artist B - Song B\n');
  });

  it('lists both songs when both bikes won', () => {
    expect(buildSetlistCsv([race(BikeWon.BOTH, a, b)])).toBe('Artist A - Song A\nArtist B - Song B\n');
  });

  it('skips races that were not raced', () => {
    expect(buildSetlistCsv([race(BikeWon.NOT_RACED, a, b)])).toBe('');
  });

  it('keeps the order of the races and has no header', () => {
    const csv = buildSetlistCsv([race(BikeWon.WHITE, a, b), race(BikeWon.BLACK, song('X', 'Y'), b)]);
    expect(csv).toBe('Artist B - Song B\nX - Y\n');
  });

  it('skips a winning side without a song', () => {
    expect(buildSetlistCsv([race(BikeWon.BOTH, a, undefined)])).toBe('Artist A - Song A\n');
  });

  it('quotes entries containing commas or quotes', () => {
    const csv = buildSetlistCsv([race(BikeWon.BOTH, song('Earth, Wind & Fire', 'September'), song('Band', 'The "Hit"'))]);
    expect(csv).toBe('"Earth, Wind & Fire - September"\n"Band - The ""Hit"""\n');
  });

  it('is empty without races', () => {
    expect(buildSetlistCsv([])).toBe('');
  });
});

describe('setlistFileName', () => {
  it('uses the lower-cased show name with underscores and the timestamp', () => {
    expect(setlistFileName('Pony Tyler at Atlon Hamburg', '2026-11-12_23-12-23')).toBe(
      'pony_tyler_at_atlon_hamburg_2026-11-12_23-12-23',
    );
  });

  it('collapses special characters and trims separators', () => {
    expect(setlistFileName('  Pony & Tyler @ Atlon! ', '2026-11-12_23-12-23')).toBe(
      'pony_tyler_atlon_2026-11-12_23-12-23',
    );
  });
});
