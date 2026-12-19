import { Routes } from '@angular/router';
import { authGuard } from './auth/auth.guard';
import { adminGuard } from './admin/admin.guard';
import { unsavedLayoutGuard } from '@hedgerow/web-planner-data-access';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'today' },
  {
    path: 'login',
    loadComponent: () => import('./auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'forgot-password',
    loadComponent: () => import('./auth/forgot-password.page').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'reset-password',
    loadComponent: () => import('./auth/reset-password.page').then((m) => m.ResetPasswordPage),
  },
  {
    path: 'plants',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-catalog-feature').then((m) => m.PlantListPage),
  },
  {
    path: 'plants/:id',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-catalog-feature').then((m) => m.PlantDetailPage),
  },
  {
    path: 'favorites',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-catalog-feature').then((m) => m.FavoritesListPage),
  },
  {
    path: 'account',
    canActivate: [authGuard],
    loadComponent: () => import('./auth/account.page').then((m) => m.AccountPage),
  },
  {
    path: 'today',
    canActivate: [authGuard],
    loadComponent: () => import('./today/today.page').then((m) => m.TodayPage),
  },
  {
    path: 'gardens',
    canActivate: [authGuard],
    loadComponent: () => import('./gardens/garden-list.page').then((m) => m.GardenListPage),
  },
  {
    path: 'gardens/:id/reminders',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./gardens/garden-reminders.page').then((m) => m.GardenRemindersPage),
  },
  {
    path: 'gardens/:id/calendar',
    canActivate: [authGuard],
    loadComponent: () => import('./gardens/garden-calendar.page').then((m) => m.GardenCalendarPage),
  },
  {
    path: 'gardens/:id/harvests',
    canActivate: [authGuard],
    loadComponent: () => import('./gardens/garden-harvests.page').then((m) => m.GardenHarvestsPage),
  },
  {
    path: 'gardens/:id/plantings',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./gardens/garden-plantings.page').then((m) => m.GardenPlantingsPage),
  },
  {
    path: 'gardens/:id/layout/beds/:bedId',
    canActivate: [authGuard],
    canDeactivate: [unsavedLayoutGuard],
    loadComponent: () => import('./gardens/garden-bed-view.page').then((m) => m.GardenBedViewPage),
  },
  {
    path: 'gardens/:id/layout',
    canActivate: [authGuard],
    canDeactivate: [unsavedLayoutGuard],
    loadComponent: () => import('./gardens/garden-layout.page').then((m) => m.GardenLayoutPage),
  },
  {
    path: 'gardens/:id/transplants',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./gardens/garden-transplants.page').then((m) => m.GardenTransplantsPage),
  },
  {
    path: 'gardens/:id/welcome',
    canActivate: [authGuard],
    loadComponent: () => import('./gardens/garden-welcome.page').then((m) => m.GardenWelcomePage),
  },
  {
    path: 'gardens/:id/configure',
    canActivate: [authGuard],
    loadComponent: () => import('./gardens/garden-detail.page').then((m) => m.GardenDetailPage),
  },
  {
    path: 'admin/pipeline',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('./admin/pipeline.page').then((m) => m.PipelinePage),
  },
  {
    path: 'gardens/:id',
    pathMatch: 'full',
    redirectTo: ({ params }) => `/gardens/${params['id']}/layout`,
  },
];
