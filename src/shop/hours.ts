import type {Business} from '../model';

// Weekly opening hours, mirroring public.business_open_at. Index 0 is Sunday.
export type DayHours = {open:string; close:string} | null;
export type OpeningHours = DayHours[];

export const weekdays = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];

const formatters = new Map<string,Intl.DateTimeFormat>();
function localParts(date:Date, timezone:string) {
  let format = formatters.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US',{timeZone:timezone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    formatters.set(timezone,format);
  }
  const parts = format.formatToParts(date);
  const part = (type:string) => parts.find(item => item.type === type)?.value ?? '';
  return {dow:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(part('weekday')),minutes:Number(part('hour'))*60+Number(part('minute'))};
}

const toMinutes = (time:string) => Number(time.slice(0,2))*60 + Number(time.slice(3,5));

export const configured = (hours:OpeningHours|undefined): hours is OpeningHours => Array.isArray(hours) && hours.length === 7;

export function isOpenAt(date:Date, hours:OpeningHours|undefined, timezone:string) {
  if (!configured(hours)) return true;
  const {dow,minutes} = localParts(date,timezone);
  const today = hours[dow];
  if (today) {
    const open = toMinutes(today.open), close = toMinutes(today.close);
    if (open < close ? minutes >= open && minutes < close : minutes >= open) return true;
  }
  const previous = hours[(dow+6)%7];
  return Boolean(previous && toMinutes(previous.open) > toMinutes(previous.close) && minutes < toMinutes(previous.close));
}

const step = 15*60000;

// Next moment the store opens, scanning in 15-minute steps for up to a week.
export function nextOpening(from:Date, hours:OpeningHours|undefined, timezone:string) {
  if (!configured(hours)) return null;
  let time = Math.ceil(from.getTime()/step)*step;
  for (let i = 0; i < 7*96; i++, time += step) if (isOpenAt(new Date(time),hours,timezone)) return new Date(time);
  return null;
}

// Closing moment of the current window, if the store is open now.
export function closingTime(from:Date, hours:OpeningHours|undefined, timezone:string) {
  if (!configured(hours) || !isOpenAt(from,hours,timezone)) return null;
  let time = Math.ceil((from.getTime()+1)/60000/15)*step;
  for (let i = 0; i < 2*96; i++, time += step) if (!isOpenAt(new Date(time),hours,timezone)) return new Date(time);
  return null;
}

// Scheduling slots inside opening hours, from 15 minutes ahead and within the
// seven days that place_web_order accepts.
export function scheduleSlots(now:Date, hours:OpeningHours|undefined, timezone:string, days=3) {
  const start = Math.ceil((now.getTime()+15*60000)/step)*step;
  const end = now.getTime() + Math.min(days,7)*86400000 - 60000;
  const slots:Date[] = [];
  for (let time = start; time <= end; time += step) if (isOpenAt(new Date(time),hours,timezone)) slots.push(new Date(time));
  return slots;
}

export function dayLabel(date:Date, now:Date, timezone:string) {
  const key = (value:Date) => new Intl.DateTimeFormat('sv-SE',{timeZone:timezone,dateStyle:'short'}).format(value);
  if (key(date) === key(now)) return 'Hoy';
  if (key(date) === key(new Date(now.getTime()+86400000))) return 'Mañana';
  const text = new Intl.DateTimeFormat('es-VE',{timeZone:timezone,weekday:'long',day:'numeric',month:'short'}).format(date);
  return text.charAt(0).toUpperCase()+text.slice(1);
}

export const clock = (date:Date, timezone:string) =>
  new Intl.DateTimeFormat('es-VE',{timeZone:timezone,hour:'numeric',minute:'2-digit'}).format(date);

// Short sentence for the storefront: "Cierra a las 10:00 p. m." or "Abrimos mañana a las 7:00 a. m."
export function hoursStatus(now:Date, hours:OpeningHours|undefined, timezone:string) {
  if (!configured(hours)) return null;
  if (isOpenAt(now,hours,timezone)) {
    const closing = closingTime(now,hours,timezone);
    return {open:true,text:closing ? 'Cierra a las '+clock(closing,timezone) : 'Abierto'};
  }
  const opening = nextOpening(now,hours,timezone);
  if (!opening) return {open:false,text:'Cerrado por ahora'};
  const day = dayLabel(opening,now,timezone);
  return {open:false,text:'Abrimos '+(day === 'Hoy' || day === 'Mañana' ? day.toLowerCase() : 'el '+day.toLowerCase())+' a las '+clock(opening,timezone)};
}

// "Lun a Vie · 7:00 a. m. – 10:00 p. m. · Dom cerrado" style summary.
export function hoursSummary(hours:OpeningHours|undefined) {
  if (!configured(hours)) return null;
  const order = [1,2,3,4,5,6,0];
  const short = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const text = (day:DayHours) => day ? fmt(day.open)+' – '+fmt(day.close) : 'cerrado';
  const fmt = (time:string) => clock(new Date(Date.UTC(2026,0,5,Number(time.slice(0,2)),Number(time.slice(3,5)))),'UTC');
  const runs:{from:number;to:number;value:string}[] = [];
  for (const dow of order) {
    const value = text(hours[dow]);
    const last = runs[runs.length-1];
    if (last && last.value === value) last.to = dow; else runs.push({from:dow,to:dow,value});
  }
  return runs.map(run => (run.from === run.to ? short[run.from] : short[run.from]+' a '+short[run.to])+' · '+run.value).join(' | ');
}

// Text shown to visitors: the free-form hours if set, else the weekly summary.
export function hoursText(business:Business) {
  return business.hours || hoursSummary(business.opening_hours);
}
