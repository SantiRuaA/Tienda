import { Routes } from '@angular/router';
import { adminGuard, authGuard } from './core/guards';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage) },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'pos' },
      { path: 'pos', loadComponent: () => import('./pages/pos/pos.page').then((m) => m.PosPage) },
      { path: 'inventario', loadComponent: () => import('./pages/inventario/inventario.page').then((m) => m.InventarioPage) },
      { path: 'fiados', loadComponent: () => import('./pages/fiados/fiados.page').then((m) => m.FiadosPage) },
      { path: 'historial', loadComponent: () => import('./pages/historial/historial.page').then((m) => m.HistorialPage) },
      { path: 'turno', loadComponent: () => import('./pages/turno/turno.page').then((m) => m.TurnoPage) },
      { path: 'reportes', canActivate: [adminGuard], loadComponent: () => import('./pages/reportes/reportes.page').then((m) => m.ReportesPage) },
      { path: 'configuracion', canActivate: [adminGuard], loadComponent: () => import('./pages/configuracion/configuracion.page').then((m) => m.ConfiguracionPage) },
    ],
  },
  { path: '**', redirectTo: 'pos' },
];
