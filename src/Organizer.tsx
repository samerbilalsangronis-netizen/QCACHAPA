import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {db,readStored,saveStored,type Entry} from './model';
import {localDateTime} from './shop/checkoutModel';
import './organizer.css';

const client = () => db!;
const open = ['pending','in_progress','waiting'];
type Kind = 'task'|'shortage'|'note';
const kinds:[Kind,string,string][] = [
  ['task','Pendiente','¿Qué hay que hacer?'],
  ['shortage','Faltante','¿Qué falta? Ej. harina, queso de mano'],
  ['note','Apunte','Escribe tu apunte'],
];
const kindOf = (entry:Entry):Kind => entry.kind === 'shortage' ? 'shortage' : entry.kind === 'note' ? 'note' : 'task';

function when(iso:string, zone:string, now:Date) {
  const date = new Date(iso);
  const day = (value:Date) => new Intl.DateTimeFormat('sv-SE',{timeZone:zone,dateStyle:'short'}).format(value);
  const clock = new Intl.DateTimeFormat('es-VE',{timeZone:zone,hour:'numeric',minute:'2-digit'}).format(date);
  if (day(date) === day(now)) return 'Hoy '+clock;
  if (day(date) === day(new Date(now.getTime()+86400000))) return 'Mañana '+clock;
  if (day(date) === day(new Date(now.getTime()-86400000))) return 'Ayer '+clock;
  return new Intl.DateTimeFormat('es-VE',{timeZone:zone,weekday:'short',day:'numeric',month:'short'}).format(date)+' '+clock;
}

// Reminder presets in the business time zone, returned as ISO instants.
function preset(choice:string, zone:string, custom:string) {
  const now = new Date();
  const local = (date:Date) => localDateTime(date,zone);
  const at = (dayOffset:number,hour:number) => {
    const target = local(new Date(now.getTime()+dayOffset*86400000)).slice(0,10)+'T'+String(hour).padStart(2,'0')+':00';
    return fromLocal(target,zone);
  };
  if (choice === 'hour') return new Date(now.getTime()+3600000).toISOString();
  if (choice === 'afternoon') return at(0,15);
  if (choice === 'tomorrow') return at(1,9);
  if (choice === 'custom' && custom) return fromLocal(custom,zone);
  return null;
}

// Converts "YYYY-MM-DDTHH:MM" in the business time zone to an ISO instant.
function fromLocal(value:string, zone:string) {
  const guess = new Date(value+':00Z').getTime();
  const shown = new Date(localDateTime(new Date(guess),zone)+':00Z').getTime();
  return new Date(guess - (shown - guess)).toISOString();
}

export default function Organizer({user,timezone}:{user:string; timezone:string}) {
  const [entries,setEntries] = useState<Entry[]>([]);
  const [kind,setKind] = useState<Kind>('task');
  const [remind,setRemind] = useState('none');
  const [custom,setCustom] = useState('');
  const [editing,setEditing] = useState<string|null>(null);
  const [showDone,setShowDone] = useState(false);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [permission,setPermission] = useState(() => 'Notification' in window ? Notification.permission : 'denied');
  const now = new Date();

  const refresh = useCallback(async () => {
    const {data,error:problem} = await client().from('organizer').select('*').eq('author',user)
      .neq('status','archived').order('created_at',{ascending:false}).limit(300);
    setError(problem?.message ?? '');
    if (data) setEntries(data);
  },[user]);
  useEffect(() => {
    void refresh();
    window.addEventListener(reminderEvent,refresh);
    return () => window.removeEventListener(reminderEvent,refresh);
  },[refresh]);

  async function change(request:PromiseLike<{error:{message:string}|null}>) {
    setBusy(true);
    setError('');
    const {error:problem} = await request;
    if (problem) setError(problem.message);
    await refresh();
    window.dispatchEvent(new Event(reminderEvent));
    setBusy(false);
  }

  function add(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const title = String(fields.get('title') ?? '').trim();
    if (!title) return;
    void change(client().from('organizer').insert({kind,title,body:String(fields.get('body') ?? '').trim(),
      remind_at:preset(remind,timezone,custom),private:true,status:'pending'}).then(result => {
      if (!result.error) {form.reset();setRemind('none');setCustom('');}
      return result;
    }));
  }

  const toggle = (entry:Entry) => change(client().from('organizer')
    .update({status:open.includes(entry.status) ? 'completed' : 'pending'}).eq('id',entry.id));
  const remove = (entry:Entry) => change(client().from('organizer').update({status:'archived'}).eq('id',entry.id));

  const pending = entries.filter(entry => open.includes(entry.status));
  const endOfToday = new Date(fromLocal(localDateTime(now,timezone).slice(0,10)+'T23:59',timezone));
  const today = pending.filter(entry => kindOf(entry) !== 'note' && entry.remind_at && new Date(entry.remind_at) <= endOfToday)
    .sort((a,b) => a.remind_at!.localeCompare(b.remind_at!));
  const byReminder = (a:Entry,b:Entry) => (a.remind_at ?? '9').localeCompare(b.remind_at ?? '9');
  const shortages = pending.filter(entry => kindOf(entry) === 'shortage').sort(byReminder);
  const tasks = pending.filter(entry => kindOf(entry) === 'task').sort(byReminder);
  const notes = pending.filter(entry => kindOf(entry) === 'note');
  const done = entries.filter(entry => entry.status === 'completed').slice(0,30);

  const item = (entry:Entry) => {
    const overdue = entry.remind_at && new Date(entry.remind_at) < now;
    return <li key={entry.id} className={'org-item'+(entry.status === 'completed' ? ' is-done' : '')}>
      {kindOf(entry) === 'note' ? <span aria-hidden="true" className="org-note-mark">✎</span> : <label className="org-check">
        <input type="checkbox" checked={entry.status === 'completed'} disabled={busy} onChange={() => void toggle(entry)}/>
        <span className="sr-only">{entry.status === 'completed' ? 'Marcar como pendiente' : 'Marcar como hecho'}</span>
      </label>}
      <div className="org-item-body">
        <strong>{entry.title}</strong>
        {entry.body && <p>{entry.body}</p>}
        {entry.remind_at && entry.status !== 'completed' && <span className={'org-when'+(overdue ? ' is-late' : '')}>
          {overdue ? 'Atrasado · ' : '⏰ '}{when(entry.remind_at,timezone,now)}</span>}
        {editing === entry.id && <EditEntry entry={entry} timezone={timezone} busy={busy} onCancel={() => setEditing(null)}
          onSave={changes => void change(client().from('organizer').update(changes).eq('id',entry.id)).then(() => setEditing(null))}/>}
      </div>
      {editing !== entry.id && <div className="org-item-actions">
        <button type="button" className="text-button" onClick={() => setEditing(entry.id)}>Editar</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => void remove(entry)}>Eliminar</button>
      </div>}
    </li>;
  };

  return <section className="org">
    {permission === 'default' && <p className="org-permission">
      Recibe un aviso en este dispositivo cuando llegue la hora de un recordatorio.
      <button type="button" className="secondary" onClick={async () => setPermission(await Notification.requestPermission())}>Activar avisos</button>
    </p>}
    <form className="org-add panel" onSubmit={add}>
      <div className="org-kinds" role="group" aria-label="Tipo">
        {kinds.map(([key,label]) => <button type="button" key={key} aria-pressed={kind === key} onClick={() => setKind(key)}>{label}</button>)}
      </div>
      <input name="title" required maxLength={160} placeholder={kinds.find(item => item[0] === kind)![2]} aria-label="Título"/>
      {kind === 'note' && <textarea name="body" maxLength={4000} placeholder="Detalle (opcional)" aria-label="Detalle"/>}
      <div className="org-add-row">
        <label>Recordarme<select value={remind} onChange={event => setRemind(event.target.value)}>
          <option value="none">Sin recordatorio</option>
          <option value="hour">En 1 hora</option>
          <option value="afternoon">Hoy a las 3:00 p. m.</option>
          <option value="tomorrow">Mañana a las 9:00 a. m.</option>
          <option value="custom">Elegir fecha y hora…</option>
        </select></label>
        {remind === 'custom' && <label>Fecha y hora<input type="datetime-local" required value={custom} onChange={event => setCustom(event.target.value)}/></label>}
        <button disabled={busy}>Agregar</button>
      </div>
    </form>
    {error && <p role="alert" className="notice">{error}</p>}

    {today.length > 0 && <section className="org-section org-today"><h2>Para hoy <span>{today.length}</span></h2><ul>{today.map(item)}</ul></section>}
    <div className="org-columns">
      <section className="org-section"><h2>Faltantes <span>{shortages.length}</span></h2>
        {shortages.length ? <ul>{shortages.map(item)}</ul> : <p className="muted">No falta nada. Anota aquí lo que haya que comprar o reponer.</p>}
      </section>
      <section className="org-section"><h2>Pendientes <span>{tasks.length}</span></h2>
        {tasks.length ? <ul>{tasks.map(item)}</ul> : <p className="muted">Sin pendientes.</p>}
      </section>
    </div>
    <section className="org-section"><h2>Apuntes <span>{notes.length}</span></h2>
      {notes.length ? <ul className="org-notes">{notes.map(item)}</ul> : <p className="muted">Tus apuntes aparecerán aquí.</p>}
    </section>
    {done.length > 0 && <section className="org-section">
      <button type="button" className="text-button" onClick={() => setShowDone(!showDone)}>{showDone ? 'Ocultar' : 'Ver'} hechos ({done.length})</button>
      {showDone && <ul>{done.map(item)}</ul>}
    </section>}
  </section>;
}

function EditEntry({entry,timezone,busy,onSave,onCancel}:{
  entry:Entry; timezone:string; busy:boolean; onSave:(changes:Partial<Entry>)=>void; onCancel:()=>void;
}) {
  return <form className="org-edit" onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const remind = String(fields.get('remind') ?? '');
    onSave({title:String(fields.get('title')).trim(),body:String(fields.get('body') ?? '').trim(),
      remind_at:remind ? fromLocal(remind,timezone) : null});
  }}>
    <label>Título<input name="title" required maxLength={160} defaultValue={entry.title}/></label>
    <label>Detalle<textarea name="body" maxLength={4000} defaultValue={entry.body}/></label>
    <label>Recordatorio<input name="remind" type="datetime-local" defaultValue={entry.remind_at ? localDateTime(new Date(entry.remind_at),timezone) : ''}/></label>
    <div className="inline"><button disabled={busy}>Guardar</button><button type="button" className="secondary" onClick={onCancel}>Cancelar</button></div>
  </form>;
}

// ---------- Reminders shown anywhere in the staff panel ----------

const reminderEvent = 'qc-organizer-change';
const remindedKey = 'qc-reminded';

function chime() {
  try {
    const audio = new AudioContext();
    [[660,0],[880,.18],[1046,.36]].forEach(([frequency,delay]) => {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(.0001,audio.currentTime+delay);
      gain.gain.exponentialRampToValueAtTime(.2,audio.currentTime+delay+.02);
      gain.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+delay+.4);
      tone.connect(gain).connect(audio.destination);
      tone.start(audio.currentTime+delay);
      tone.stop(audio.currentTime+delay+.45);
    });
  } catch { /* The banner still shows the reminder. */ }
}

// Due reminders of the signed-in owner, checked every 30 seconds while the panel is open.
export function useReminders(user:string|undefined, enabled:boolean) {
  const [due,setDue] = useState<Entry[]>([]);
  const announced = useRef<Set<string>>(new Set(readStored<string[]>(remindedKey,[])));
  const check = useCallback(async () => {
    if (!enabled || !user || !db) return;
    const {data} = await db.from('organizer').select('*').eq('author',user).in('status',open)
      .not('remind_at','is',null).lte('remind_at',new Date().toISOString()).order('remind_at').limit(20);
    if (!data) return;
    setDue(data);
    const fresh = data.filter(entry => !announced.current.has(entry.id+entry.remind_at));
    if (!fresh.length) return;
    chime();
    if ('Notification' in window && Notification.permission === 'granted') {
      for (const entry of fresh) new Notification('Recordatorio · '+entry.title,{body:entry.body || 'Q’Cachapas',tag:entry.id});
    }
    for (const entry of fresh) announced.current.add(entry.id+entry.remind_at);
    saveStored(remindedKey,[...announced.current].slice(-200));
  },[user,enabled]);
  useEffect(() => {
    void check();
    const timer = window.setInterval(check,30000);
    window.addEventListener(reminderEvent,check);
    return () => {window.clearInterval(timer);window.removeEventListener(reminderEvent,check);};
  },[check]);
  async function update(entry:Entry, changes:Partial<Entry>) {
    await client().from('organizer').update(changes).eq('id',entry.id);
    window.dispatchEvent(new Event(reminderEvent));
  }
  return {
    due,
    done:(entry:Entry) => update(entry,{status:'completed'}),
    snooze:(entry:Entry) => update(entry,{remind_at:new Date(Date.now()+3600000).toISOString()}),
  };
}

export function ReminderBanner({reminders,onOpen}:{reminders:ReturnType<typeof useReminders>; onOpen:()=>void}) {
  if (!reminders.due.length) return null;
  return <div className="reminder-banner" role="alert">
    {reminders.due.slice(0,3).map(entry => <div key={entry.id} className="reminder-item">
      <span aria-hidden="true">⏰</span>
      <strong>{entry.title}</strong>
      <div className="inline">
        <button type="button" onClick={() => void reminders.done(entry)}>Hecho</button>
        <button type="button" className="secondary" onClick={() => void reminders.snooze(entry)}>En 1 hora</button>
      </div>
    </div>)}
    {reminders.due.length > 3 && <button type="button" className="text-button" onClick={onOpen}>Ver los {reminders.due.length} recordatorios</button>}
  </div>;
}
