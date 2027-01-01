import { Routes } from '@angular/router';
import { adminGuard, authGuard } from '@hedgerow/web-shared-data-access';
import { unsavedLayoutGuard } from '@hedgerow/web-planner-data-access';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'today' },
  {
    path: 'login',
    loadComponent: () => import('@hedgerow/web-account-feature').then((m) => m.LoginPage),
  },
  {
    path: 'forgot-password',
    loadComponent: () => import('@hedgerow/web-account-feature').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'reset-password',
    loadComponent: () => import('@hedgerow/web-account-feature').then((m) => m.ResetPasswordPage),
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
    loadComponent: () => import('@hedgerow/web-account-feature').then((m) => m.AccountPage),
  },
  {
    path: 'today',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-today-feature').then((m) => m.TodayPage),
  },
  {
    path: 'gardens',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-gardens-feature').then((m) => m.GardenListPage),
  },
  {
    path: 'gardens/:id/reminders',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-care-feature').then((m) => m.GardenRemindersPage),
  },
  {
    path: 'gardens/:id/journal',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-journal-feature').then((m) => m.GardenJournalPage),
  },
  {
    path: 'gardens/:id/calendar',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-calendar-feature').then((m) => m.GardenCalendarPage),
  },
  {
    path: 'gardens/:id/harvests',
    canActivate: [authGuard],
    loadComponent: () =>
      import('@hedgerow/web-plantings-feature').then((m) => m.GardenHarvestsPage),
  },
  {
    path: 'gardens/:id/varieties',
    canActivate: [authGuard],
    loadComponent: () =>
      import('@hedgerow/web-plantings-feature').then((m) => m.GardenVarietiesPage),
  },
  {
    path: 'gardens/:id/seeds',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-plantings-feature').then((m) => m.GardenSeedsPage),
  },
  {
    path: 'gardens/:id/plantings',
    canActivate: [authGuard],
    loadComponent: () =>
      import('@hedgerow/web-plantings-feature').then((m) => m.GardenPlantingsPage),
  },
  {
    path: 'gardens/:id/layout/beds/:bedId',
    canActivate: [authGuard],
    canDeactivate: [unsavedLayoutGuard],
    loadComponent: () => import('@hedgerow/web-planner-feature').then((m) => m.GardenBedViewPage),
  },
  {
    path: 'gardens/:id/layout',
    canActivate: [authGuard],
    canDeactivate: [unsavedLayoutGuard],
    loadComponent: () => import('@hedgerow/web-planner-feature').then((m) => m.GardenLayoutPage),
  },
  {
    path: 'gardens/:id/transplants',
    canActivate: [authGuard],
    loadComponent: () =>
      import('@hedgerow/web-plantings-feature').then((m) => m.GardenTransplantsPage),
  },
  {
    path: 'gardens/:id/welcome',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-gardens-feature').then((m) => m.GardenWelcomePage),
  },
  {
    path: 'gardens/:id/configure',
    canActivate: [authGuard],
    loadComponent: () => import('@hedgerow/web-gardens-feature').then((m) => m.GardenDetailPage),
  },
  {
    path: 'admin/pipeline',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('@hedgerow/web-admin-feature').then((m) => m.PipelinePage),
  },
  {
    path: 'gardens/:id',
    pathMatch: 'full',
    redirectTo: ({ params }) => `/gardens/${params['id']}/layout`,
  },
];
