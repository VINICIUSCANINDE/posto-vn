type Email = { to: string; subject: string; text: string; html: string };

export async function sendEmail(email: Email) {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === 'production') throw new Error('RESEND_API_KEY não configurada.');
    console.info(`[email de desenvolvimento] Para: ${email.to}\nAssunto: ${email.subject}\n${email.text}`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || 'Controle de Transporte <onboarding@resend.dev>',
      to: [email.to],
      subject: email.subject,
      text: email.text,
      html: email.html,
    }),
  });
  if (!res.ok) throw new Error(`Falha ao enviar e-mail (${res.status}): ${await res.text()}`);
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// Sem a chave ou sem um remetente de domínio verificado, o Resend não entrega para a equipe.
export const emailReady = () => process.env.NODE_ENV !== 'production' || Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export const RESET_MINUTES = 10;

export function resetCodeEmail(name: string, code: string): Omit<Email, 'to'> {
  return {
    subject: 'Código para criar nova senha · Controle de Transporte',
    text: `Olá, ${name}.\n\nSeu código para criar uma nova senha no Controle de Transporte é:\n\n${code}\n\nEle vale por ${RESET_MINUTES} minutos. Não passe este código para ninguém.\n\nSe você não pediu, ignore este e-mail; sua senha continua a mesma.`,
    html: `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#14231c;max-width:480px">
<p>Olá, ${escape(name)}.</p>
<p>Seu código para criar uma nova senha no <strong>Controle de Transporte</strong> é:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:16px 0">${escape(code)}</p>
<p>Ele vale por ${RESET_MINUTES} minutos. Não passe este código para ninguém.</p>
<p style="color:#56655c;font-size:13px">Se você não pediu, ignore este e-mail; sua senha continua a mesma.</p>
</div>`,
  };
}
