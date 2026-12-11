import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './services';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (auth.usuario()) return true;
  return inject(Router).createUrlTree(['/login']);
};

export const adminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (auth.esAdmin()) return true;
  return inject(Router).createUrlTree(['/pos']);
};
