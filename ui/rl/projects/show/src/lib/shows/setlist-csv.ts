import { BikeWon } from 'projects/backend-api/src/lib/bike-won';
import { EncoreSong } from 'projects/backend-api/src/lib/encore-song.service';
import { Race } from 'projects/backend-api/src/lib/race.service';
import { Song } from 'projects/backend-api/src/lib/song.service';

function songEntry(song: Song | undefined): string[] {
  return song ? [`${song.artist} - ${song.name}`] : [];
}

function winnerSongs(race: Race): string[] {
  const blackWon = race.bikeWon === BikeWon.BLACK || race.bikeWon === BikeWon.BOTH;
  const whiteWon = race.bikeWon === BikeWon.WHITE || race.bikeWon === BikeWon.BOTH;
  return [...(blackWon ? songEntry(race.song1) : []), ...(whiteWon ? songEntry(race.song2) : [])];
}

function escapeCsvField(field: string): string {
  return /[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field;
}

/**
 * One line "Artist - Title" per winning song (both songs if both bikes won), in race order,
 * followed by the encore songs in their order. Without a header.
 */
export function buildSetlistCsv(races: Race[], encoreSongs: EncoreSong[] = []): string {
  return [...races.flatMap(winnerSongs), ...encoreSongs.flatMap((encoreSong) => songEntry(encoreSong.song))]
    .map((entry) => `${escapeCsvField(entry)}\n`)
    .join('');
}

/** `<show name as snake_case>_<timestamp>`, without file extension. */
export function setlistFileName(showName: string, timestamp: string): string {
  const slug = showName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug ? `${slug}_${timestamp}` : timestamp;
}
