import { ComponentFixture, TestBed, fakeAsync, tick, discardPeriodicTasks } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { Router, RouterModule, provideRouter } from '@angular/router';
import { HttpResponse } from '@angular/common/http';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { BehaviorSubject, of, throwError } from 'rxjs';

import { AppComponent } from './app.component';
import { ShowService } from '../../projects/backend-api/src/lib/show.service';
import { HealthService } from '../../projects/backend-api/src/lib/health.service';
import { LiveUpdatesService } from '../../projects/mqtt-broker/src/lib/live-updates.service';

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;
  let showServiceSpy: jasmine.SpyObj<ShowService>;
  let healthServiceSpy: jasmine.SpyObj<HealthService>;
  let mqttConnected$: BehaviorSubject<boolean>;

  beforeEach(async () => {
    mqttConnected$ = new BehaviorSubject<boolean>(false);
    // no getAllShows on purpose: the page must ask for the current show only
    showServiceSpy = jasmine.createSpyObj('ShowService', ['getCurrentShow']);
    // the backend answers 404 while no show is active
    showServiceSpy.getCurrentShow.and.returnValue(throwError(() => ({ status: 404 })));

    healthServiceSpy = jasmine.createSpyObj('HealthService', ['checkHealth']);
    healthServiceSpy.checkHealth.and.returnValue(of(new HttpResponse<{ status: string }>({ status: 200, body: { status: 'ok' } })));

    await TestBed.configureTestingModule({
      declarations: [AppComponent],
      imports: [CommonModule, RouterModule, MatToolbarModule, MatButtonModule, MatIconModule, MatMenuModule],
      providers: [
        provideRouter([]),
        { provide: ShowService, useValue: showServiceSpy },
        { provide: HealthService, useValue: healthServiceSpy },
        { provide: LiveUpdatesService, useValue: { connected$: mqttConnected$.asObservable() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AppComponent);
  });

  function healthWarningElement(): HTMLElement | null {
    return fixture.nativeElement.querySelector('.backend-health-warning');
  }

  describe('header colors', () => {
    const PINK = 'rgb(255, 20, 147)';
    const WHITE = 'rgb(255, 255, 255)';

    beforeEach(() => {
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    it('has a pink background', () => {
      const toolbar: HTMLElement = fixture.nativeElement.querySelector('mat-toolbar');
      expect(getComputedStyle(toolbar).backgroundColor).toBe(PINK);
    });

    it('has a white title', () => {
      const title: HTMLElement = fixture.nativeElement.querySelector('mat-toolbar h1');
      expect(getComputedStyle(title).color).toBe(WHITE);
    });

    it('has white icons', () => {
      const menuButton: HTMLElement = fixture.nativeElement.querySelector('mat-toolbar .menu-icon');
      expect(getComputedStyle(menuButton).color).toBe(WHITE);
      expect(getComputedStyle(menuButton.querySelector('mat-icon')!).color).toBe(WHITE);
    });
  });

  it('shows no warning while the backend reports healthy', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(healthWarningElement()).toBeNull();

    discardPeriodicTasks();
  }));

  it('shows a warning when the health check does not return 200', fakeAsync(() => {
    healthServiceSpy.checkHealth.and.returnValue(of(new HttpResponse<{ status: string }>({ status: 503, body: { status: 'error' } })));

    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(healthWarningElement()).not.toBeNull();

    discardPeriodicTasks();
  }));

  it('shows a warning when the health check request errors out', fakeAsync(() => {
    healthServiceSpy.checkHealth.and.returnValue(throwError(() => new Error('network error')));

    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(healthWarningElement()).not.toBeNull();

    discardPeriodicTasks();
  }));

  it('clears the warning again once the backend recovers', fakeAsync(() => {
    healthServiceSpy.checkHealth.and.returnValue(of(new HttpResponse<{ status: string }>({ status: 503, body: { status: 'error' } })));
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(healthWarningElement()).not.toBeNull();

    healthServiceSpy.checkHealth.and.returnValue(of(new HttpResponse<{ status: string }>({ status: 200, body: { status: 'ok' } })));
    tick(5000);
    fixture.detectChanges();

    expect(healthWarningElement()).toBeNull();

    discardPeriodicTasks();
  }));

  it('polls the health check every 5 seconds while the live connection is down', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    expect(healthServiceSpy.checkHealth).toHaveBeenCalledTimes(1);

    tick(5000);
    expect(healthServiceSpy.checkHealth).toHaveBeenCalledTimes(2);

    tick(5000);
    expect(healthServiceSpy.checkHealth).toHaveBeenCalledTimes(3);

    discardPeriodicTasks();
  }));

  describe('with a live connection', () => {
    it('does not poll the health check while the live connection is up, and shows no warning', fakeAsync(() => {
      mqttConnected$.next(true);

      fixture.detectChanges();
      tick(5000 * 3);
      fixture.detectChanges();

      expect(healthServiceSpy.checkHealth).not.toHaveBeenCalled();
      expect(healthWarningElement()).toBeNull();

      discardPeriodicTasks();
    }));

    it('starts polling when the live connection is lost, and warns if the backend does not answer', fakeAsync(() => {
      mqttConnected$.next(true);
      fixture.detectChanges();
      tick(5000);
      healthServiceSpy.checkHealth.and.returnValue(throwError(() => new Error('down')));

      mqttConnected$.next(false);
      tick(0);
      fixture.detectChanges();

      expect(healthServiceSpy.checkHealth).toHaveBeenCalledTimes(1);
      expect(healthWarningElement()).not.toBeNull();

      discardPeriodicTasks();
    }));

    it('clears the warning and stops polling as soon as the live connection is back', fakeAsync(() => {
      healthServiceSpy.checkHealth.and.returnValue(throwError(() => new Error('down')));
      fixture.detectChanges();
      tick(0);
      fixture.detectChanges();
      expect(healthWarningElement()).not.toBeNull();

      mqttConnected$.next(true);
      fixture.detectChanges();
      const callsWhenBack = healthServiceSpy.checkHealth.calls.count();
      tick(5000 * 3);
      fixture.detectChanges();

      expect(healthWarningElement()).toBeNull();
      expect(healthServiceSpy.checkHealth.calls.count()).toBe(callsWhenBack);

      discardPeriodicTasks();
    }));
  });

  describe('navigation menu', () => {
    const EXPECTED_ICONS: Record<string, string> = {
      Steuerung: 'settings_remote',
      Shows: 'theaters',
      Songs: 'library_music',
      Views: 'visibility',
      Users: 'group',
      Statistiken: 'bar_chart',
      'MQTT Broker': 'hub',
      Update: 'system_update',
    };

    function openMenu(): HTMLElement[] {
      fixture.detectChanges();
      (fixture.nativeElement.querySelector('.menu-icon') as HTMLElement).click();
      fixture.detectChanges();
      return Array.from(document.querySelectorAll<HTMLElement>('.mat-mdc-menu-panel [mat-menu-item]'));
    }

    const label = (item: HTMLElement): string => item.querySelector('.mat-mdc-menu-item-text')!.textContent!.replace(item.querySelector('mat-icon')?.textContent ?? '', '').trim();

    afterEach(() => document.querySelectorAll('.cdk-overlay-container').forEach((overlay) => (overlay.innerHTML = '')));

    it('offers every page', fakeAsync(() => {
      const items = openMenu();

      expect(items.map(label).sort()).toEqual(Object.keys(EXPECTED_ICONS).sort());

      discardPeriodicTasks();
    }));

    it('shows a fitting icon in front of every menu item', fakeAsync(() => {
      const items = openMenu();

      for (const item of items) {
        const icon = item.querySelector('mat-icon');
        expect(icon?.textContent?.trim()).withContext(label(item)).toBe(EXPECTED_ICONS[label(item)]);
      }

      discardPeriodicTasks();
    }));
  });

  describe('add race button', () => {
    const addRaceButton = (): HTMLButtonElement | null => fixture.nativeElement.querySelector('button[aria-label="Add Show"]');

    it('leads to the race form of the current show', fakeAsync(() => {
      showServiceSpy.getCurrentShow.and.returnValue(of({ id: '7', name: 'Live', date: new Date(), active: true }));

      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      expect(addRaceButton()).not.toBeNull();
      const router = TestBed.inject(Router);
      const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);
      addRaceButton()!.click();
      expect(router.serializeUrl(navigate.calls.mostRecent().args[0] as never)).toBe('/show/7/create-race');
      expect(showServiceSpy.getCurrentShow).toHaveBeenCalledTimes(1);

      discardPeriodicTasks();
    }));

    it('is not offered, and nothing fails, while no show is active', fakeAsync(() => {
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      expect(addRaceButton()).toBeNull();

      discardPeriodicTasks();
    }));
  });
});
