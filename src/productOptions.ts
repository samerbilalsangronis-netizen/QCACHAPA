export type ProductOption = {id:string;label:string;kind:'extra'|'remove';price:number;group?:string};
export type OptionGroup = {id:string;label:string;min:number;max:number};

export function selectedOptions(options:ProductOption[]|undefined, ids:readonly string[] = []) {
  return (options ?? []).filter(option => ids.includes(option.id));
}

export function optionLabel(option:ProductOption, groups:readonly OptionGroup[] = []) {
  if (option.group) return (groups.find(group => group.id === option.group)?.label ?? 'Opción') + ': ' + option.label;
  return (option.kind === 'remove' ? 'Sin ' : 'Extra: ') + option.label;
}

export function configuredPrice(price:number, options:readonly ProductOption[]) {
  return (Math.round(Number(price)*100) + options.reduce((sum,option) => sum + Math.round(Number(option.price)*100),0))/100;
}

export function groupRule(group:OptionGroup) {
  if (group.min === group.max) return group.min === 1 ? 'Elige 1' : 'Elige '+group.min;
  if (group.min > 0) return 'Elige de '+group.min+' a '+group.max;
  return 'Opcional · hasta '+group.max;
}

// Mirrors the group check in place_order_core so the sheet can explain what is missing.
export function missingGroup(groups:readonly OptionGroup[]|undefined, options:readonly ProductOption[]|undefined, ids:readonly string[]) {
  return (groups ?? []).find(group => {
    const count = (options ?? []).filter(option => option.group === group.id && ids.includes(option.id)).length;
    return count < group.min || count > group.max;
  });
}
