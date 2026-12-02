import { HttpClient, HttpEventType } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, filter, map } from 'rxjs';
import { environment } from 'src/environments/environment';

export type UpdateState = 'idle' | 'pending' | 'installed' | 'failed';

export interface UpdateResult {
  state: 'pending';
  version?: string;
}

export interface UpdateStatus {
  state: UpdateState;
  /** Last lines of the install log written on the Pi. */
  log: string;
}

export type UploadEvent =
  | { type: 'progress'; percent: number }
  | { type: 'done'; result: UpdateResult };

@Injectable({
  providedIn: 'root',
})
export class SystemUpdateService {
  constructor(private http: HttpClient) {}

  upload(file: File): Observable<UploadEvent> {
    const body = new FormData();
    body.append('file', file, file.name);

    return this.http
      .post<UpdateResult>(`${environment.apiUrl}api/system-update/upload`, body, {
        reportProgress: true,
        observe: 'events',
      })
      .pipe(
        map((event): UploadEvent | null => {
          if (event.type === HttpEventType.UploadProgress) {
            return { type: 'progress', percent: event.total ? Math.round((100 * event.loaded) / event.total) : 0 };
          }
          if (event.type === HttpEventType.Response) {
            return { type: 'done', result: event.body as UpdateResult };
          }
          return null;
        }),
        filter((event): event is UploadEvent => event !== null),
      );
  }

  getStatus(): Observable<UpdateStatus> {
    return this.http.get<UpdateStatus>(`${environment.apiUrl}api/system-update/status`);
  }
}
