begin;

-- Weekly opening hours drive the storefront's open/closed state and limit
-- immediate and scheduled web orders. Index 0 is Sunday, matching
-- extract(dow). A day is null when closed; a close time earlier than the open
-- time continues past midnight. An empty array keeps the previous behaviour.
create function public.valid_opening_hours(value jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(value) = 'array' and (jsonb_array_length(value) = 0 or (
    jsonb_array_length(value) = 7 and not exists(
      select 1 from jsonb_array_elements(value) day
      where jsonb_typeof(day) <> 'null' and not (
        jsonb_typeof(day) = 'object'
        and coalesce(day->>'open','') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        and coalesce(day->>'close','') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        and day->>'open' <> day->>'close'
      ))))
$$;

alter table public.business add column opening_hours jsonb not null default '[]'::jsonb
  check (public.valid_opening_hours(opening_hours));

create function public.business_open_at(p_at timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select case when jsonb_array_length(b.opening_hours) = 0 then true else exists(
    select 1 from (values
      (extract(dow from local.at)::integer, false),
      ((extract(dow from local.at)::integer + 6) % 7, true)
    ) as days(dow, previous)
    cross join lateral (select b.opening_hours->days.dow as day) entry
    where jsonb_typeof(entry.day) = 'object' and (
      (not days.previous and (entry.day->>'open')::time < (entry.day->>'close')::time
        and local.at::time >= (entry.day->>'open')::time and local.at::time < (entry.day->>'close')::time)
      or (not days.previous and (entry.day->>'open')::time > (entry.day->>'close')::time
        and local.at::time >= (entry.day->>'open')::time)
      or (days.previous and (entry.day->>'open')::time > (entry.day->>'close')::time
        and local.at::time < (entry.day->>'close')::time)
    )) end
  from public.business b cross join lateral (select p_at at time zone b.timezone as at) local
$$;
revoke all on function public.business_open_at(timestamptz) from public;

create or replace function public.place_web_order(
  p_key uuid, p_mode text, p_customer text, p_phone text, p_table text,
  p_notes text, p_lines jsonb, p_details jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sale public.orders;
  business_row public.business;
  result jsonb;
  address text := nullif(trim(p_details->>'address'),'');
  landmark text := nullif(trim(p_details->>'landmark'),'');
  latitude numeric;
  longitude numeric;
  local_slot text := nullif(p_details->>'schedule_local','');
  scheduled timestamptz;
  payment text := p_details->>'payment';
  payment_instructions text;
  tender_currency text;
  tender_amount numeric;
  rate numeric;
  fee numeric := 0;
  total_due numeric;
  -- 0412… and +58 412… are the same WhatsApp number: compare the last 10 digits.
  phone_digits text := right(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'),10);
  forwarded text;
  client inet;
begin
  if p_key is null or p_mode is null or p_mode not in ('pickup','table','delivery')
    or jsonb_typeof(p_details) is distinct from 'object' then
    raise exception 'Revisa los datos del pedido';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key::text,0));
  select * into sale from public.orders where request_key=p_key and source='web';
  if found then
    return jsonb_build_object('number',sale.number,'tracking_key',sale.tracking_key,'total',sale.total);
  end if;

  select * into strict business_row from public.business where id for share;
  if length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g')) not between 10 and 15 then
    raise exception 'Escribe un número de WhatsApp válido';
  end if;

  -- Per-customer limits run before the shared backstop in place_order_core, so a
  -- single sender cannot use up the capacity that real customers need.
  begin
    -- Prefer the address set by the edge proxy; shared mobile connections are
    -- common, so the per-connection limit stays generous.
    forwarded := nullif(trim(coalesce(current_setting('request.headers',true)::json->>'cf-connecting-ip',
      split_part(current_setting('request.headers',true)::json->>'x-forwarded-for',',',1))),'');
    client := forwarded::inet;
  exception when others then client := null;
  end;
  perform pg_catalog.pg_advisory_xact_lock(101891, 2);
  if (select count(*) from public.orders where source='web' and created_at > now()-interval '15 minutes'
      and right(regexp_replace(coalesce(phone,''),'[^0-9]','','g'),10) = phone_digits) >= 3 then
    raise exception 'Ya recibimos varios pedidos con este WhatsApp. Espera unos minutos o escríbenos';
  end if;
  if client is not null and (select count(*) from public.orders where source='web'
      and created_at > now()-interval '15 minutes' and client_ip = client) >= 10 then
    raise exception 'Recibimos varios pedidos desde esta conexión. Espera unos minutos o escríbenos';
  end if;
  if p_mode='delivery' then
    if (business_row.checkout->>'delivery_enabled')::boolean is distinct from true then
      raise exception 'El delivery ya no está disponible';
    end if;
    if coalesce(length(address),0) not between 5 and 240 or length(landmark) > 160 then
      raise exception 'Revisa la dirección y el punto de referencia';
    end if;
    fee := coalesce((business_row.checkout->>'delivery_fee')::numeric,0);
    if fee not between 0 and 9999.99 or fee <> round(fee,2) then
      raise exception 'El delivery no está disponible en este momento';
    end if;
    latitude := (p_details->>'latitude')::numeric;
    longitude := (p_details->>'longitude')::numeric;
    if (latitude is null) <> (longitude is null) or latitude not between -90 and 90
       or longitude not between -180 and 180 then
      raise exception 'Ubicación inválida';
    end if;
  else
    address := null; landmark := null;
  end if;
  if (p_details->>'expected_fee')::numeric is distinct from fee then
    raise exception 'Cambió el costo de entrega. Revisa el total antes de confirmar';
  end if;

  if local_slot is not null then
    if (business_row.checkout->>'schedule_enabled')::boolean is distinct from true or p_mode='table' then
      raise exception 'Esta modalidad no admite pedidos programados';
    end if;
    if local_slot !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
      raise exception 'Elige una fecha y hora válidas';
    end if;
    begin
      scheduled := local_slot::timestamp at time zone business_row.timezone;
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception 'Elige una fecha y hora válidas';
    end;
    if scheduled < now()+interval '10 minutes' or scheduled > now()+interval '7 days' then
      raise exception 'Programa el pedido entre 10 minutos y 7 días desde ahora';
    end if;
  end if;
  if scheduled is null and not public.business_open_at(now()) then
    raise exception 'Estamos cerrados en este momento. Programa tu pedido para cuando abramos';
  elsif scheduled is not null and not public.business_open_at(scheduled) then
    raise exception 'Elige una hora dentro de nuestro horario';
  end if;

  if payment is null or not (
    payment='cash' or
    (payment='terminal' and p_mode<>'delivery' and coalesce((business_row.checkout->>'terminal_enabled')::boolean,false)) or
    (payment='transfer' and coalesce(length(trim(business_row.checkout->>'transfer_instructions')),0)>0) or
    (payment='binance' and coalesce(length(trim(business_row.checkout->>'binance_instructions')),0)>0)
  ) then
    raise exception 'Selecciona un método de pago disponible';
  end if;
  rate := (business_row.checkout->>'ves_rate')::numeric;
  if rate is not null and rate not between 0.0001 and 100000000 then rate := null; end if;
  payment_instructions := case payment
    when 'transfer' then left(business_row.checkout->>'transfer_instructions',500)
    when 'binance' then left(business_row.checkout->>'binance_instructions',500)
  end;

  if payment='cash' then
    tender_currency := p_details->>'cash_currency';
    if tender_currency is null or tender_currency not in ('USD','VES') or (tender_currency='VES' and rate is null) then
      raise exception 'Selecciona una moneda válida para el efectivo';
    end if;
    tender_amount := (p_details->>'cash_amount')::numeric;
    if tender_amount is not null and (tender_amount not between 0 and 999999999999.99 or tender_amount <> round(tender_amount,2)) then
      raise exception 'Revisa el monto del efectivo';
    end if;
  end if;
  if (payment='transfer' or tender_currency='VES') and (p_details->>'expected_rate')::numeric is distinct from rate then
    raise exception 'Cambió la tasa en bolívares. Revisa el total antes de confirmar';
  end if;

  result := public.place_order_core(p_key,'web',case when p_mode='delivery' then 'pickup' else p_mode end,
    p_customer,trim(p_phone),case when p_mode='table' then p_table else null end,p_notes,p_lines);
  total_due := (result->>'total')::numeric + fee;
  if tender_amount < round(total_due * case when tender_currency='VES' then rate else 1 end,2) then
    raise exception 'El efectivo indicado debe cubrir el total del pedido';
  end if;
  update public.orders set mode=p_mode,total=total_due,client_ip=client,checkout_details=jsonb_strip_nulls(jsonb_build_object(
    'address',address,'landmark',landmark,'latitude',latitude,'longitude',longitude,'delivery_fee',fee,
    'scheduled_at',scheduled,'payment',payment,'payment_instructions',payment_instructions,
    'cash_currency',tender_currency,'cash_amount',tender_amount,'ves_rate',rate
  )) where request_key=p_key;
  return result || jsonb_build_object('total',total_due);
end $$;
revoke all on function public.place_web_order(uuid,text,text,text,text,text,jsonb,jsonb) from public;
grant execute on function public.place_web_order(uuid,text,text,text,text,text,jsonb,jsonb) to anon, authenticated;

commit;
