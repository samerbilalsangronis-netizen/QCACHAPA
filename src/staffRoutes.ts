import type {Role} from './model';

export const staffRoutes = {
  till:{label:'Caja',path:'/personal/caja/',panel:'cashier'},
  kitchen:{label:'Cocina',path:'/personal/cocina/',panel:'kitchen'},
  menu:{label:'Menú',path:'/personal/menu/',panel:'admin'},
  reports:{label:'Reportes',path:'/personal/reportes/',panel:'admin'},
  organizer:{label:'Organizador',path:'/personal/organizador/',panel:'admin'},
  settings:{label:'Ajustes',path:'/personal/ajustes/',panel:'admin'},
  // Kept only for accounts with the waiter role; the counter handles tables.
  tables:{label:'Mesas',path:'/personal/mesas/',panel:'waiter'},
} as const;

export type StaffRoute = keyof typeof staffRoutes;
export type AdminView = 'menu'|'reports'|'settings'|'organizer';

const allowed:Record<Role,readonly StaffRoute[]> = {
  admin:['till','kitchen','menu','reports','organizer','settings'],
  cashier:['till'],
  kitchen:['kitchen'],
  waiter:['tables'],
};

// Unknown or retired paths (such as /personal/pedidos/) open the role's first section.
export function staffRoute(role:Role, pathname:string): StaffRoute {
  const path = pathname.replace(/\/+$/, '')+'/';
  return allowed[role].find(route => staffRoutes[route].path === path) ?? allowed[role][0];
}

export function staffNavigation(role:Role) {
  return allowed[role];
}

export function isAdminView(route:StaffRoute): route is AdminView {
  return staffRoutes[route].panel === 'admin';
}
