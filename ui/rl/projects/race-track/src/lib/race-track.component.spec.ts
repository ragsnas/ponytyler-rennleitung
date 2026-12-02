import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RaceTrackComponent } from './race-track.component';

describe('RaceTrackComponent', () => {
  let component: RaceTrackComponent;
  let fixture: ComponentFixture<RaceTrackComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [RaceTrackComponent],
      imports: [ReactiveFormsModule],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    })
    .compileComponents();

    fixture = TestBed.createComponent(RaceTrackComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the distance in meters: 124960 mm are 124.96 m of the 250 m', () => {
    fixture.componentRef.setInput('bike1', {
      pulsecount: 1136, progressInMm: 124960, progressInPercent: 49.98, averageSpeedInKmh: 45, timeInSeconds: 10,
    });
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('124.96 m von 250m');
  });
});
