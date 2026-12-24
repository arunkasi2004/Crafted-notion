import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

function parseSender(fromHeader: string): { name: string; email: string } {
  const match = fromHeader.match(/^\s*(.+?)\s*<([^>]+)>\s*$/);
  if (match) {
    return { name: match[1].trim() || 'Crafted Notion', email: match[2].trim() };
  }
  return { name: 'Crafted Notion', email: fromHeader.trim() || 'onboarding@resend.dev' };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';
  const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const brevoApiKey = Deno.env.get('BREVO_API_KEY') ?? '';
  const fromEmail = Deno.env.get('MAIL_FROM') ?? 'Crafted Notion <onboarding@resend.dev>';
  const brevoSender = parseSender(fromEmail);
  const dailyCap = Number(Deno.env.get('EMAIL_DAILY_CAP') ?? '90');

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is misconfigured' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const reqCronSecret = req.headers.get('x-cron-secret') ?? '';
  let authorized = false;

  if (bearer && bearer === serviceRoleKey) {
    authorized = true;
  } else if (cronSecret && reqCronSecret && reqCronSecret === cronSecret) {
    authorized = true;
  } else if (bearer && anonKey) {
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${bearer}` } },
      auth: { persistSession: false },
    });
    const { data: userData } = await callerClient.auth.getUser();
    if (userData.user) {
      authorized = true;
    } else if (!cronSecret && bearer === anonKey) {
      // Backwards compatibility when CRON_SECRET has not yet been provisioned
      authorized = true;
    }
  }

  if (!authorized) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  if (!resendApiKey && !brevoApiKey) {
    return jsonResponse({
      ok: true,
      sent: 0,
      message: 'No email provider secret configured; emails remain queued safely.',
    });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const { count: sentToday } = await admin
    .from('email_queue')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'sent')
    .gte('sent_at', startOfDay.toISOString());

  const remaining = Math.max(0, dailyCap - (sentToday ?? 0));
  if (remaining === 0) {
    return jsonResponse({ ok: true, sent: 0, message: 'Daily free-tier email cap reached' });
  }

  const { data: queue } = await admin
    .from('email_queue')
    .select('*')
    .eq('status', 'pending')
    .lte('scheduled_for', new Date().toISOString())
    .lt('attempts', 3)
    .order('scheduled_for', { ascending: true })
    .limit(Math.min(20, remaining));

  let sentCount = 0;

  for (const row of queue ?? []) {
    try {
      let ok = false;
      let errText = '';

      if (resendApiKey) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendApiKey}`,
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [row.recipient_email],
            subject: row.subject,
            html: row.body_html,
            text: row.body_text,
          }),
        });
        ok = res.ok;
        if (!ok) errText = await res.text();
      }

      if (!ok && brevoApiKey) {
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-key': brevoApiKey,
          },
          body: JSON.stringify({
            sender: brevoSender,
            to: [{ email: row.recipient_email }],
            subject: row.subject,
            htmlContent: row.body_html,
            textContent: row.body_text,
          }),
        });
        ok = res.ok;
        if (!ok) errText = await res.text();
      }

      if (ok) {
        sentCount++;
        await admin
          .from('email_queue')
          .update({
            status: 'sent',
            sent_at: new Date().toISOString(),
            attempts: (row.attempts ?? 0) + 1,
          })
          .eq('id', row.id);
      } else {
        const nextAttempts = (row.attempts ?? 0) + 1;
        await admin
          .from('email_queue')
          .update({
            status: nextAttempts >= 3 ? 'failed' : 'pending',
            attempts: nextAttempts,
            last_error: errText.slice(0, 500),
          })
          .eq('id', row.id);
      }
    } catch (err) {
      const nextAttempts = (row.attempts ?? 0) + 1;
      await admin
        .from('email_queue')
        .update({
          status: nextAttempts >= 3 ? 'failed' : 'pending',
          attempts: nextAttempts,
          last_error: err instanceof Error ? err.message : 'Unknown error',
        })
        .eq('id', row.id);
    }
  }

  return jsonResponse({ ok: true, sent: sentCount });
});
