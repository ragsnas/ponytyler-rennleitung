import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnDestroy } from '@angular/core';
import { Subscription, catchError, map, of, switchMap, timer } from 'rxjs';
import { SystemUpdateService } from '../../../backend-api/src/lib/system-update.service';

const POLL_INTERVAL_MS = 3000;

export type UpdatePageState = 'idle' | 'uploading' | 'installing' | 'done' | 'failed' | 'error';

@Component({
  selector: 'lib-system-update',
  templateUrl: './system-update.component.html',
  styleUrls: ['./system-update.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class SystemUpdateComponent implements OnDestroy {
  file: File | null = null;
  selectionError: string | null = null;
  state: UpdatePageState = 'idle';
  progress = 0;
  /** True while the backend does not answer, i.e. the Pi is rebooting. */
  backendOffline = false;
  errorMessage = '';
  log = '';

  private subscription?: Subscription;

  constructor(private readonly systemUpdateService: SystemUpdateService) {}

  get canUpload(): boolean {
    return this.file !== null && (this.state === 'idle' || this.state === 'error');
  }

  onFileSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    if (file && !/\.zip$/i.test(file.name)) {
      this.file = null;
      this.selectionError = 'Please choose a .zip file.';
      return;
    }
    this.file = file;
    this.selectionError = null;
  }

  upload(): void {
    if (!this.file || !this.canUpload) {
      return;
    }
    this.state = 'uploading';
    this.progress = 0;
    this.errorMessage = '';
    this.subscription?.unsubscribe();
    this.subscription = this.systemUpdateService.upload(this.file).subscribe({
      next: (event) => {
        if (event.type === 'progress') {
          this.progress = event.percent;
        } else {
          this.waitForInstallation();
        }
      },
      error: (error: unknown) => {
        this.state = 'error';
        this.errorMessage = SystemUpdateComponent.messageOf(error);
      },
    });
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** The Pi reboots and installs; poll until the backend reports a result. */
  private waitForInstallation(): void {
    this.state = 'installing';
    this.backendOffline = false;
    this.subscription?.unsubscribe();
    this.subscription = timer(0, POLL_INTERVAL_MS)
      .pipe(
        switchMap(() =>
          this.systemUpdateService.getStatus().pipe(
            map((status) => ({ status })),
            catchError(() => of({ status: null })),
          ),
        ),
      )
      .subscribe(({ status }) => {
        this.backendOffline = status === null;
        if (status === null) {
          return;
        }
        this.log = status.log;
        if (status.state === 'installed' || status.state === 'failed') {
          this.state = status.state === 'installed' ? 'done' : 'failed';
          this.subscription?.unsubscribe();
        }
      });
  }

  private static messageOf(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return 'The Pi could not be reached.';
      }
      return error.error?.message ?? error.message;
    }
    return 'Upload failed.';
  }
}
