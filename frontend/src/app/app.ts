import { Component, inject, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConfigService, ThemeService } from './core/services';
import { ToastsComponent } from './shared/toasts.component';
import { TicketComponent } from './shared/ticket.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastsComponent, TicketComponent],
  template: `
    <div class="no-print h-screen w-screen overflow-hidden flex flex-col">
      <router-outlet />
    </div>
    <app-toasts />
    <app-ticket />
  `,
})
export class App implements OnInit {
  private cfg = inject(ConfigService);
  private _theme = inject(ThemeService);
  ngOnInit() {
    this.cfg.cargar();
  }
}
