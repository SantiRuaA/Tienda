import { Component, inject } from '@angular/core';
import { ToastService } from '../core/services';

@Component({
  selector: 'app-toasts',
  template: `
    <div class="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-md pointer-events-none no-print">
      @for (t of toast.toasts(); track t.id) {
        <div
          class="pointer-events-auto rounded-xl px-4 py-3 shadow-xl border-2 text-base font-bold flex items-center justify-between gap-3"
          [class]="clase(t.tipo)"
          (click)="toast.cerrar(t.id)"
        >
          <span>{{ t.texto }}</span>
          <span class="opacity-70 text-sm">✕</span>
        </div>
      }
    </div>
  `,
})
export class ToastsComponent {
  toast = inject(ToastService);

  clase(tipo: string): string {
    switch (tipo) {
      case 'ok': return 'bg-emerald-700 text-white border-emerald-900';
      case 'error': return 'bg-red-700 text-white border-red-900';
      case 'warn': return 'bg-amber-400 text-slate-950 border-amber-600';
      default: return 'bg-slate-800 text-white border-slate-950';
    }
  }
}
