-- Many phones here have no working SIM (not PTA approved), so SMS alone is not enough.
-- Every emergency contact also gets a WhatsApp message, sent by the server.
create function whatsapp_too() returns trigger language plpgsql security definer set search_path = public as $$ begin
  insert into notifications(phone, title, body, kind, urgent) values (new.phone, 'Khairiyat', new.body, 'whatsapp', true);
  return null;
exception when others then return null; -- must never stop the SMS
end $$;
revoke all on function whatsapp_too() from public, anon, authenticated;
create trigger whatsapp_too after insert on sms_jobs for each row when (new.status = 'queued') execute function whatsapp_too();
