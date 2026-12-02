import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, discardPeriodicTasks, tick } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import {
  SystemUpdateService,
  UpdateStatus,
  UploadEvent,
} from '../../../backend-api/src/lib/system-update.service';
import { SystemUpdateComponent } from './system-update.component';

describe('SystemUpdateComponent', () => {
  let component: SystemUpdateComponent;
  let fixture: ComponentFixture<SystemUpdateComponent>;
  let service: jasmine.SpyObj<SystemUpdateService>;
  let upload$: Subject<UploadEvent>;

  const zip = new File(['zip'], 'update.zip', { type: 'application/zip' });
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  const select = (file: File) =>
    component.onFileSelected({ target: { files: [file] } } as unknown as Event);

  const finishUpload = () => {
    upload$.next({ type: 'progress', percent: 100 });
    upload$.next({ type: 'done', result: { state: 'pending' } });
    upload$.complete();
  };

  beforeEach(async () => {
    upload$ = new Subject<UploadEvent>();
    service = jasmine.createSpyObj('SystemUpdateService', ['upload', 'getStatus']);
    service.upload.and.returnValue(upload$.asObservable());
    service.getStatus.and.returnValue(of({ state: 'pending', log: '' } as UpdateStatus));

    await TestBed.configureTestingModule({
      imports: [CommonModule],
      declarations: [SystemUpdateComponent],
      providers: [{ provide: SystemUpdateService, useValue: service }],
    }).compileComponents();

    fixture = TestBed.createComponent(SystemUpdateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('has the page title "Update"', () => {
    expect((fixture.nativeElement as HTMLElement).querySelector('h2')?.textContent).toBe('Update');
  });

  it('cannot upload before a file is chosen', () => {
    component.upload();

    expect(service.upload).not.toHaveBeenCalled();
    expect(component.canUpload).toBeFalse();
  });

  it('refuses files that are not a .zip', () => {
    select(new File(['x'], 'update.tar'));
    fixture.detectChanges();

    expect(component.canUpload).toBeFalse();
    expect(text()).toContain('.zip');
  });

  it('accepts a .zip file', () => {
    select(zip);

    expect(component.canUpload).toBeTrue();
    expect(component.file).toBe(zip);
  });

  it('uploads the chosen file and shows the progress', () => {
    select(zip);
    component.upload();
    upload$.next({ type: 'progress', percent: 40 });
    fixture.detectChanges();

    expect(service.upload).toHaveBeenCalledWith(zip);
    expect(component.state).toBe('uploading');
    expect(component.progress).toBe(40);
    expect(component.canUpload).toBeFalse();
  });

  it('waits for the installation after the upload and keeps polling the status', fakeAsync(() => {
    select(zip);
    component.upload();
    finishUpload();
    tick(0);
    tick(3000);
    fixture.detectChanges();

    expect(component.state).toBe('installing');
    expect(service.getStatus.calls.count()).toBeGreaterThanOrEqual(2);
    expect(text()).toContain('restart');
    discardPeriodicTasks();
  }));

  it('notes that the Pi is restarting while the backend is unreachable', fakeAsync(() => {
    service.getStatus.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    select(zip);
    component.upload();
    finishUpload();
    tick(0);

    expect(component.state).toBe('installing');
    expect(component.backendOffline).toBeTrue();
    discardPeriodicTasks();
  }));

  it('is done when the status reports the update as installed', fakeAsync(() => {
    service.getStatus.and.returnValue(of({ state: 'installed', log: 'all good' }));
    select(zip);
    component.upload();
    finishUpload();
    tick(0);
    fixture.detectChanges();

    expect(component.state).toBe('done');
    expect(text()).toContain('installed');
    tick(10000); // polling has stopped
    expect(service.getStatus.calls.count()).toBe(1);
  }));

  it('shows the log when the installation failed', fakeAsync(() => {
    service.getStatus.and.returnValue(of({ state: 'failed', log: 'docker load failed' }));
    select(zip);
    component.upload();
    finishUpload();
    tick(0);
    fixture.detectChanges();

    expect(component.state).toBe('failed');
    expect(text()).toContain('docker load failed');
  }));

  it('shows the server message when the upload is rejected', () => {
    select(zip);
    component.upload();
    upload$.error(
      new HttpErrorResponse({ status: 400, error: { message: 'Invalid update zip: images-arm64.tar is missing.' } }),
    );
    fixture.detectChanges();

    expect(component.state).toBe('error');
    expect(text()).toContain('images-arm64.tar is missing');
    expect(component.canUpload).toBeTrue();
  });

  it('stops polling when destroyed', fakeAsync(() => {
    select(zip);
    component.upload();
    finishUpload();
    tick(0);
    component.ngOnDestroy();
    const calls = service.getStatus.calls.count();

    tick(10000);

    expect(service.getStatus.calls.count()).toBe(calls);
  }));
});
