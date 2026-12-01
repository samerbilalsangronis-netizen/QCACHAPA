begin;

-- Administrative dashboard for a date range in the business time zone, with
-- the same-length period immediately before it for comparison. Money comes
-- from payments (what was collected); product, channel and timing figures
-- come from orders created in the range that were not cancelled.
create function public.dashboard(p_start date, p_end date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  zone text;
  start_at timestamptz;
  end_at timestamptz;
  previous_start timestamptz;
  days integer;
begin
  if coalesce(public.staff_role(),'') <> 'admin' then raise exception 'Sin permiso'; end if;
  if p_start is null or p_end is null or p_end < p_start or p_end - p_start > 366 then raise exception 'Rango inválido'; end if;
  select timezone into zone from public.business;
  days := p_end - p_start + 1;
  start_at := p_start::timestamp at time zone zone;
  end_at := (p_end + 1)::timestamp at time zone zone;
  previous_start := (p_start - days)::timestamp at time zone zone;

  return (
    with period(name, low, high) as (values ('current', start_at, end_at), ('previous', previous_start, start_at)),
    totals as (
      select p.name,
        coalesce((select sum(amount) from public.payments where created_at >= p.low and created_at < p.high),0) as sales,
        (select count(*) from public.payments where created_at >= p.low and created_at < p.high) as paid,
        (select count(*) from public.orders where created_at >= p.low and created_at < p.high and status <> 'cancelled') as orders,
        (select count(*) from public.orders where created_at >= p.low and created_at < p.high and status = 'cancelled') as cancelled,
        (select round(avg(extract(epoch from ready.created_at - confirmed.created_at)/60)::numeric,1)
          from public.orders o
          join lateral (select min(created_at) created_at from public.order_events where order_id = o.id and status = 'confirmed') confirmed on true
          join lateral (select min(created_at) created_at from public.order_events where order_id = o.id and status = 'ready') ready on true
          where o.created_at >= p.low and o.created_at < p.high and ready.created_at > confirmed.created_at) as kitchen_minutes
      from period p
    ),
    live as (
      select o.* from public.orders o where o.created_at >= start_at and o.created_at < end_at and o.status <> 'cancelled'
    ),
    lines as (
      select l.* from public.order_lines l join live on live.id = l.order_id
    )
    select jsonb_build_object(
      'days', days,
      'current', (select to_jsonb(t) - 'name' from totals t where name = 'current'),
      'previous', (select to_jsonb(t) - 'name' from totals t where name = 'previous'),
      'active', (select count(*) from public.orders where status in ('received','confirmed','preparing','ready')),
      'open_shifts', (select count(*) from public.shifts where closed_at is null),
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object('day', d.day, 'sales', coalesce(s.sales,0), 'orders', coalesce(c.orders,0)) order by d.day)
        from generate_series(p_start, p_end, interval '1 day') as d(day)
        left join (select (created_at at time zone zone)::date as day, sum(amount) sales from public.payments
          where created_at >= start_at and created_at < end_at group by 1) s on s.day = d.day::date
        left join (select (created_at at time zone zone)::date as day, count(*) orders from live group by 1) c on c.day = d.day::date
      ),'[]'::jsonb),
      'hourly', (
        select jsonb_agg(jsonb_build_object('hour', h.hour, 'orders', coalesce(c.orders,0), 'sales', coalesce(c.sales,0)) order by h.hour)
        from generate_series(0,23) as h(hour)
        left join (select extract(hour from created_at at time zone zone)::integer as hour, count(*) orders, sum(total) sales
          from live group by 1) c on c.hour = h.hour
      ),
      'products', coalesce((
        select jsonb_agg(row_to_json(p) order by p.quantity desc, p.revenue desc) from (
          select name, sum(quantity)::integer quantity, sum(price * quantity) revenue
          from lines group by name order by 2 desc, 3 desc limit 8) p
      ),'[]'::jsonb),
      'extras', coalesce((
        select jsonb_agg(row_to_json(e) order by e.quantity desc) from (
          select option->>'label' as name, sum(l.quantity)::integer quantity, sum((option->>'price')::numeric * l.quantity) revenue
          from lines l cross join lateral jsonb_array_elements(l.options) option
          where option->>'kind' = 'extra'
          group by 1 order by 2 desc limit 8) e
      ),'[]'::jsonb),
      'channels', coalesce((select jsonb_object_agg(source, jsonb_build_object('orders', n, 'sales', amount)) from
        (select source, count(*) n, sum(total) amount from live group by source) c),'{}'::jsonb),
      'modes', coalesce((select jsonb_object_agg(mode, n) from (select mode, count(*) n from live group by mode) m),'{}'::jsonb),
      'methods', coalesce((select jsonb_object_agg(method, amount) from
        (select method, sum(amount) amount from public.payments where created_at >= start_at and created_at < end_at group by method) m),'{}'::jsonb),
      'cancel_reasons', coalesce((
        select jsonb_agg(row_to_json(r) order by r.count desc) from (
          select coalesce(nullif(trim(e.reason),''),'Sin motivo') reason, count(*)::integer count
          from public.order_events e join public.orders o on o.id = e.order_id
          where e.status = 'cancelled' and o.created_at >= start_at and o.created_at < end_at
          group by 1 order by 2 desc limit 5) r
      ),'[]'::jsonb),
      'customers', (
        with buyers as (
          select right(regexp_replace(phone,'[^0-9]','','g'),10) phone, count(*) n
          from live where source = 'web' and phone is not null and length(regexp_replace(phone,'[^0-9]','','g')) >= 10
          group by 1
        )
        select jsonb_build_object(
          'total', count(*),
          'returning', count(*) filter (where n > 1 or exists(
            select 1 from public.orders earlier where earlier.source = 'web' and earlier.status <> 'cancelled'
              and earlier.created_at < start_at and right(regexp_replace(coalesce(earlier.phone,''),'[^0-9]','','g'),10) = buyers.phone))
        ) from buyers
      )
    )
  );
end $$;
revoke all on function public.dashboard(date,date) from public;
grant execute on function public.dashboard(date,date) to authenticated;

commit;
