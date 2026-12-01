import {useCallback,useEffect,useRef,useState} from 'react';
import {useOnline} from './data';
import {db,labels,rpc,time,type Ticket} from './model';
import {dateAndTime} from './shop/checkoutModel';

const client = () => db!;

function useActions(refresh:()=>Promise<void>) {
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const running = useRef(false);
  async function run(name:string,args:Record<string,unknown>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice('');
    try {await rpc(name,args);await refresh();}
    catch (cause) {setNotice((cause as Error).message);}
    finally {running.current = false;setBusy(false);}
  }
  return {notice,busy,run};
}

export function Kitchen({timezone}:{timezone:string}) {
  const [tickets,setTickets] = useState<Ticket[]>([]);
  const [error,setError] = useState('');
  const [live,setLive] = useState(false);
  const [sound,setSound] = useState(false);
  const [now,setNow] = useState(Date.now());
  const online = useOnline();
  const audio = useRef<AudioContext|null>(null);
  const board = useRef<HTMLElement>(null);
  const seen = useRef<Set<string>|null>(null);
  const play = useCallback(async () => {
    const context = audio.current ?? new AudioContext();
    audio.current = context;
    if (context.state === 'suspended') await context.resume();
    const tone = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = .08;
    tone.frequency.value = 660;
    tone.connect(gain).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + .32);
  },[]);
  const refresh = useCallback(async () => {
    const {data,error:problem} = await client().from('kitchen_tickets').select('*')
      .in('status',['confirmed','preparing','ready']).order('created_at');
    if (problem) {setError(problem.message);return;}
    setError('');
    setTickets(data);
  },[]);
  useEffect(() => {
    if (!online) {setLive(false);return;}
    void refresh();
    const channel = client().channel('kds').on('postgres_changes',{event:'*',schema:'public',table:'kitchen_tickets'},refresh)
      .subscribe(status => {
        setLive(status === 'SUBSCRIBED');
        if (status === 'SUBSCRIBED') void refresh();
      });
    const timer = window.setInterval(refresh,12000);
    return () => {void client().removeChannel(channel);window.clearInterval(timer);};
  },[online,refresh]);
  useEffect(() => {
    if (seen.current && sound && tickets.some(ticket => ticket.status === 'confirmed' && !seen.current!.has(ticket.id))) {
      void play().catch(() => setSound(false));
    }
    seen.current = new Set(tickets.map(ticket => ticket.id));
  },[tickets,sound,play]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()),15000);
    return () => window.clearInterval(timer);
  },[]);
  const {notice,busy,run} = useActions(refresh);
  return <section ref={board} className="kitchen">
    <div className="section-head"><div><h1>Cocina</h1><p role="status">{live && online ? 'Actualización en tiempo real' : 'Sin conexión en tiempo real. Podría haber pedidos nuevos sin recibir.'}</p></div>
      <div className="inline"><button className="secondary" onClick={() => {
        void play().then(() => setSound(true),() => setError('El navegador no pudo reproducir el sonido.'));
      }}>{sound ? 'Probar sonido' : 'Habilitar sonido'}</button>
      <button className="secondary" onClick={() => {
        const action = document.fullscreenElement ? document.exitFullscreen() : board.current?.requestFullscreen?.();
        if (action) void action.catch(() => setError('No se pudo activar la pantalla completa.'));
        else setError('Pantalla completa no disponible en este navegador.');
      }}>Pantalla completa</button></div>
    </div>
    {(notice || error) && <p role="alert" className="notice">{notice || error}</p>}
    <div className="kanban">{['confirmed','preparing','ready'].map(status => {
      const column = tickets.filter(ticket => ticket.status === status);
      return <section key={status}>
        <div className="kitchen-column-title">
          <h2>{status === 'confirmed' ? 'Nuevos pedidos' : labels[status]}</h2>
          <span aria-label={column.length === 1 ? '1 pedido' : column.length + ' pedidos'}>{column.length}</span>
        </div>
        {!column.length && <p className="kitchen-empty">Sin pedidos</p>}
        {column.map(ticket => {
          const elapsed = Math.max(0,Math.floor((now-Date.parse(ticket.created_at))/60000));
          const urgency = elapsed >= ticket.prep_minutes ? 'late' : elapsed >= ticket.prep_minutes*.75 ? 'soon' : 'normal';
          return <article className={'panel ticket '+urgency} key={ticket.id}>
            <div className="row"><h3>#{ticket.number}</h3><strong>{elapsed} min</strong></div>
            <p>{time(ticket.created_at,timezone)} · {labels[ticket.source]} · {labels[ticket.mode]} {ticket.table_name}</p>
            {ticket.scheduled_at && <p className="notice">Programado · {dateAndTime(ticket.scheduled_at,timezone)}</p>}
            <ul>{ticket.lines.map(line => <li key={line.id}><strong>{line.quantity} × {line.name}</strong>
              {line.notes && <div className="notice">{line.notes}</div>}
              {status === 'preparing' && <label className="check">
                <input type="checkbox" checked={Boolean(line.prepared)} disabled={busy || !online}
                  onChange={event => run('prepare_line',{p_id:ticket.id,p_line:line.id,p_prepared:event.target.checked})}/>
                {line.prepared ? 'Preparado' : 'Marcar producto preparado'}
              </label>}</li>)}</ul>
            {ticket.notes && <p className="notice">{ticket.notes}</p>}
            {status !== 'ready' && <button disabled={busy || !online} onClick={() => run('move_order',{
              p_id:ticket.id,p_status:status === 'confirmed' ? 'preparing' : 'ready',
            })}>{status === 'confirmed' ? 'Iniciar preparación' : 'Marcar listo'}</button>}
          </article>;
        })}
      </section>;
    })}</div>
  </section>;
}
