import type {OptionGroup,ProductOption} from './productOptions';

export const optionLimit = 30;
export const groupLimit = 8;

// Returns the first problem that place_order_core or the table constraint would reject.
export function optionsProblem(options:readonly ProductOption[], groups:readonly OptionGroup[]) {
  if (options.some(option => !option.label.trim())) return 'Escribe un nombre para cada opción.';
  for (const group of groups) {
    const members = options.filter(option => option.group === group.id).length;
    if (!group.label.trim()) return 'Escribe un nombre para cada grupo.';
    if (!Number.isInteger(group.min) || !Number.isInteger(group.max) || group.min < 0 || group.max < 1 || group.min > group.max) {
      return 'Revisa el mínimo y el máximo de «'+group.label.trim()+'».';
    }
    if (members < Math.max(group.min,1)) return 'Añade al menos '+Math.max(group.min,1)+' opción(es) al grupo «'+group.label.trim()+'».';
  }
  return '';
}

export default function ProductOptionsEditor({options,groups,onChange,onGroups}:{
  options:ProductOption[]; groups:OptionGroup[];
  onChange:(options:ProductOption[])=>void; onGroups:(groups:OptionGroup[])=>void;
}) {
  const update = (id:string,change:Partial<ProductOption>) => onChange(options.map(item => item.id === id ? {...item,...change} : item));
  const updateGroup = (id:string,change:Partial<OptionGroup>) => onGroups(groups.map(item => item.id === id ? {...item,...change} : item));
  const removeGroup = (id:string) => {
    onGroups(groups.filter(group => group.id !== id));
    onChange(options.map(option => option.group === id ? {id:option.id,label:option.label,kind:option.kind,price:option.price} : option));
  };
  return <fieldset className="product-options-editor">
    <legend>Opciones del producto</legend>
    <p className="muted">Usa grupos para pedir elecciones, por ejemplo «Elige tu queso» con mínimo 1 y máximo 1, o «Adicionales» con máximo 3.</p>
    {groups.map((group,index) => <div className="product-option-editor-row option-group-row" key={group.id}>
      <label>Grupo {index+1}<input value={group.label} maxLength={60} required placeholder="Ej. Elige tu queso"
        onChange={e => updateGroup(group.id,{label:e.target.value})}/></label>
      <label>Mínimo<input type="number" min={0} max={30} step={1} required value={Number.isNaN(group.min) ? '' : group.min}
        onChange={e => updateGroup(group.id,{min:e.target.valueAsNumber})}/></label>
      <label>Máximo<input type="number" min={1} max={30} step={1} required value={Number.isNaN(group.max) ? '' : group.max}
        onChange={e => updateGroup(group.id,{max:e.target.valueAsNumber})}/></label>
      <button type="button" className="text-button" onClick={() => removeGroup(group.id)}>Quitar grupo {index+1}</button>
    </div>)}
    <button type="button" className="secondary" disabled={groups.length >= groupLimit}
      onClick={() => onGroups([...groups,{id:crypto.randomUUID(),label:'',min:0,max:1}])}>Añadir grupo</button>
    {options.map((item,index) => <div className="product-option-editor-row" key={item.id}>
      <label>Nombre de la opción {index+1}<input value={item.label} maxLength={70} required
        onChange={e => update(item.id,{label:e.target.value})}/></label>
      {groups.length > 0 && <label>Grupo<select value={item.group ?? ''} onChange={e => {
        const group = e.target.value;
        const {group:_previous,...rest} = item;
        onChange(options.map(option => option.id === item.id ? (group ? {...rest,group,kind:'extra'} : rest) : option));
      }}>
        <option value="">Sin grupo</option>
        {groups.map((group,position) => <option key={group.id} value={group.id}>{group.label.trim() || 'Grupo '+(position+1)}</option>)}
      </select></label>}
      {!item.group && <label>Tipo<select value={item.kind} onChange={e => {
        const kind = e.target.value === 'remove' ? 'remove' : 'extra';
        update(item.id,{kind,price:kind === 'remove' ? 0 : item.price});
      }}>
        <option value="extra">Adicional</option><option value="remove">Ingrediente para retirar</option>
      </select></label>}
      {item.kind === 'extra' && <label>Recargo en USD<input type="number" min={0} max={9999.99} step=".01" required
        value={Number.isNaN(item.price) ? '' : item.price} onChange={e => update(item.id,{price:e.target.valueAsNumber})}/></label>}
      <button type="button" className="text-button" onClick={() => onChange(options.filter(option => option.id !== item.id))}>Quitar opción {index+1}</button>
    </div>)}
    <button type="button" className="secondary" disabled={options.length >= optionLimit}
      onClick={() => onChange([...options,{id:crypto.randomUUID(),label:'',kind:'extra',price:0,...(groups.length ? {group:groups[groups.length-1].id} : {})}])}>Añadir opción</button>
  </fieldset>;
}
