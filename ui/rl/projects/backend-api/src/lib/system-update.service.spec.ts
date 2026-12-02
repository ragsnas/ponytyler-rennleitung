import { HttpEventType } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from 'src/environments/environment';

import { SystemUpdateService, UploadEvent } from './system-update.service';

describe('SystemUpdateService', () => {
  let service: SystemUpdateService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(SystemUpdateService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('uploads the zip as multipart form field "file"', () => {
    const file = new File(['zip'], 'update.zip', { type: 'application/zip' });

    service.upload(file).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}api/system-update/upload`);
    expect(req.request.method).toBe('POST');
    expect(req.request.reportProgress).toBeTrue();
    const body = req.request.body as FormData;
    expect((body.get('file') as File).name).toBe('update.zip');
  });

  it('emits upload progress in percent and then the result', () => {
    const events: UploadEvent[] = [];
    service.upload(new File(['zip'], 'update.zip')).subscribe((event) => events.push(event));

    const req = httpMock.expectOne(`${environment.apiUrl}api/system-update/upload`);
    req.event({ type: HttpEventType.UploadProgress, loaded: 25, total: 100 });
    req.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    req.flush({ state: 'pending', version: '1.2.3' });

    expect(events).toEqual([
      { type: 'progress', percent: 25 },
      { type: 'progress', percent: 100 },
      { type: 'done', result: { state: 'pending', version: '1.2.3' } },
    ]);
  });

  it('fetches the update status', () => {
    const status = { state: 'installed', log: 'ok' };

    service.getStatus().subscribe((result) => expect(result).toEqual(status as never));

    const req = httpMock.expectOne(`${environment.apiUrl}api/system-update/status`);
    expect(req.request.method).toBe('GET');
    req.flush(status);
  });
});
