import { Component, EventEmitter, inject, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { ModalService } from '../core/services';

@Component({
  selector: 'app-modal',
  template: `
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-[1px]"
      (click)="cerrarAlFondo && cerrar.emit()"
    >
      <div
        class="bg-white rounded-2xl shadow-2xl w-full max-h-[94vh] flex flex-col overflow-hidden border border-slate-200"
        [class]="ancho"
        (click)="$event.stopPropagation()"
      >
        <div class="flex items-center justify-between gap-3 px-5 py-3.5 bg-slate-900 text-white shrink-0">
          <h2 class="text-xl font-bold truncate">{{ titulo }}</h2>
          @if (mostrarCerrar) {
            <button
              type="button"
              class="min-h-12 min-w-12 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xl font-bold flex items-center justify-center"
              (click)="cerrar.emit()"
              aria-label="Cerrar"
            >
              ✕
            </button>
          }
        </div>
        <div class="p-4 sm:p-5 overflow-y-auto flex-1 min-h-0">
          <ng-content />
        </div>
      </div>
    </div>
  `,
})
export class ModalComponent implements OnInit, OnDestroy {
  private modals = inject(ModalService);
  @Input() titulo = '';
  @Input() ancho = 'max-w-lg';
  @Input() cerrarAlFondo = true;
  @Input() mostrarCerrar = true;
  @Output() cerrar = new EventEmitter<void>();

  ngOnInit() {
    this.modals.abrir();
  }
  ngOnDestroy() {
    this.modals.cerrar();
  }
}
