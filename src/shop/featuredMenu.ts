import type {Product} from '../model';
import {catalogPhoto} from './catalogPhotos';

type DishName = {name:string; aliases?:readonly string[]};

const lomo = {name:'Lomo de res',aliases:['Lomo a la plancha','Lomo']};
const cachapa = {name:'Cachapa con queso',aliases:['Cachapa de queso']};

const menuDishes:readonly (DishName & {photo:string})[] = [
  {...lomo,photo:'/plato-lomo.webp'},
  {name:'Pollo guisado',photo:'/plato-pollo.webp'},
  {name:'Pabellón criollo',photo:'/plato-pabellon.webp'},
  {name:'Pescado frito',photo:'/plato-pescado.webp'},
  {...cachapa,photo:'/plato-queso.webp'},
  {name:'Cachapa con queso y chicharrón',photo:'/plato-chicharron.webp'},
  {name:'Cachapa con queso y carne mechada',photo:'/plato-mechada.webp'},
];

const legacyPhotos = new Set([
  '/almuerzo-pabellon.webp','/almuerzo-pollo.webp','/almuerzo-asado.webp',
  '/almuerzo-pescado.webp','/cachapa.webp','/cachapa-portada.webp','/cachapa-portada-movil.webp',
]);

function normalize(name:string) {
  return name.trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[’']/g,'').toLocaleLowerCase('es');
}

export function menuPhoto(product:Product) {
  if (product.image_url && !legacyPhotos.has(product.image_url)) return product.image_url;
  const name = normalize(product.name);
  const dish = menuDishes.find(item => [item.name,...(item.aliases ?? [])].some(label => normalize(label) === name));
  return dish?.photo ?? catalogPhoto(name) ?? product.image_url;
}
