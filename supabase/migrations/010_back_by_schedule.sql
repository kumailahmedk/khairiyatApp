-- Its own job, so a problem here cannot stop the SOS checks.
select cron.schedule('khairiyat-outings', '* * * * *', 'select public.check_outings()');
