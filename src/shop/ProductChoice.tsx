import {useEffect,useRef,useState,type FormEvent} from 'react';
import {money,type Product} from '../model';
import {configuredPrice,groupRule,missingGroup,selectedOptions,type OptionGroup,type ProductOption} from '../productOptions';
import {menuPhoto} from './featuredMenu';
import QuantityControl from './QuantityControl';
import {flyToCart} from './flyToCart';

export type Choice = {quantity:number;notes:string;option_ids:string[]};

export default function ProductChoice({product,initial,publicChoice=false,format=money,onSave,onClose}:{
  product:Product; initial?:Choice; publicChoice?:boolean; format?:(amount:number)=>string; onSave:(choice:Choice)=>void; onClose:()=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ids,setIds] = useState(() => selectedOptions(product.options,initial?.option_ids).map(option => option.id));
  const [quantity,setQuantity] = useState(initial?.quantity ?? 1);
  const [notes,setNotes] = useState(initial?.notes ?? '');
  const [incomplete,setIncomplete] = useState<string|null>(null);
  const groups = product.option_groups ?? [];
  const missing = missingGroup(groups,product.options,ids);
  const price = configuredPrice(product.price,selectedOptions(product.options,ids));
  const photo = publicChoice && menuPhoto(product);
  const action = initial ? 'Guardar cambios' : 'Agregar al pedido';
  const total = format(price * (quantity || 0));
  const heading = <h2 id="choice-title">{product.name}</h2>;
  const close = <button type="button" className={publicChoice ? 'choice-close' : 'secondary'}
    aria-label="Cerrar opciones" onClick={() => dialog.current?.close()}>×</button>;
  const note = <textarea value={notes} maxLength={300} onChange={event => setNotes(event.target.value)}
    aria-label={publicChoice ? 'Nota para cocina (opcional)' : undefined}
    placeholder={publicChoice ? 'Ej. sin cebolla' : undefined}/>;

  useEffect(() => {dialog.current?.showModal();},[]);

  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return;
    if (missing) {
      setIncomplete(missing.id);
      dialog.current?.querySelector<HTMLElement>('[data-group="'+missing.id+'"]')?.scrollIntoView({block:'center',behavior:'smooth'});
      return;
    }
    onSave({quantity,notes,option_ids:ids});
    if (publicChoice && !initial) flyToCart(dialog.current?.querySelector('.choice-photo') ?? dialog.current?.querySelector('form') ?? null,photo || null);
    dialog.current?.close();
  }

  return <dialog ref={dialog} className={publicChoice ? 'store-dialog product-choice public-choice' : 'store-dialog product-choice'}
    aria-labelledby="choice-title" onClose={() => {
      // Keep the sheet mounted while its exit transition plays.
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) onClose(); else window.setTimeout(onClose,220);
    }} onClick={event=>{if(event.target===event.currentTarget) dialog.current?.close();}}>
    <form onSubmit={submit}>
      {publicChoice && close}
      <div className="choice-content">
        {photo && <div className="choice-media">
          <img className="choice-photo-backdrop" src={photo} alt="" aria-hidden="true"/>
          <img className="choice-photo" src={photo} alt=""/>
        </div>}
        <div className="choice-details">
          {publicChoice ? <header className="choice-intro">
            <div className="choice-title-row">{heading}<strong className="choice-price">{format(product.price)}</strong></div>
            {product.description && <p>{product.description}</p>}
          </header> : <>
            <div className="row store-dialog-heading">{heading}{close}</div>
            {product.description && <p>{product.description}</p>}
          </>}
          {groups.map(group => <OptionGroupChoice key={group.id} group={group} ids={ids} format={format} alert={incomplete === group.id && missing?.id === group.id}
            options={(product.options ?? []).filter(option => option.group === group.id)} onChange={next => {setIds(next);setIncomplete(null);}}/>)}
          {(['extra','remove'] as const).map(kind => {
            const options = (product.options ?? []).filter(option => option.kind === kind && !option.group);
            return options.length > 0 && <fieldset className="choice-group" key={kind}>
              <legend>{kind === 'extra' ? 'Adicionales' : 'Ingredientes para retirar'}</legend>
              {options.map(option => <label className="choice-option" key={option.id}>
                <input type="checkbox" checked={ids.includes(option.id)} onChange={event => {
                  setIds(current => event.target.checked ? [...current,option.id] : current.filter(id => id !== option.id));
                }}/>
                <span>{kind === 'remove' ? 'Sin ' : ''}{option.label}</span>
                {option.price > 0 && <strong>+{format(option.price)}</strong>}
              </label>)}
            </fieldset>;
          })}
          {publicChoice ? <details className="choice-note" open={initial?.notes ? true : undefined}>
            <summary>{notes ? 'Nota para cocina' : 'Añadir nota para cocina'}</summary>{note}
          </details> : <label>Nota para cocina (opcional){note}</label>}
        </div>
      </div>
      <div className="choice-bottom">
        {publicChoice ? <QuantityControl label="Cantidad" quantity={quantity} onChange={setQuantity}/> :
          <label>Cantidad<input type="number" min={1} max={99} value={Number.isNaN(quantity) ? '' : quantity}
            required onChange={event => setQuantity(event.target.valueAsNumber)}/></label>}
        <button>{publicChoice ? <><span>{action}</span><strong>{total}</strong></> : action+' · '+total}</button>
      </div>
    </form>
  </dialog>;
}

function OptionGroupChoice({group,options,ids,alert,format,onChange}:{
  group:OptionGroup; format:(amount:number)=>string; options:ProductOption[]; ids:string[]; alert:boolean; onChange:(ids:string[])=>void;
}) {
  const chosen = options.filter(option => ids.includes(option.id)).map(option => option.id);
  const others = ids.filter(id => !options.some(option => option.id === id));
  const single = group.max === 1;
  const bulk = group.min === 0 && group.max >= options.length && options.length > 2;
  function toggle(id:string) {
    if (single) return onChange([...others,...(chosen.includes(id) && group.min === 0 ? [] : [id])]);
    if (chosen.includes(id)) return onChange([...others,...chosen.filter(item => item !== id)]);
    if (chosen.length >= group.max) return;
    onChange([...others,...chosen,id]);
  }
  return <fieldset className={'choice-group option-chip-group'+(alert ? ' is-incomplete' : '')} data-group={group.id}>
    <legend>
      <span>{group.label}</span>
      <small className={group.min > 0 ? 'is-required' : undefined}>{group.min > 0 ? 'Obligatorio · ' : ''}{groupRule(group)}</small>
    </legend>
    {bulk && <div className="option-bulk">
      <button type="button" onClick={() => onChange([...others,...options.map(option => option.id)])}>Todas</button>
      <button type="button" onClick={() => onChange(others)}>Ninguna</button>
    </div>}
    <div className="option-chips">
      {options.map(option => {
        const active = chosen.includes(option.id);
        return <label className={'option-chip'+(active ? ' is-active' : '')} key={option.id}>
          <input type={single ? 'radio' : 'checkbox'} name={'group-'+group.id} checked={active}
            disabled={!active && !single && chosen.length >= group.max} onChange={() => toggle(option.id)}
            onClick={event => {if (single && active && group.min === 0) {event.preventDefault();toggle(option.id);}}}/>
          <span>{option.label}</span>
          {option.price > 0 && <small>+{format(option.price)}</small>}
        </label>;
      })}
    </div>
    {alert && <p className="option-alert" role="alert">Elige una opción para continuar.</p>}
  </fieldset>;
}
