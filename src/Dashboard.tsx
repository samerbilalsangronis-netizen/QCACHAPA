import {useEffect,useMemo,useState,type CSSProperties,type ReactNode} from 'react';
import {db,labels,money,rpc} from './model';
import './dashboard.css';

type Totals = {sales:number; paid:number; orders:number; cancelled:number; kitchen_minutes:number|null};
type Board = {
  days:number; current:Totals; previous:Totals; active:number; open_shifts:number;
  daily:{day:string; sales:number; orders:number}[];
  hourly:{hour:number; orders:number; sales:number}[];
  products:{name:string; quantity:number; revenue:number}[];
  extras:{name:string; quantity:number; revenue:number}[];
  channels:Record<string,{orders:number; sales:number}>;
  modes:Record<string,number>;
  methods:Record<string,number>;
  cancel_reasons:{reason:string; count:number}[];
  customers:{total:number; returning:number};
};
type Preset = 'today'|'7'|'30'|'month';

const localDate = (date:Date,zone:string) => new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeZone:zone}).format(date);
const shift = (iso:string,days:number) => {
  const date = new Date(iso+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
};
const count = (value:number) => new Intl.NumberFormat('es-VE').format(value);
const dayName = (iso:string,options:Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-VE',{...options,timeZone:'UTC'}).format(new Date(iso+'T12:00:00Z'));
const hourName = (hour:number) => new Intl.DateTimeFormat('es-VE',{hour:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(2026,0,1,hour)));

// The instant a local date starts in the business time zone.
function midnight(iso:string,zone:string) {
  const guess = Date.UTC(Number(iso.slice(0,4)),Number(iso.slice(5,7))-1,Number(iso.slice(8,10)));
  const parts = new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
    .formatToParts(new Date(guess));
  const part = (type:string) => Number(parts.find(item => item.type === type)?.value);
  const local = Date.UTC(part('year'),part('month')-1,part('day'),part('hour'),part('minute'));
  return new Date(guess - (local - guess));
}

function presetRange(preset:Preset,zone:string):[string,string] {
  const today = localDate(new Date(),zone);
  if (preset === 'today') return [today,today];
  if (preset === 'month') return [today.slice(0,8)+'01',today];
  return [shift(today,-(Number(preset)-1)),today];
}

export default function Dashboard({timezone}:{timezone:string}) {
  const [preset,setPreset] = useState<Preset|null>('7');
  const [range,setRange] = useState<[string,string]>(() => presetRange('7',timezone));
  const [board,setBoard] = useState<Board|null>(null);
  const [error,setError] = useState('');
  const [exporting,setExporting] = useState(false);
  const [start,end] = range;

  useEffect(() => {
    let active = true;
    setError('');
    void rpc('dashboard',{p_start:start,p_end:end}).then(data => {if (active) setBoard(data);},
      cause => {if (active) {setBoard(null);setError((cause as Error).message);}});
    return () => {active = false;};
  },[start,end]);

  function choose(next:Preset) {
    setPreset(next);
    setRange(presetRange(next,timezone));
  }

  async function exportOrders() {
    if (!db) return;
    setExporting(true);
    try {
      const {data:rows,error:problem} = await db.from('orders')
        .select('number,created_at,source,mode,status,customer,phone,total,payments(method,amount)')
        .gte('created_at',midnight(start,timezone).toISOString())
        .lt('created_at',midnight(shift(end,1),timezone).toISOString())
        .order('created_at').limit(10000);
      if (problem) throw new Error(problem.message);
      const cell = (value:unknown) => {
        const text = value === null || value === undefined ? '' : String(value);
        return /[";\n]/.test(text) ? '"'+text.replace(/"/g,'""')+'"' : text;
      };
      const time = new Intl.DateTimeFormat('sv-SE',{timeZone:timezone,dateStyle:'short',timeStyle:'short'});
      const lines = [['Pedido','Fecha','Canal','Modalidad','Estado','Cliente','Teléfono','Total USD','Cobro','Monto cobrado']]
        .concat((rows ?? []).map(row => {
          const payment = Array.isArray(row.payments) ? row.payments[0] : row.payments;
          return [row.number,time.format(new Date(row.created_at)),labels[row.source] ?? row.source,labels[row.mode] ?? row.mode,
            labels[row.status] ?? row.status,row.customer,row.phone,String(row.total).replace('.',','),
            payment ? labels[payment.method] ?? payment.method : '',payment ? String(payment.amount).replace('.',',') : ''];
        }))
        .map(line => line.map(cell).join(';')).join('\r\n');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['﻿'+lines],{type:'text/csv;charset=utf-8'}));
      link.download = `pedidos-${start}-a-${end}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (cause) {setError((cause as Error).message);}
    finally {setExporting(false);}
  }

  const current = board?.current;
  const previous = board?.previous;
  const ticket = (totals?:Totals) => totals && Number(totals.paid) ? Number(totals.sales)/Number(totals.paid) : 0;
  const periodName = board?.days === 1 ? 'el día anterior' : 'los '+board?.days+' días anteriores';

  return <section className="dash" aria-labelledby="dash-title">
    <h2 id="dash-title" className="sr-only">Resumen del negocio</h2>
    <div className="dash-filters" role="group" aria-label="Período">
      <div className="dash-presets">
        {([['today','Hoy'],['7','7 días'],['30','30 días'],['month','Este mes']] as [Preset,string][]).map(([key,label]) =>
          <button type="button" key={key} aria-pressed={preset === key} onClick={() => choose(key)}>{label}</button>)}
      </div>
      <label>Desde<input type="date" value={start} max={end} required onChange={event => {setPreset(null);setRange([event.target.value || start,end]);}}/></label>
      <label>Hasta<input type="date" value={end} min={start} required onChange={event => {setPreset(null);setRange([start,event.target.value || end]);}}/></label>
      <button type="button" className="secondary dash-export" disabled={exporting} onClick={() => void exportOrders()}>
        {exporting ? 'Preparando…' : 'Descargar pedidos (Excel)'}
      </button>
    </div>

    {error && <p role="alert" className="notice">{error}</p>}
    {!board ? !error && <p role="status">Cargando resumen…</p> : <>
      <p className="dash-live">
        <span><b>{count(board.active)}</b> pedidos activos ahora</span>
        <span><b>{count(board.open_shifts)}</b> {board.open_shifts === 1 ? 'caja abierta' : 'cajas abiertas'}</span>
      </p>

      <div className="dash-kpis">
        <Kpi label="Ventas cobradas" value={money(Number(current!.sales))} now={Number(current!.sales)} before={Number(previous!.sales)} period={periodName}/>
        <Kpi label="Pedidos" value={count(Number(current!.orders))} now={Number(current!.orders)} before={Number(previous!.orders)} period={periodName}/>
        <Kpi label="Ticket promedio" value={money(ticket(current))} now={ticket(current)} before={ticket(previous)} period={periodName}/>
        <Kpi label="Tiempo de cocina" value={current!.kitchen_minutes === null ? '—' : count(Number(current!.kitchen_minutes))+' min'}
          now={Number(current!.kitchen_minutes ?? 0)} before={Number(previous!.kitchen_minutes ?? 0)} period={periodName} lowerIsBetter
          hint="De confirmado a listo"/>
      </div>

      {board.days > 1 && <Card title="Ventas por día" subtitle="Cobros registrados cada día">
        <Columns data={board.daily.map(day => ({
          key:day.day, value:Number(day.sales),
          label:board.days <= 14 ? dayName(day.day,{weekday:'short',day:'numeric'}) : dayName(day.day,{day:'numeric',month:'short'}),
          short:dayName(day.day,{day:'numeric'}),
          detail:dayName(day.day,{weekday:'long',day:'numeric',month:'long'})+' · '+money(Number(day.sales))+' · '+count(day.orders)+' pedidos',
        }))} format={money} axis={value => '$'+count(Math.round(value))} labelEvery={board.days <= 14 ? 1 : Math.ceil(board.days/10)}/>
      </Card>}

      <div className="dash-grid">
        <Card title="Horas pico" subtitle="Pedidos según la hora en que llegaron">
          <Columns data={board.hourly.filter(hour => hour.orders > 0 || (hour.hour >= 6 && hour.hour <= 23)).map(hour => ({
            key:String(hour.hour), value:hour.orders, label:hourName(hour.hour),
            detail:hourName(hour.hour)+' · '+count(hour.orders)+' pedidos · '+money(Number(hour.sales)),
          }))} format={count} labelEvery={3} highlightMax/>
        </Card>
        <Card title="¿Por dónde piden?" subtitle="Pedidos por canal y modalidad">
          <Split title="Canal" parts={['web','pos','floor'].map(key => ({key,label:key === 'web' ? 'Web' : key === 'pos' ? 'Caja' : 'Salón',
            value:board.channels[key]?.orders ?? 0}))}/>
          <Split title="Modalidad" parts={['pickup','delivery','table'].map(key => ({key,label:labels[key],value:board.modes[key] ?? 0}))}/>
        </Card>
      </div>

      <div className="dash-grid">
        <Card title="Lo más vendido" subtitle="Unidades vendidas en el período">
          <Bars items={board.products.map(item => ({label:item.name,value:item.quantity,note:money(Number(item.revenue))}))} format={count} empty="Todavía no hay ventas en este período."/>
        </Card>
        <Card title="Adicionales más pedidos" subtitle="Veces que se eligió cada adicional">
          <Bars items={board.extras.map(item => ({label:item.name,value:item.quantity,note:Number(item.revenue) ? money(Number(item.revenue)) : undefined}))}
            format={count} empty="Ningún pedido llevó adicionales en este período."/>
        </Card>
      </div>

      <div className="dash-grid dash-grid-3">
        <Card title="Formas de pago" subtitle="Monto cobrado por método">
          <Bars items={Object.entries(board.methods).sort((a,b) => b[1]-a[1]).map(([method,amount]) => ({label:labels[method] ?? method,value:Number(amount)}))}
            format={money} empty="No hay cobros en este período."/>
        </Card>
        <Card title="Clientes web" subtitle="Según su número de WhatsApp">
          <div className="dash-stat">
            <strong>{count(Number(board.customers.total))}</strong><span>clientes distintos</span>
          </div>
          <div className="dash-stat">
            <strong>{Number(board.customers.total) ? Math.round(Number(board.customers.returning)/Number(board.customers.total)*100) : 0} %</strong>
            <span>repiten ({count(Number(board.customers.returning))} ya habían pedido)</span>
          </div>
        </Card>
        <Card title="Cancelaciones" subtitle="Pedidos anulados y sus motivos">
          <div className="dash-stat">
            <strong>{count(Number(current!.cancelled))}</strong>
            <span>{Number(current!.orders) + Number(current!.cancelled)
              ? Math.round(Number(current!.cancelled)/(Number(current!.orders)+Number(current!.cancelled))*100)+' % de los pedidos' : 'sin pedidos'}</span>
          </div>
          {board.cancel_reasons.length > 0 && <ul className="dash-reasons">
            {board.cancel_reasons.map(item => <li key={item.reason}><span>{item.reason}</span><b>{count(item.count)}</b></li>)}
          </ul>}
        </Card>
      </div>
    </>}
  </section>;
}

function Card({title,subtitle,children}:{title:string; subtitle?:string; children:ReactNode}) {
  return <article className="dash-card"><header><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</header>{children}</article>;
}

function Kpi({label,value,now,before,period,lowerIsBetter=false,hint}:{
  label:string; value:string; now:number; before:number; period:string; lowerIsBetter?:boolean; hint?:string;
}) {
  const change = before ? (now-before)/before*100 : null;
  const better = change !== null && change !== 0 && (change > 0) !== lowerIsBetter;
  return <article className="dash-kpi">
    <p>{label}</p>
    <strong>{value}</strong>
    {change === null || !now ? <small>{hint ?? 'Sin datos para comparar'}</small>
      : <small className={change === 0 ? '' : better ? 'is-good' : 'is-bad'}>
        <span aria-hidden="true">{change > 0 ? '▲' : change < 0 ? '▼' : '='}</span> {Math.abs(Math.round(change))} % vs {period}
      </small>}
  </article>;
}

type Column = {key:string; value:number; label:string; short?:string; detail:string};

// Vertical columns with a recessive grid, a hover/focus tooltip and a table view.
function Columns({data,format,axis=format,labelEvery=1,highlightMax=false}:{data:Column[]; format:(value:number)=>string; axis?:(value:number)=>string; labelEvery?:number; highlightMax?:boolean}) {
  const [table,setTable] = useState(false);
  const [hover,setHover] = useState<number|null>(null);
  const max = Math.max(...data.map(item => item.value),0);
  const top = useMemo(() => niceMax(max),[max]);
  if (!max) return <p className="dash-empty">Sin datos en este período.</p>;
  const peak = data.findIndex(item => item.value === max);
  return <div className="dash-columns-wrap">
    <button type="button" className="text-button dash-table-toggle" onClick={() => setTable(!table)}>{table ? 'Ver gráfico' : 'Ver tabla'}</button>
    {table ? <table className="dash-table"><tbody>{data.map(item => <tr key={item.key}><th scope="row">{item.detail.split(' · ')[0]}</th><td>{format(item.value)}</td></tr>)}</tbody></table>
      : <div className="dash-columns" style={{'--cols':data.length} as CSSProperties} onMouseLeave={() => setHover(null)}>
        <div className="dash-gridlines" aria-hidden="true">
          {[1,.5,0].map(step => <span key={step} style={{bottom:step*100+'%'}}><i>{axis(top*step)}</i></span>)}
        </div>
        {data.map((item,index) => <div className="dash-col" key={item.key} tabIndex={0} aria-label={item.detail}
          onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} onBlur={() => setHover(null)}>
          <span className={'dash-bar'+(highlightMax && index === peak ? ' is-peak' : '')+(hover === index ? ' is-hover' : '')}
            style={{height:Math.max(item.value/top*100,item.value ? 1.5 : 0)+'%'}}/>
          <span className="dash-col-label" aria-hidden="true" data-short={item.short ?? item.label}>{index % labelEvery === 0 ? item.label : ''}</span>
          {hover === index && <span className={'dash-tip '+(index < data.length/2 ? 'is-start' : 'is-end')} role="status">{item.detail}</span>}
        </div>)}
      </div>}
  </div>;
}

function niceMax(value:number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1,1.2,1.5,2,2.5,3,4,5,6,8,10].find(item => item*power >= value) ?? 10;
  return step*power;
}

// Ranked horizontal bars with direct labels.
function Bars({items,format,empty}:{items:{label:string; value:number; note?:string}[]; format:(value:number)=>string; empty:string}) {
  const max = Math.max(...items.map(item => item.value),0);
  if (!items.length || !max) return <p className="dash-empty">{empty}</p>;
  return <ol className="dash-bars">
    {items.map(item => <li key={item.label} title={item.label+': '+format(item.value)+(item.note ? ' · '+item.note : '')}>
      <span className="dash-bars-label">{item.label}</span>
      <span className="dash-bars-track"><span style={{width:item.value/max*100+'%'}}/></span>
      <span className="dash-bars-value">{format(item.value)}{item.note && <small>{item.note}</small>}</span>
    </li>)}
  </ol>;
}

// Part-to-whole bar for up to three parts, always with a labelled legend.
function Split({title,parts}:{title:string; parts:{key:string; label:string; value:number}[]}) {
  const total = parts.reduce((sum,part) => sum+part.value,0);
  return <div className="dash-split">
    <p>{title}</p>
    {total ? <>
      <div className="dash-split-bar" role="img" aria-label={parts.map(part => part.label+' '+Math.round(part.value/total*100)+' %').join(', ')}>
        {parts.filter(part => part.value).map(part => <span key={part.key} data-slot={parts.indexOf(part)+1} style={{flexGrow:part.value}}
          title={part.label+': '+count(part.value)}/>)}
      </div>
      <ul className="dash-legend">
        {parts.map((part,index) => <li key={part.key}><i data-slot={index+1} aria-hidden="true"/>{part.label}
          <b>{Math.round(part.value/total*100)} %</b><small>{count(part.value)}</small></li>)}
      </ul>
    </> : <p className="dash-empty">Sin pedidos en este período.</p>}
  </div>;
}
