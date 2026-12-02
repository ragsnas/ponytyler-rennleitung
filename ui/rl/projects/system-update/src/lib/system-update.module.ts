import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SystemUpdateComponent } from './system-update.component';

const routes: Routes = [{ path: '', component: SystemUpdateComponent }];

@NgModule({
  declarations: [SystemUpdateComponent],
  imports: [CommonModule, RouterModule.forChild(routes)],
  exports: [SystemUpdateComponent],
})
export class SystemUpdateModule {}
