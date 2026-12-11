import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-teclado',
  template: `
    <div class="grid grid-cols-3 gap-2.5">
      @for (d of ['1','2','3','4','5','6','7','8','9']; track d) {
        <button
          type="button"
          class="min-h-14 rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-blue-100 border-2 border-slate-300 text-2xl font-bold text-slate-900"
          (click)="digito.emit(d)"
        >
          {{ d }}
        </button>
      }
      @if (mostrarDobleCero) {
        <button
          type="button"
          class="min-h-14 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-slate-300 text-xl font-bold text-slate-700"
          (click)="digito.emit('00')"
        >
          00
        </button>
      } @else {
        <button
          type="button"
          class="min-h-14 rounded-xl bg-amber-100 hover:bg-amber-200 border-2 border-amber-300 text-lg font-bold text-amber-900"
          (click)="limpiar.emit()"
        >
          Limpiar
        </button>
      }
      <button
        type="button"
        class="min-h-14 rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-blue-100 border-2 border-slate-300 text-2xl font-bold text-slate-900"
        (click)="digito.emit('0')"
      >
        0
      </button>
      <button
        type="button"
        class="min-h-14 rounded-xl bg-red-100 hover:bg-red-200 border-2 border-red-300 text-xl font-bold text-red-800"
        (click)="borrar.emit()"
      >
        ⌫
      </button>
    </div>
    @if (mostrarDobleCero) {
      <div class="grid grid-cols-2 gap-2.5 mt-2.5">
        <button
          type="button"
          class="min-h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-base font-bold text-slate-800"
          (click)="digito.emit('000')"
        >
          +000
        </button>
        <button
          type="button"
          class="min-h-12 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-base font-bold text-amber-900"
          (click)="limpiar.emit()"
        >
          Limpiar
        </button>
      </div>
    }
  `,
})
export class TecladoComponent {
  @Input() mostrarDobleCero = false;
  @Output() digito = new EventEmitter<string>();
  @Output() borrar = new EventEmitter<void>();
  @Output() limpiar = new EventEmitter<void>();
}
