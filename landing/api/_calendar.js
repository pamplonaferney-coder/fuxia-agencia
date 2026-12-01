// Helper interno (_calendar.js) — Agendamiento en Google Calendar (Lun–Vie, 2:00 p. m. a 3:00 p. m. Colombia)
// No expone datos internos ni correos privados; confirma cita + entrega WhatsApp Business +57 323 531 5015.

const HUMAN_WA_DISPLAY = '+57 323 531 5015';
const HUMAN_WA_LINK = 'https://wa.me/573235315015';
const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_SESSIONS = 500;

const DAYS_ES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const MONTH_NAME_TO_NUM = {
  ene: 1, enero: 1,
  feb: 2, febrero: 2,
  mar: 3, marzo: 3,
  abr: 4, abril: 4,
  may: 5, mayo: 5,
  jun: 6, junio: 6,
  jul: 7, julio: 7,
  ago: 8, agosto: 8,
  sep: 9, sept: 9, septiembre: 9,
  oct: 10, octubre: 10,
  nov: 11, noviembre: 11,
  dic: 12, diciembre: 12
};

const WEEKDAY_MAP = [
  { re: /\blunes\b/i, dow: 1 },
  { re: /\bmartes\b/i, dow: 2 },
  { re: /\bmi[eé]rcoles\b/i, dow: 3 },
  { re: /\bjueves\b/i, dow: 4 },
  { re: /\bviernes\b/i, dow: 5 },
  { re: /\bs[aá]bado\b/i, dow: 6 },
  { re: /\bdomingo\b/i, dow: 0 }
];

const bookingSessions = new Map();

function toBogotaParts(utcMs) {
  const shifted = new Date(utcMs + BOGOTA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    dow: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCHours() >= 0 ? shifted.getUTCMinutes() : 0
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function buildBogotaIso(year, month, day, hour, minute) {
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:00-05:00`;
}

function formatBogotaLabel(year, month, day, hour, minute) {
  const utcMs = Date.parse(buildBogotaIso(year, month, day, hour, minute));
  const parts = toBogotaParts(utcMs);
  const h12 = parts.hour > 12 ? parts.hour - 12 : parts.hour;
  return `${DAYS_ES[parts.dow]} ${parts.day} ${MONTHS_ES[parts.month - 1]} a las ${h12}:${pad2(parts.minute)} p. m.`;
}

function tryAddDaySlots(slots, p, minStartMs, maxSlots) {
  for (const [h, m] of [[14, 0], [14, 30]]) {
    if (slots.length >= maxSlots) return;
    const startIso = buildBogotaIso(p.year, p.month, p.day, h, m);
    const startMs = Date.parse(startIso);
    if (startMs <= minStartMs) continue;
    const endParts = toBogotaParts(startMs + 30 * 60 * 1000);
    const endIso = buildBogotaIso(endParts.year, endParts.month, endParts.day, endParts.hour, endParts.minute);
    slots.push({ startIso, endIso, label: formatBogotaLabel(p.year, p.month, p.day, h, m) });
  }
}

function computeLocalFallbackSlots(nowMs = Date.now(), maxSlots = 4) {
  const slots = [];
  const minStartMs = nowMs + 15 * 60 * 1000;
  for (let offset = 0; offset < 10 && slots.length < maxSlots; offset++) {
    const p = toBogotaParts(nowMs + offset * 24 * 60 * 60 * 1000);
    if (p.dow !== 0 && p.dow !== 6) {
      tryAddDaySlots(slots, p, minStartMs, maxSlots);
    }
  }
  return slots;
}

function isValidEmailPart(str, allowPlus) {
  if (!str || str.length > 64 || str.startsWith('.') || str.endsWith('.') || str.includes('..')) return false;
  for (let i = 0; i < str.length; i++) {
    const c = str.codePointAt(i);
    const isAlphaNum = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    const isExtra = c === 46 || c === 45 || c === 95 || (allowPlus && (c === 43 || c === 37));
    if (!isAlphaNum && !isExtra) return false;
  }
  return true;
}

function trimOuterDots(str) {
  let start = 0;
  let end = str.length;
  while (start < end && str[start] === '.') start++;
  while (end > start && str[end - 1] === '.') end--;
  return str.slice(start, end);
}

function extractEmail(text) {
  const tokens = String(text || '').slice(0, 500).split(/[\s,;<>()"'[\]:]+/);
  for (const raw of tokens) {
    const clean = trimOuterDots(raw);
    const at = clean.indexOf('@');
    if (at <= 0 || at !== clean.lastIndexOf('@')) continue;
    const local = clean.slice(0, at);
    const domain = clean.slice(at + 1);
    const dot = domain.lastIndexOf('.');
    const tld = dot > 0 ? domain.slice(dot + 1) : '';
    if (isValidEmailPart(local, true) && isValidEmailPart(domain, false) && tld.length >= 2 && tld.length <= 12) {
      return clean.toLowerCase();
    }
  }
  return '';
}

function isBookingIntent(text) {
  const q = String(text || '');
  return /\b(agendar|agendemos|agenda\b|cita\b|reuni[oó]n|videollamada|llamada\s+de\s+diagn[oó]stico|diagn[oó]stico\s+gratis|programar\s+(una\s+)?(cita|reuni[oó]n|llamada)|reservar\s+(espacio|cita|cupo)|google\s+calendar|calendario)\b/i.test(q);
}

function isHumanHandoffIntent(text) {
  const q = String(text || '');
  return /\b(hablar\s+con\s+(un\s+|una\s+)?(asesor|humano|persona|alguien|encargado)|n[uú]mero\s+(directo|de\s+whatsapp|oficial|de\s+contacto)|p[aá]same\s+(tu|el)\s+(n[uú]mero|whatsapp)|quiero\s+(contratar|empezar|arrancar|comprar|pagar)|c[oó]mo\s+(pago|contratamos|empezamos)|listo\s+hag[aá]mosle)\b/i.test(q);
}

function parseExplicitDate(q, nowParts) {
  const iso = q.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) {
    return { year: Number.parseInt(iso[1], 10), month: Number.parseInt(iso[2], 10), day: Number.parseInt(iso[3], 10) };
  }
  const esDate = q.match(/\b(\d{1,2})\s*(?:de\s+)?(ene(?:ro)?|feb(?:rero)?|mar(?:zo)?|abr(?:il)?|may(?:o)?|jun(?:io)?|jul(?:io)?|ago(?:sto)?|sep(?:t(?:iembre)?)?|oct(?:ubre)?|nov(?:iembre)?|dic(?:iembre)?)\b/i);
  if (!esDate) return null;
  const day = Number.parseInt(esDate[1], 10);
  const month = MONTH_NAME_TO_NUM[esDate[2].toLowerCase()];
  const year = month < nowParts.month ? nowParts.year + 1 : nowParts.year;
  return { year, month, day };
}

function parseWeekdayChoice(q, nowMs, nowParts) {
  for (const item of WEEKDAY_MAP) {
    if (!item.re.test(q)) continue;
    if (item.dow === 0 || item.dow === 6) {
      return { year: nowParts.year, month: nowParts.month, day: nowParts.day, dow: item.dow, isWeekend: true };
    }
    let delta = (item.dow - nowParts.dow + 7) % 7;
    const windowClosedToday = nowParts.hour > 14 || (nowParts.hour === 14 && nowParts.minute >= 40);
    if (delta === 0 && windowClosedToday) delta = 7;
    const p = toBogotaParts(nowMs + delta * 24 * 60 * 60 * 1000);
    return { year: p.year, month: p.month, day: p.day, dow: p.dow };
  }
  return null;
}

function parseDateChoice(text, nowMs) {
  const q = String(text || '').toLowerCase();
  const nowParts = toBogotaParts(nowMs);

  const explicit = parseExplicitDate(q, nowParts);
  if (explicit) {
    const probeMs = Date.parse(buildBogotaIso(explicit.year, explicit.month, explicit.day, 14, 0));
    if (Number.isNaN(probeMs)) return null;
    const p = toBogotaParts(probeMs);
    return { ...explicit, dow: p.dow };
  }
  if (/\bpasado\s+ma[nñ]ana\b/.test(q)) {
    const p = toBogotaParts(nowMs + 2 * 24 * 60 * 60 * 1000);
    return { year: p.year, month: p.month, day: p.day, dow: p.dow };
  }
  if (/\bma[nñ]ana\b/.test(q) && !/\bde\s+la\s+ma[nñ]ana\b/.test(q)) {
    const p = toBogotaParts(nowMs + 24 * 60 * 60 * 1000);
    return { year: p.year, month: p.month, day: p.day, dow: p.dow };
  }
  if (/\bhoy\b/.test(q)) {
    return { year: nowParts.year, month: nowParts.month, day: nowParts.day, dow: nowParts.dow };
  }
  return parseWeekdayChoice(q, nowMs, nowParts);
}

function parseColonTime(q, m24) {
  const h = Number.parseInt(m24[1], 10);
  const min = Number.parseInt(m24[2], 10);
  const hasPm = /\b(p\.?\s*m\.?|de\s+la\s+tarde)\b/.test(q);
  const shouldShiftPm = h >= 1 && h <= 11 && (hasPm || h === 2);
  const h24 = shouldShiftPm ? h + 12 : h;
  if (h24 === 14 && min <= 45) {
    const durationMin = min <= 30 ? 30 : (60 - min);
    return { valid: true, hour: 14, minute: min, durationMin };
  }
  return { valid: false, reason: 'outside_hours' };
}

function parseTimeChoice(text) {
  const q = String(text || '').toLowerCase();
  if (/\b(de|entre)\s*(las\s+)?2(?::00)?\s*(a|y)\s*(las\s+)?3\b/.test(q)) {
    return { valid: true, hour: 14, minute: 0, durationMin: 30 };
  }
  if (/\b2\s*y\s*media\b/.test(q)) {
    return { valid: true, hour: 14, minute: 30, durationMin: 30 };
  }
  if (/\b\d{1,2}(?::\d{2})?\s*(a\.?\s*m\.?|de\s+la\s+ma[nñ]ana|de\s+la\s+noche)\b/.test(q)) {
    return { valid: false, reason: 'outside_hours' };
  }
  const m24 = q.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m24) return parseColonTime(q, m24);

  const mSimple = q.match(/\b(?:a\s+las\s+|tipo\s+)?(\d{1,2})\s*(?:p\.?\s*m\.?|de\s+la\s+tarde)\b/) || q.match(/\ba\s+las\s+(\d{1,2})\b/);
  if (!mSimple) return null;
  const h = Number.parseInt(mSimple[1], 10);
  if (h === 2 || h === 14) return { valid: true, hour: 14, minute: 0, durationMin: 30 };
  return { valid: false, reason: 'outside_hours' };
}

function pruneExpiredSessions(nowMs) {
  if (bookingSessions.size < MAX_SESSIONS) return;
  for (const [k, v] of bookingSessions.entries()) {
    if (nowMs - v.updatedAt > SESSION_TTL_MS) bookingSessions.delete(k);
  }
}

function getSession(sessionKey, nowMs = Date.now()) {
  pruneExpiredSessions(nowMs);
  const existing = bookingSessions.get(sessionKey);
  if (existing && nowMs - existing.updatedAt <= SESSION_TTL_MS) {
    existing.updatedAt = nowMs;
    return existing;
  }
  const fresh = {
    bookingActive: false,
    dateChoice: null,
    timeChoice: null,
    email: '',
    clientName: '',
    businessInfo: '',
    turns: 0,
    updatedAt: nowMs
  };
  bookingSessions.set(sessionKey, fresh);
  return fresh;
}

function applyHistoryEntry(session, m, nowMs) {
  if (!m || typeof m.content !== 'string') return;
  if (m.role === 'assistant' && /2:00\s*p\.\s*m\.|correo\s+electr[oó]nico/i.test(m.content)) {
    session.bookingActive = true;
    return;
  }
  if (m.role !== 'user') return;
  if (isBookingIntent(m.content)) session.bookingActive = true;
  const em = extractEmail(m.content);
  if (em) session.email = em;
  const d = parseDateChoice(m.content, nowMs);
  if (d && !d.isWeekend && d.dow >= 1 && d.dow <= 5) session.dateChoice = d;
  const t = parseTimeChoice(m.content);
  if (t && t.valid) session.timeChoice = t;
}

function hydrateFromHistory(session, rawHistory, nowMs) {
  if (!Array.isArray(rawHistory)) return;
  for (const m of rawHistory.slice(-6)) {
    applyHistoryEntry(session, m, nowMs);
  }
}

async function callCalendarWebhook(payload) {
  const url = process.env.GOOGLE_CALENDAR_WEBHOOK_URL || '';
  const secret = process.env.CALENDAR_WEBHOOK_SECRET || '';
  if (!url || !secret) return { configured: false, ok: false };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8500);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret, ...payload }),
      redirect: 'follow',
      signal: ctl.signal
    });
    clearTimeout(timer);
    if (!r.ok) return { configured: true, ok: false, error: 'http_' + r.status };
    const data = await r.json();
    return { configured: true, ...data };
  } catch {
    clearTimeout(timer);
    return { configured: true, ok: false, error: 'network_error' };
  }
}

async function getSuggestedSlots(nowMs) {
  const res = await callCalendarWebhook({ action: 'check_slots' });
  if (res.ok && Array.isArray(res.slots) && res.slots.length > 0) {
    return res.slots.slice(0, 4);
  }
  return computeLocalFallbackSlots(nowMs, 4);
}

function formatSlotBullets(slots) {
  return slots.slice(0, 4).map((s) => `• ${s.label}`).join('\n');
}

function extractClientNameHint(text, fallbackName) {
  const m = String(text || '').match(/\b(?:soy|mi\s+nombre\s+es|me\s+llamo)\s+([A-ZÁÉÍÓÚÑa-záéíóúñ]{2,25}(?:\s+[A-ZÁÉÍÓÚÑa-záéíóúñ]{2,25})?)/i);
  if (m) return m[1].trim();
  if (fallbackName && fallbackName !== 'Cliente') return fallbackName;
  return 'Cliente FUXIA';
}

function enrichSessionMeta(session, text, contactName, emailInMsg, wantsBooking) {
  if (contactName && contactName !== 'Cliente' && !session.clientName) {
    session.clientName = contactName;
  }
  const hinted = extractClientNameHint(text, session.clientName);
  if (hinted !== 'Cliente FUXIA') session.clientName = hinted;
  if (emailInMsg) session.email = emailInMsg;
  if (!session.businessInfo && !wantsBooking && text.length > 8) {
    session.businessInfo = text.slice(0, 140);
  }
}

async function buildMissingFieldsReply(session, nowMs) {
  if (session.dateChoice && !session.timeChoice) {
    const daySample = formatBogotaLabel(session.dateChoice.year, session.dateChoice.month, session.dateChoice.day, 14, 0).split(' a las ')[0];
    const emailTail = session.email ? '' : ' Envíame también tu *correo electrónico* para mandarte la confirmación.';
    return {
      handled: true,
      kind: 'schedule_ask_time',
      reply:
        `¡Perfecto para el *${daySample}*! 🕑 Nuestro horario es de *2:00 p. m. a 3:00 p. m.*\n` +
        '¿Prefieres a las *2:00 p. m.* o a las *2:30 p. m.*?' + emailTail
    };
  }
  if (!session.dateChoice || !session.timeChoice) {
    const slots = await getSuggestedSlots(nowMs);
    const step2 = session.email ? `2️⃣ Ya tengo tu correo (*${session.email}*).` : '2️⃣ Tu *correo electrónico* y tu *nombre / negocio*.';
    return {
      handled: true,
      kind: 'schedule_offer',
      reply:
        '¡Claro que sí! 📅 Agendamos tu diagnóstico gratis (15 min) en *Google Calendar* de *lunes a viernes entre 2:00 p. m. y 3:00 p. m.* (hora Colombia), con confirmación a tu correo.\n\n' +
        'Próximos espacios libres:\n' + formatSlotBullets(slots) + '\n\n' +
        'Responde con:\n1️⃣ *Día y hora* que prefieres (ej: *martes 2:00 pm* o *miércoles 2:30 pm*)\n' + step2
    };
  }
  const slotPreview = formatBogotaLabel(
    session.dateChoice.year,
    session.dateChoice.month,
    session.dateChoice.day,
    session.timeChoice.hour,
    session.timeChoice.minute
  );
  return {
    handled: true,
    kind: 'schedule_ask_email',
    reply:
      `¡Excelente! Tengo listo el espacio del *${slotPreview}* 📅.\n\n` +
      'Regálame por favor tu *correo electrónico* (y tu nombre si aún no me lo diste) para confirmar la cita en Google Calendar y enviarte la invitación al correo.'
  };
}

async function executeCalendarBooking(session, sessionKey, contactPhone, nowMs) {
  const { year, month, day } = session.dateChoice;
  const { hour, minute, durationMin } = session.timeChoice;
  const startIso = buildBogotaIso(year, month, day, hour, minute);
  const startMs = Date.parse(startIso);

  if (startMs <= nowMs) {
    session.dateChoice = null;
    session.timeChoice = null;
    const slots = await getSuggestedSlots(nowMs);
    return {
      handled: true,
      kind: 'schedule_past',
      reply:
        'Ese horario ya pasó 😅. Estos son los próximos espacios libres (lunes a viernes, 2:00 p. m. – 3:00 p. m.):\n' +
        formatSlotBullets(slots) + '\n\n¿Cuál de estos horarios te agendo?'
    };
  }

  const endParts = toBogotaParts(startMs + durationMin * 60 * 1000);
  const endIso = buildBogotaIso(endParts.year, endParts.month, endParts.day, endParts.hour, endParts.minute);
  const slotLabel = formatBogotaLabel(year, month, day, hour, minute);
  const clientName = session.clientName || 'Cliente FUXIA';

  const booked = await callCalendarWebhook({
    action: 'book',
    startIso,
    endIso,
    clientName,
    clientEmail: session.email,
    clientPhone: contactPhone || '',
    businessInfo: session.businessInfo || 'Diagnóstico de marketing digital y campañas FUXIA'
  });

  if (booked.ok) {
    const confirmedEmail = session.email;
    const finalLabel = booked.slotLabel || slotLabel;
    bookingSessions.delete(sessionKey);
    return {
      handled: true,
      kind: 'booked',
      booking: { slotLabel: finalLabel, clientEmail: confirmedEmail, clientName, startIso, endIso },
      reply:
        '✅ *¡Cita agendada en Google Calendar!*\n' +
        `• *Fecha y hora:* ${finalLabel} (hora Colombia)\n` +
        `• *Confirmación enviada a:* ${confirmedEmail}\n\n` +
        `Aquí tienes también nuestro *WhatsApp Business directo: ${HUMAN_WA_DISPLAY}* (${HUMAN_WA_LINK}) por si necesitas atención directa con nuestro equipo antes de la reunión.`
    };
  }

  if (booked.error === 'slot_busy' || booked.error === 'outside_schedule' || booked.error === 'past_date') {
    session.dateChoice = null;
    session.timeChoice = null;
    const altSlots = (Array.isArray(booked.alternatives) && booked.alternatives.length > 0)
      ? booked.alternatives
      : await getSuggestedSlots(nowMs);
    return {
      handled: true,
      kind: 'schedule_busy',
      reply:
        'Ese horario ya está ocupado en nuestro Google Calendar 📅. Tengo disponibles estos espacios (lunes a viernes, 2:00 p. m. – 3:00 p. m.):\n' +
        formatSlotBullets(altSlots) + `\n\n¿Cuál prefieres para enviarte la confirmación a *${session.email}*?`
    };
  }

  return {
    handled: true,
    kind: 'schedule_fallback_error',
    booking: { slotLabel, clientEmail: session.email, clientName, startIso, endIso, pendingManual: true },
    reply:
      `Recibí tu solicitud de cita para el *${slotLabel}* (${session.email}) 📅.\n\n` +
      `Para finalizar la confirmación inmediata con nuestro equipo, escríbenos directo a nuestro *WhatsApp Business oficial: ${HUMAN_WA_DISPLAY}* (${HUMAN_WA_LINK}).`
  };
}

async function tryHandleSchedulingOrHandoff({ text, sessionKey, contactName, contactPhone, rawHistory, nowMs = Date.now() }) {
  const session = getSession(sessionKey, nowMs);
  session.turns += 1;
  hydrateFromHistory(session, rawHistory, nowMs);

  const emailInMsg = extractEmail(text);
  const dateInMsg = parseDateChoice(text, nowMs);
  const timeInMsg = parseTimeChoice(text);
  const wantsBooking = isBookingIntent(text);
  const wantsHuman = isHumanHandoffIntent(text);

  if (wantsHuman && !wantsBooking && !session.bookingActive) {
    return {
      handled: true,
      kind: 'handoff',
      reply:
        `¡Con mucho gusto! 🙌 Para atención directa y cierre con nuestro equipo, escríbenos a nuestro *WhatsApp Business oficial: ${HUMAN_WA_DISPLAY}* (${HUMAN_WA_LINK}).\n\n` +
        'Si también deseas dejar agendada una cita de diagnóstico (15 min) en *Google Calendar* (lunes a viernes de 2:00 p. m. a 3:00 p. m. con confirmación al correo), dime qué día prefieres y tu correo.'
    };
  }

  const hasSchedulingSignal = wantsBooking || Boolean(emailInMsg) || Boolean(dateInMsg) || Boolean(timeInMsg);
  const canStartDirectly = wantsBooking || Boolean(emailInMsg && (dateInMsg || timeInMsg));
  const hasSchedulingContext = session.bookingActive ? hasSchedulingSignal : canStartDirectly;
  if (!hasSchedulingContext) {
    return { handled: false, turns: session.turns };
  }

  session.bookingActive = true;
  enrichSessionMeta(session, text, contactName, emailInMsg, wantsBooking);

  if (dateInMsg && (dateInMsg.isWeekend || dateInMsg.dow === 0 || dateInMsg.dow === 6)) {
    const slots = await getSuggestedSlots(nowMs);
    const emailNote = session.email ? '' : ' Compárteme también tu *correo electrónico* para enviarte la confirmación.';
    return {
      handled: true,
      kind: 'schedule_invalid_day',
      reply:
        'Nuestro horario de citas en Google Calendar es únicamente de *lunes a viernes de 2:00 p. m. a 3:00 p. m.* (hora Colombia) 📅.\n\n' +
        'Próximos espacios disponibles:\n' + formatSlotBullets(slots) + '\n\n' +
        '¿Cuál de estos días/horas te sirve?' + emailNote
    };
  }

  if (dateInMsg) session.dateChoice = dateInMsg;

  if (timeInMsg && !timeInMsg.valid) {
    const emailNote = session.email ? '' : ' Déjame también tu *correo electrónico* para la confirmación.';
    return {
      handled: true,
      kind: 'schedule_invalid_hour',
      reply:
        'Las citas se agendan exclusivamente en el bloque de *2:00 p. m. a 3:00 p. m. de lunes a viernes* (por ejemplo *2:00 p. m.* o *2:30 p. m.*, hora Colombia) 🕑.\n\n' +
        '¿Prefieres a las *2:00 p. m.* o a las *2:30 p. m.*?' + emailNote
    };
  }

  if (timeInMsg) session.timeChoice = timeInMsg;

  if (!session.dateChoice || !session.timeChoice || !session.email) {
    return buildMissingFieldsReply(session, nowMs);
  }

  return executeCalendarBooking(session, sessionKey, contactPhone, nowMs);
}

module.exports = {
  HUMAN_WA_DISPLAY,
  HUMAN_WA_LINK,
  bookingSessions,
  extractEmail,
  isBookingIntent,
  isHumanHandoffIntent,
  parseDateChoice,
  parseTimeChoice,
  computeLocalFallbackSlots,
  tryHandleSchedulingOrHandoff
};
