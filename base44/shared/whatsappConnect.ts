// Resolves the agent's live WhatsApp number and a FRESH activation code by
// following the agent connect URL redirect, then builds a direct wa.me link
// that opens the bot conversation with the client's personal code already
// typed into the message — the client never has to sign in to the app first.
//
// The activation code (B44-XXXXXXXX) is one-time and never stored: every
// generated link carries a new one. The number and the code come from the SAME
// resolve, because the platform hands out a number together with its code — a
// link built from a cached number fails with "code not found" on the platform
// side, so a cached number is used for display only, never for a link.

export const WHATSAPP_AGENT_NAME = 'expense_tracker';

export async function resolveWhatsappConnect(base44: any) {
  let phone = '';
  let activationCode = '';

  try {
    const connectUrl = base44.agents.getWhatsAppConnectURL(WHATSAPP_AGENT_NAME);
    const resp = await fetch(connectUrl, { redirect: 'manual' });
    const location = resp.headers.get('location') || '';
    phone = (location.match(/wa\.me\/(\d+)/) || [])[1] || '';
    const textMatch = location.match(/[?&]text=([^&]+)/);
    if (textMatch) {
      const decoded = decodeURIComponent(textMatch[1]);
      activationCode = (decoded.match(/B44-[A-Z0-9]{6,}/i) || [])[0] || '';
    }
  } catch { /* fall through to the cached number for display */ }

  // A live resolve is the only trustworthy source — keep the cached number in
  // step with it so the admin screens never show an old number.
  if (phone && activationCode) {
    try {
      const existing = await base44.asServiceRole.entities.SiteSettings.filter({ key: 'whatsapp_bot_phone' });
      if (existing[0]?.value !== phone) {
        if (existing[0]) {
          await base44.asServiceRole.entities.SiteSettings.update(existing[0].id, { value: phone });
        } else {
          await base44.asServiceRole.entities.SiteSettings.create({ key: 'whatsapp_bot_phone', value: phone });
        }
      }
    } catch { /* non-critical */ }
  }

  if (!phone) {
    try {
      const cached = await base44.asServiceRole.entities.SiteSettings.filter({ key: 'whatsapp_bot_phone' });
      phone = cached[0]?.value || '';
    } catch { /* ignore */ }
  }

  return { phone, activationCode, live: !!activationCode };
}

// Message the client's WhatsApp opens with — the same format the bot already
// parses: activation code + personal code.
export function buildDirectWhatsappLink(phone: string, activationCode: string, personalCode: string) {
  const lines = ['Send this message to connect and start chatting!'];
  if (activationCode) lines.push('', `Activation code: ${activationCode}`);
  if (personalCode) lines.push('', `קוד אישי : ${personalCode}`);
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}