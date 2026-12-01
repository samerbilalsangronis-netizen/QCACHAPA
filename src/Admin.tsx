import {useState} from 'react';
import {type Catalog} from './data';
import {db,type Business} from './model';
import MenuEditor from './MenuEditor';
import Dashboard from './Dashboard';
import Organizer from './Organizer';
import {staffRoutes,type AdminView} from './staffRoutes';
import ImagePicker from './ImagePicker';
import {saveCatalogImages} from './catalogImages';
import {validDeliveryFee,type CheckoutSettings} from './shop/checkoutModel';
import {configured,weekdays,type OpeningHours} from './shop/hours';

const client = () => db!;
const today = (zone:string) => new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:zone}).format(new Date());


export default function Admin({catalog,user,section}:{catalog:Catalog;user:string;section:AdminView}) {
  return <div key={section} className="admin-view">
    {section !== 'menu' && <h1 className="staff-section-title">{staffRoutes[section].label}</h1>}
    {section === 'reports' && <Dashboard timezone={catalog.business.timezone}/>}
    {section === 'menu' && <MenuEditor catalog={catalog}/>}
    {section === 'organizer' && <Organizer user={user} timezone={catalog.business.timezone}/>}
    {section === 'settings' && <Settings catalog={catalog}/>}
  </div>;
}

function useSave(refresh:()=>Promise<void>) {
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  async function save(action:()=>PromiseLike<{error:{message:string}|null}>,after?:()=>void) {
    setBusy(true);
    setMessage('');
    try {
      const {error} = await action();
      if (error) throw new Error(error.message);
      after?.();
      await refresh();
      setMessage('Cambios guardados.');
    } catch (cause) {setMessage((cause as Error).message);}
    finally {setBusy(false);}
  }
  return {message,busy,save};
}

function Settings({catalog}:{catalog:Catalog}) {
  const {business} = catalog;
  const {message,busy,save} = useSave(catalog.refresh);
  const [validation,setValidation] = useState<{field:string;message:string}|null>(null);
  const fields:[keyof Business,string,string?][] = [
    ['name','Nombre comercial'],['slogan','Eslogan'],['address','Dirección'],['whatsapp','WhatsApp','tel'],
  ];
  return <form className="panel business-settings" key={JSON.stringify(business)} onSubmit={event => {
    event.preventDefault();
    setValidation(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = Object.fromEntries(fields.map(([field]) => [field,data.get(field) || null]));
    const numeric = (field:string) => data.get(field) ? Number(data.get(field)) : null;
    let checkout:CheckoutSettings|undefined;
    if (business.checkout) {
      const deliveryEnabled = data.get('delivery_enabled')==='on';
      const deliveryFee = numeric('delivery_fee');
      const latitude = numeric('delivery_latitude');
      const longitude = numeric('delivery_longitude');
      if (deliveryEnabled && !validDeliveryFee(deliveryFee)) {
        setValidation({field:'delivery_fee',message:'Ingresa un costo mayor que cero para habilitar el delivery.'});
        form.querySelector<HTMLInputElement>('[name="delivery_fee"]')?.focus();
        return;
      }
      if ((latitude===null)!==(longitude===null)) {
        const field = latitude===null ? 'delivery_latitude' : 'delivery_longitude';
        setValidation({field,message:'Completa la latitud y la longitud del local.'});
        form.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
        return;
      }
      checkout = {
        delivery_enabled:deliveryEnabled,delivery_fee:deliveryFee ?? 0,
        schedule_enabled:data.get('schedule_enabled')==='on',terminal_enabled:data.get('terminal_enabled')==='on',
        latitude,longitude,ves_rate:numeric('ves_rate'),
        transfer_instructions:String(data.get('transfer_instructions') ?? '').trim(),
        binance_instructions:String(data.get('binance_instructions') ?? '').trim(),
      };
    }
    const openingHours = business.opening_hours === undefined ? undefined : readHours(data);
    if (openingHours === null) {
      setValidation({field:'opening_hours',message:'La hora de apertura y la de cierre de un día no pueden ser iguales.'});
      return;
    }
    void save(() => saveCatalogImages(client(), data, ['logo_url','hero_url'], images =>
      client().from('business').update({...payload,...images,...(checkout && {checkout}),...(openingHours && {opening_hours:openingHours}),hours:data.get('hours') || null,
        accepting_orders:data.get('accepting_orders') === 'on'}).eq('id',true).select('id').single()));
  }}>
    <fieldset disabled={busy}>
      <section className="business-setting-group" aria-labelledby="business-identity-title">
        <h2 id="business-identity-title">Negocio</h2>
        <div className="form-grid">{fields.map(([key,label,type]) => <label key={key}>{label}
          <input name={key} type={type ?? 'text'} required={key === 'name' || key === 'slogan'} defaultValue={String(business[key] ?? '')}/>
        </label>)}</div>
        <div className="business-images">
          <ImagePicker name="logo_url" label="Logo del negocio" current={business.logo_url} fallback="/logo-qcachapas.webp"/>
          <ImagePicker name="hero_url" label="Foto de portada" current={business.hero_url} fallback="/cachapa-portada-movil.webp"/>
        </div>
      </section>
      <section className="business-setting-group" aria-labelledby="business-hours-title">
        <h2 id="business-hours-title">Pedidos y horario</h2>
        {business.opening_hours !== undefined && <HoursEditor initial={business.opening_hours}/>}
        {validation?.field === 'opening_hours' && <p className="notice" role="alert">{validation.message}</p>}
        <label>Texto de horario (opcional)<input name="hours" defaultValue={business.hours ?? ''} placeholder="Se genera con el horario semanal si lo dejas vacío"/></label>
        <label className="check"><input name="accepting_orders" type="checkbox" defaultChecked={business.accepting_orders}/> Aceptar pedidos en línea</label>
        {business.checkout && <label className="check"><input name="schedule_enabled" type="checkbox" defaultChecked={business.checkout.schedule_enabled}/> Aceptar pedidos programados</label>}
      </section>
      <section className="business-setting-group" aria-labelledby="business-delivery-title">
        <h2 id="business-delivery-title">Delivery</h2>
        {business.checkout ? <>
          <label className="check"><input name="delivery_enabled" type="checkbox" defaultChecked={business.checkout.delivery_enabled}/> Ofrecer delivery</label>
          <div className="form-grid">
            <label>Costo de delivery (USD)<input name="delivery_fee" type="number" min="0" max="9999.99" step=".01" inputMode="decimal"
              defaultValue={business.checkout.delivery_fee || ''} aria-invalid={validation?.field==='delivery_fee'} aria-describedby="delivery-fee-help"/></label>
          </div>
          <p className="muted" id="delivery-fee-help">La tarifa se cobra una vez por pedido con delivery.</p>
          <div className="form-grid">
            <label>Latitud del local (opcional)<input name="delivery_latitude" type="number" min="-90" max="90" step="any" defaultValue={business.checkout.latitude ?? ''} aria-invalid={validation?.field==='delivery_latitude'}/></label>
            <label>Longitud del local (opcional)<input name="delivery_longitude" type="number" min="-180" max="180" step="any" defaultValue={business.checkout.longitude ?? ''} aria-invalid={validation?.field==='delivery_longitude'}/></label>
          </div>
          {validation && <p className="notice" role="alert">{validation.message}</p>}
        </> : !catalog.loading && !catalog.error && <p className="notice">Para configurar delivery, aplica la migración <code>202611280001_web_checkout.sql</code> en Supabase.</p>}
      </section>
      {business.checkout && <section className="business-setting-group" aria-labelledby="business-payments-title">
        <h2 id="business-payments-title">Formas de pago</h2>
        <label>Bolívares por USD (opcional)<input name="ves_rate" type="number" min=".0001" max="100000000" step=".0001" defaultValue={business.checkout.ves_rate ?? ''}/></label>
        <label className="check"><input name="terminal_enabled" type="checkbox" defaultChecked={business.checkout.terminal_enabled}/> Ofrecer punto de venta en el local</label>
        <p className="muted">Los datos de pago se muestran al cliente. Completa solo los métodos que aceptas.</p>
        <label>Instrucciones de pago móvil o transferencia<textarea name="transfer_instructions" maxLength={500} defaultValue={business.checkout.transfer_instructions ?? ''}/></label>
        <label>Instrucciones de Binance Pay<textarea name="binance_instructions" maxLength={500} defaultValue={business.checkout.binance_instructions ?? ''}/></label>
      </section>}
      <button>{busy ? 'Guardando…' : 'Guardar configuración'}</button>
    </fieldset>
    {message && <p className="notice" role="status">{message}</p>}
  </form>;
}

// Returns the weekly hours from the form, or null when a day opens and closes at the same time.
function readHours(data:FormData):OpeningHours|null {
  const hours:OpeningHours = weekdays.map((_,dow) => data.get('day_'+dow) === 'on'
    ? {open:String(data.get('open_'+dow) || ''),close:String(data.get('close_'+dow) || '')} : null);
  if (hours.some(day => day && (!day.open || !day.close || day.open === day.close))) return null;
  return hours;
}

function HoursEditor({initial}:{initial:OpeningHours}) {
  const [days,setDays] = useState<OpeningHours>(() => configured(initial) ? initial : weekdays.map(() => ({open:'07:00',close:'22:00'})));
  const order = [1,2,3,4,5,6,0];
  const update = (dow:number,day:OpeningHours[number]) => setDays(days.map((item,index) => index === dow ? day : item));
  return <fieldset className="hours-editor">
    <legend>Horario semanal</legend>
    <p className="muted">La tienda muestra «Abierto» o «Cerrado» según este horario. Si cierras después de medianoche, pon la hora de cierre del día siguiente (por ejemplo, de 18:00 a 02:00).{!configured(initial) && ' Todavía no está guardado: hasta entonces la tienda acepta pedidos a cualquier hora.'}</p>
    {order.map(dow => {
      const day = days[dow];
      return <div className="hours-row" key={dow}>
        <label className="check"><input type="checkbox" name={'day_'+dow} checked={Boolean(day)}
          onChange={event => update(dow,event.target.checked ? {open:'07:00',close:'22:00'} : null)}/> {weekdays[dow]}</label>
        {day ? <>
          <label>Abre<input type="time" name={'open_'+dow} required value={day.open} onChange={event => update(dow,{...day,open:event.target.value})}/></label>
          <label>Cierra<input type="time" name={'close_'+dow} required value={day.close} onChange={event => update(dow,{...day,close:event.target.value})}/></label>
        </> : <span className="muted">Cerrado</span>}
      </div>;
    })}
    <button type="button" className="secondary" onClick={() => setDays(days.map(() => days[1] ?? days.find(Boolean) ?? null))}>Copiar el horario del lunes a todos los días</button>
  </fieldset>;
}
