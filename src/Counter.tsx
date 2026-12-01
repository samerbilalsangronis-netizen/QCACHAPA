import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {Store} from './Store';
import {useOnline,type Catalog} from './data';
import {db,labels,money,rpc,time,type Order,type Shift} from './model';
import {bolivares,dateAndTime} from './shop/checkoutModel';
import './counter.css';

const client = () => db!;

type TableOrder = {id:string; number:number; status:string; total:number; paid:boolean};
type Table = {id:string; name:string; active:boolean; occupied:boolean; session:{id:string; orders:TableOrder[]}|null};
type Tab = 'queue'|'new'|'tables'|'history';
type Destination = {kind:'takeaway'} | {kind:'table'; table:string; session:string};

// A short two-tone chime for a new web order (the panel was opened with a user gesture).
function chime() {
  try {
    const audio = new AudioContext();
    [[880,0],[1175,.16]].forEach(([frequency,delay]) => {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(.0001,audio.currentTime+delay);
      gain.gain.exponentialRampToValueAtTime(.25,audio.currentTime+delay+.02);
      gain.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+delay+.35);
      tone.connect(gain).connect(audio.destination);
      tone.start(audio.currentTime+delay);
      tone.stop(audio.currentTime+delay+.4);
    });
  } catch { /* Sound is a convenience; the badge still shows the new order. */ }
}

export default function Counter({catalog,user,admin}:{catalog:Catalog; user:string; admin:boolean}) {
  const {business} = catalog;
  const zone = business.timezone;
  const online = useOnline();
  const [tab,setTab] = useState<Tab>('queue');
  const [orders,setOrders] = useState<Order[]>([]);
  const [paid,setPaid] = useState<Set<string>>(new Set());
  const [shifts,setShifts] = useState<Shift[]>([]);
  const [tables,setTables] = useState<Table[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [destination,setDestination] = useState<Destination|null>(null);
  const [selectedTable,setSelectedTable] = useState('');
  const [receipt,setReceipt] = useState<Order|null>(null);
  const [paper,setPaper] = useState('58');
  const [search,setSearch] = useState('');
  const running = useRef(false);
  const seenWeb = useRef<Set<string>|null>(null);

  const refresh = useCallback(async () => {
    const details = business.checkout ? ',checkout_details' : '';
    const [sales,turns,desks] = await Promise.all([
      client().from('orders').select('id,number,status,source,mode,table_name,table_session_id,notes,created_at,prep_minutes,total,customer,phone'+details+',order_lines(id,name,quantity,notes,price),payments(method,amount)')
        .order('created_at',{ascending:false}).limit(80).overrideTypes<Order[],{merge:false}>(),
      client().from('shifts').select('*').eq('cashier',user).order('opened_at',{ascending:false}).limit(10),
      rpc('table_service_overview',{}).catch(() => null) as Promise<Table[]|null>,
    ]);
    setError((sales.error || turns.error)?.message ?? '');
    if (sales.data) {
      const status = await client().rpc('paid_order_ids',{p_ids:sales.data.map(order => order.id)});
      if (!status.error) setPaid(new Set((status.data as {order_id:string}[]).map(row => row.order_id)));
      setOrders(sales.data);
      const incoming = sales.data.filter(order => order.status === 'received').map(order => order.id);
      if (seenWeb.current && incoming.some(id => !seenWeb.current!.has(id))) chime();
      seenWeb.current = new Set(incoming);
    }
    if (turns.data) setShifts(turns.data);
    if (desks) setTables(desks);
    setLoading(false);
  },[user,business.checkout]);

  useEffect(() => {
    void refresh();
    const channel = client().channel('counter-kitchen')
      .on('postgres_changes',{event:'*',schema:'public',table:'kitchen_tickets'},refresh)
      .subscribe();
    const timer = window.setInterval(() => {if (!document.hidden) void refresh();},6000);
    window.addEventListener('online',refresh);
    return () => {window.clearInterval(timer);window.removeEventListener('online',refresh);void client().removeChannel(channel);};
  },[refresh]);

  async function act(action:()=>Promise<unknown>,success?:string) {
    if (running.current || !online) return;
    running.current = true;
    setBusy(true);
    setNotice('');
    try {await action();await refresh();if (success) setNotice(success);}
    catch (cause) {setNotice((cause as Error).message);}
    finally {running.current = false;setBusy(false);}
  }
  const run = (name:string,args:Record<string,unknown>,success?:string) => act(() => rpc(name,args),success);

  const opened = shifts.find(shift => !shift.closed_at);
  const lastClosed = shifts.find(shift => shift.closed_at);
  const disabled = busy || !online;
  const isPaid = (order:Order) => paid.has(order.id);
  const incoming = orders.filter(order => order.status === 'received');
  const cooking = orders.filter(order => ['confirmed','preparing'].includes(order.status));
  const ready = orders.filter(order => order.status === 'ready');
  // Table orders are charged when the table's account closes.
  const toCharge = orders.filter(order => order.status === 'delivered' && !isPaid(order) && !order.table_session_id);
  const openTables = tables.filter(table => table.session);
  // Tables whose orders are all served and still owe money are ready to pay their bill.
  const tablesToCharge = openTables.filter(item => balance(item) > 0
    && item.session!.orders.every(order => ['delivered','cancelled'].includes(order.status)));
  const table = tables.find(item => item.id === selectedTable);

  async function chooseTable(id:string) {
    await act(async () => {
      const session = tables.find(item => item.id === id)?.session?.id ?? await rpc('open_table_session',{p_table:id});
      if (!session) throw new Error('No se pudo abrir la cuenta de la mesa.');
      setDestination({kind:'table',table:id,session:String(session)});
    });
  }

  const tabs:[Tab,string,number?][] = [
    ['queue','Por atender',incoming.length + ready.length + toCharge.length + tablesToCharge.length],
    ['new','Nuevo pedido'],
    ['tables','Mesas',openTables.length],
    ['history','Historial'],
  ];

  return <section className="counter">
    <div className="section-head counter-head">
      <h1>Caja</h1>
      <ShiftBar opened={opened} lastClosed={lastClosed} zone={zone} disabled={disabled}
        onSubmit={(action,cash) => run('change_shift',{p_action:action,p_cash:cash},action === 'open' ? 'Turno abierto.' : 'Turno cerrado.')}/>
    </div>
    <nav className="counter-tabs" aria-label="Secciones de caja">
      {tabs.map(([key,label,badge]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
        {label}{badge ? <span className={key === 'queue' && incoming.length ? 'is-alert' : undefined}>{badge}</span> : null}
      </button>)}
    </nav>
    {(error || notice) && <p className="notice" role="alert">{error || notice}</p>}
    {!online && <p className="notice" role="status">Sin conexión. Anota los pedidos a mano y regístralos al volver la conexión.</p>}

    {tab === 'queue' && <div className="counter-lanes">
      <Lane title="Nuevos de la web" hint="Revísalos y envíalos a cocina" count={incoming.length} tone="alert" empty="No hay pedidos web por aceptar.">
        {incoming.map(order => <OrderCard key={order.id} order={order} zone={zone}>
          <button disabled={disabled} onClick={() => run('move_order',{p_id:order.id,p_status:'confirmed'},'Pedido #'+order.number+' enviado a cocina.')}>Enviar a cocina</button>
          {admin && <CancelOrder disabled={disabled} onCancel={reason => run('move_order',{p_id:order.id,p_status:'cancelled',p_reason:reason},'Pedido cancelado.')}/>}
        </OrderCard>)}
      </Lane>
      <Lane title="En cocina" hint="Confirmados y en preparación" count={cooking.length} empty="La cocina está libre.">
        {cooking.map(order => <OrderCard key={order.id} order={order} zone={zone} compact/>)}
      </Lane>
      <Lane title="Listos" hint="Para entregar o despachar" count={ready.length} tone="ready" empty="Nada listo por ahora.">
        {ready.map(order => {
          const dispatched = Boolean(order.checkout_details?.dispatched_at);
          return <OrderCard key={order.id} order={order} zone={zone} compact>
            {order.mode === 'delivery' && !dispatched
              ? <button disabled={disabled} onClick={() => run('dispatch_web_order',{p_id:order.id},'Pedido en camino.')}>Marcar en camino</button>
              : <button disabled={disabled} onClick={() => run('move_order',{p_id:order.id,p_status:'delivered'},'Pedido entregado.')}>Entregar</button>}
          </OrderCard>;
        })}
      </Lane>
      <Lane title="Por cobrar" hint="Mesas que van a pagar y pedidos entregados" count={toCharge.length + tablesToCharge.length} empty="Todo cobrado.">
        {tablesToCharge.map(item => <article key={item.id} className="counter-order counter-table-bill">
          <div className="row"><h3>{item.name}</h3><strong>{money(balance(item))}</strong></div>
          <p className="counter-order-meta">Cuenta de mesa · {plural(item.session!.orders.filter(order => order.status === 'delivered' && !order.paid).length,'comanda','comandas')}</p>
          <div className="inline counter-order-actions">
            {opened ? <ChargeForm disabled={disabled} onCharge={method => run('close_table_session',{p_session:item.session!.id,p_method:method},'Cuenta de '+item.name+' cobrada y cerrada.')}/>
              : <p className="muted">Abre el turno para cobrar.</p>}
          </div>
        </article>)}
        {toCharge.map(order => <OrderCard key={order.id} order={order} zone={zone} compact>
          {opened ? <ChargeForm disabled={disabled} suggested={order.checkout_details?.payment}
            onCharge={method => run('record_payment',{p_id:order.id,p_method:method},'Cobro registrado.')}/>
            : <p className="muted">Abre el turno para cobrar.</p>}
        </OrderCard>)}
      </Lane>
    </div>}

    {tab === 'new' && <div className="counter-new">
      <div className="counter-destinations" role="group" aria-label="¿Para dónde es el pedido?">
        <p>¿Para dónde es?</p>
        <button type="button" aria-pressed={destination?.kind === 'takeaway'} onClick={() => setDestination({kind:'takeaway'})}>
          <strong>Para llevar</strong><small>{opened ? 'Retira en el local' : 'Requiere turno abierto'}</small>
        </button>
        {tables.filter(item => item.active).map(item => <button type="button" key={item.id} disabled={disabled}
          aria-pressed={destination?.kind === 'table' && destination.table === item.id} onClick={() => void chooseTable(item.id)}>
          <strong>{item.name}</strong>
          <small>{item.session ? 'Cuenta · '+money(balance(item)) : 'Libre'}</small>
        </button>)}
      </div>
      {!destination ? <p className="empty">Elige «Para llevar» o una mesa para empezar el pedido.</p>
        : destination.kind === 'takeaway' && !opened ? <p className="notice">Abre el turno arriba para registrar pedidos para llevar.</p>
        : online && <Store key={destination.kind === 'table' ? destination.session : 'takeaway'} catalog={catalog}
          source="pos" tableSession={destination.kind === 'table' ? destination.session : undefined}
          onPlaced={() => {setNotice('Pedido enviado a cocina.');setDestination(null);setTab('queue');void refresh();}}/>}
    </div>}

    {tab === 'tables' && <div className="counter-tables">
      {loading ? <p role="status">Cargando mesas…</p> : !tables.length && <p className="empty">Agrega las mesas del local para empezar.</p>}
      <div className="counter-table-grid">
        {tables.map(item => <button type="button" key={item.id} className={item.session ? 'is-open' : ''} aria-pressed={selectedTable === item.id}
          onClick={() => setSelectedTable(item.id)}>
          <strong>{item.name}</strong>
          <span>{item.session ? money(balance(item))+' · '+plural(item.session.orders.filter(order => order.status !== 'cancelled').length,'comanda','comandas') : item.active ? 'Libre' : 'Deshabilitada'}</span>
        </button>)}
      </div>
      {table && <TableAccount table={table} disabled={disabled} canCharge={Boolean(opened)}
        onDeliver={id => run('move_order',{p_id:id,p_status:'delivered'},'Comanda entregada.')}
        onAdd={() => {void chooseTable(table.id);setTab('new');}}
        onClose={method => run('close_table_session',{p_session:table.session!.id,p_method:method},'Cuenta de '+table.name+' cobrada y cerrada.')}/>}
      {admin && <ManageTables tables={tables} disabled={disabled} act={act}/>}
    </div>}

    {tab === 'history' && <div className="counter-history">
      <label>Buscar pedido<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nombre o número…"/></label>
      <div className="counter-history-list">
        {orders.filter(order => {
          const query = search.trim().toLocaleLowerCase('es').replace(/^#/,'');
          return !query || order.customer.toLocaleLowerCase('es').includes(query) || String(order.number).includes(query);
        }).map(order => <OrderCard key={order.id} order={order} zone={zone} compact>
          {isPaid(order) && order.payments && <button className="secondary" onClick={() => setReceipt(order)}>Comprobante</button>}
          {!isPaid(order) && admin && !['delivered','cancelled'].includes(order.status) &&
            <CancelOrder disabled={disabled} onCancel={reason => run('move_order',{p_id:order.id,p_status:'cancelled',p_reason:reason},'Pedido cancelado.')}/>}
        </OrderCard>)}
      </div>
    </div>}

    {receipt && <dialog open className={'panel receipt paper-'+paper}>
      <h2>{business.name}</h2><p>Comprobante de compra · #{receipt.number}</p>
      {receipt.order_lines.map(line => <p key={line.id}>{line.quantity} × {line.name} · {money(Number(line.price)*line.quantity)}</p>)}
      {receipt.checkout_details?.delivery_fee ? <p>Delivery · {money(receipt.checkout_details.delivery_fee)}</p> : null}
      <strong>Total · {money(receipt.total)}</strong><p>Comprobante interno. Sin validez fiscal.</p>
      <div className="inline no-print">
        <label>Formato<select value={paper} onChange={event => setPaper(event.target.value)}><option value="58">58 mm</option><option value="80">80 mm</option></select></label>
        <button onClick={() => window.print()}>Imprimir</button><button className="secondary" onClick={() => setReceipt(null)}>Cerrar</button>
      </div>
    </dialog>}
  </section>;
}

const plural = (count:number,one:string,many:string) => count+' '+(count === 1 ? one : many);

function balance(table:Table) {
  return (table.session?.orders ?? []).filter(order => order.status !== 'cancelled' && !order.paid).reduce((sum,order) => sum + Number(order.total),0);
}

function ShiftBar({opened,lastClosed,zone,disabled,onSubmit}:{
  opened?:Shift; lastClosed?:Shift; zone:string; disabled:boolean; onSubmit:(action:'open'|'close',cash:number)=>void;
}) {
  const [closing,setClosing] = useState(false);
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(opened ? 'close' : 'open',Number(new FormData(event.currentTarget).get('cash')));
    setClosing(false);
  }
  return <div className={'counter-shift'+(opened ? ' is-open' : '')}>
    <span><b>{opened ? 'Turno abierto' : 'Turno cerrado'}</b>
      {opened ? ' · desde '+time(opened.opened_at,zone)+' · fondo '+money(opened.opening_cash)
        : lastClosed ? ' · último cierre: diferencia '+money(Number(lastClosed.counted_cash) - Number(lastClosed.expected_cash)) : ''}</span>
    {opened && !closing ? <button type="button" className="secondary" onClick={() => setClosing(true)}>Cerrar turno</button>
      : <form className="inline" onSubmit={submit}>
        <label>{opened ? 'Efectivo contado (USD)' : 'Fondo inicial (USD)'}<input name="cash" type="number" min="0" step=".01" required/></label>
        <button disabled={disabled}>{opened ? 'Confirmar cierre' : 'Abrir turno'}</button>
        {opened && <button type="button" className="text-button" onClick={() => setClosing(false)}>Cancelar</button>}
      </form>}
  </div>;
}

function Lane({title,hint,count,tone,empty,children}:{title:string; hint:string; count:number; tone?:'alert'|'ready'; empty:string; children:ReactNode}) {
  return <section className={'counter-lane'+(tone ? ' tone-'+tone : '')} aria-label={title}>
    <header><h2>{title} <span>{count}</span></h2><p>{hint}</p></header>
    {count ? <div className="counter-lane-list">{children}</div> : <p className="counter-lane-empty">{empty}</p>}
  </section>;
}

function OrderCard({order,zone,compact=false,children}:{order:Order; zone:string; compact?:boolean; children?:ReactNode}) {
  const detail = order.checkout_details;
  const status = order.status === 'ready' && detail?.dispatched_at ? 'out_for_delivery' : order.status;
  return <article className={'counter-order'+(compact ? ' is-compact' : '')}>
    <div className="row"><h3>#{order.number} · {order.mode === 'table' && order.table_name ? order.table_name : order.customer}</h3><strong>{money(order.total)}</strong></div>
    <p className="counter-order-meta">
      <span className={'counter-status status-'+status}>{labels[status]}</span>
      {labels[order.source]} · {labels[order.mode]} · {time(order.created_at,zone)}
    </p>
    {detail?.scheduled_at && <p className="notice">Programado · {dateAndTime(detail.scheduled_at,zone)}</p>}
    <ul className="counter-lines">{order.order_lines.map(line => <li key={line.id}><b>{line.quantity}×</b> {line.name}{line.notes && <small>{line.notes}</small>}</li>)}</ul>
    {!compact && <>
      {order.phone && <p>WhatsApp · <a href={'https://wa.me/'+order.phone.replace(/\D/g,'')} target="_blank" rel="noopener noreferrer">{order.phone}</a></p>}
      {detail?.address && <p>Dirección · {detail.address}{detail.landmark && ' · '+detail.landmark}</p>}
      {typeof detail?.latitude === 'number' && typeof detail.longitude === 'number' && <p>
        <a href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(detail.latitude+','+detail.longitude)} target="_blank" rel="noopener noreferrer">Ver punto de entrega</a></p>}
      {detail?.payment && <p>Pago · {labels[detail.payment]}{detail.cash_amount !== undefined &&
        ' · paga con '+(detail.cash_currency === 'VES' ? bolivares(detail.cash_amount) : money(detail.cash_amount))}</p>}
      {order.notes && <p className="muted">«{order.notes}»</p>}
    </>}
    {children && <div className="inline counter-order-actions">{children}</div>}
  </article>;
}

function ChargeForm({suggested,disabled,onCharge}:{suggested?:string; disabled:boolean; onCharge:(method:string)=>void}) {
  return <form className="inline" onSubmit={event => {event.preventDefault();onCharge(String(new FormData(event.currentTarget).get('method')));}}>
    <select name="method" aria-label="Método de cobro" defaultValue={suggested === 'binance' ? 'transfer' : suggested ?? 'cash'}>
      <option value="cash">Efectivo</option><option value="terminal">Punto de venta</option><option value="transfer">Transferencia verificada</option>
    </select>
    <button disabled={disabled}>Cobrar</button>
  </form>;
}

function CancelOrder({disabled,onCancel}:{disabled:boolean; onCancel:(reason:string)=>void}) {
  return <details className="order-cancel">
    <summary>Cancelar</summary>
    <form className="inline" onSubmit={event => {event.preventDefault();onCancel(String(new FormData(event.currentTarget).get('reason')));}}>
      <label>Motivo<input name="reason" maxLength={500} required/></label>
      <button className="secondary" disabled={disabled}>Confirmar cancelación</button>
    </form>
  </details>;
}

function TableAccount({table,disabled,canCharge,onDeliver,onAdd,onClose}:{
  table:Table; disabled:boolean; canCharge:boolean; onDeliver:(id:string)=>void; onAdd:()=>void; onClose:(method:string)=>void;
}) {
  const orders = table.session?.orders ?? [];
  const live = orders.filter(order => order.status !== 'cancelled');
  const pending = live.some(order => order.status !== 'delivered');
  return <section className="panel counter-account" aria-label={'Cuenta de '+table.name}>
    <div className="row"><h2>{table.name}</h2><button type="button" disabled={disabled || !table.active} onClick={onAdd}>Agregar pedido</button></div>
    {!table.session ? <p className="muted">Mesa libre. Usa «Agregar pedido» para abrir su cuenta.</p> : <>
      {live.length ? <ul className="counter-account-orders">
        {live.map(order => <li key={order.id} className="row">
          <span><b>Comanda #{order.number}</b> · {labels[order.status]}{order.paid && ' · cobrada'}</span>
          <span>{money(order.total)}</span>
          {order.status === 'ready' && <button type="button" disabled={disabled} onClick={() => onDeliver(order.id)}>Entregar</button>}
        </li>)}
      </ul> : <p className="muted">Cuenta abierta sin comandas.</p>}
      <div className="row counter-account-total"><strong>Por cobrar</strong><strong>{money(balance(table))}</strong></div>
      {pending ? <p className="muted">Entrega todas las comandas antes de cobrar la mesa.</p>
        : !canCharge && balance(table) > 0 ? <p className="muted">Abre el turno para cobrar.</p>
        : <ChargeForm disabled={disabled} onCharge={onClose}/>}
    </>}
  </section>;
}

function ManageTables({tables,disabled,act}:{tables:Table[]; disabled:boolean; act:(action:()=>Promise<unknown>,success?:string)=>Promise<void>}) {
  return <details className="counter-manage">
    <summary>Administrar mesas</summary>
    <form className="inline" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const name = String(new FormData(form).get('name') ?? '').trim();
      if (!name) return;
      void act(async () => {
        const {error} = await client().from('dining_tables').insert({name});
        if (error) throw new Error(error.code === '23505' ? 'Ya existe una mesa con ese nombre.' : error.message);
        form.reset();
      },'Mesa agregada.');
    }}>
      <label>Nueva mesa<input name="name" required maxLength={40} placeholder="Ej. Mesa 4"/></label>
      <button disabled={disabled}>Agregar</button>
    </form>
    <ul>{tables.map(item => <li key={item.id} className="row">
      <span>{item.name}</span>
      {!item.session && <button type="button" className="secondary" disabled={disabled} onClick={() => void act(async () => {
        const {error} = await client().from('dining_tables').update({active:!item.active}).eq('id',item.id).select('id').single();
        if (error) throw new Error(error.message);
      },item.active ? 'Mesa deshabilitada.' : 'Mesa habilitada.')}>{item.active ? 'Deshabilitar' : 'Habilitar'}</button>}
    </li>)}</ul>
  </details>;
}
