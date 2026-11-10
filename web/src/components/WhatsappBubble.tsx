import { Check, CheckCheck, AlertTriangle } from './icons';
import { formatTime } from '../lib/format';

function renderBody(body: string) {
  const parts = body.split(/(\*[^*\n]+\*)/g);
  return parts.map((part, index) => {
    if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) {
      return <strong key={index}>{part.slice(1, -1)}</strong>;
    }
    return <span key={index}>{part}</span>;
  });
}

/**
 * A WhatsApp-style bubble — exactly what the customer sees on their phone.
 * Used on the confirmation screen and in Messages.
 */
export default function WhatsappBubble({
  body,
  time,
  state,
}: {
  body: string;
  time?: string | null;
  state?: string | null;
}) {
  return (
    <div className="rounded-[1.6rem] bg-wa-chat p-3 ring-1 ring-[rgba(11,18,32,0.05)]">
      <div className="relative ml-auto max-w-[92%] rounded-[1.2rem] rounded-tr-[0.4rem] bg-wa-bubble px-3.5 py-2.5 shadow-[0_1px_2px_rgba(11,18,32,0.08)]">
        <p className="whitespace-pre-wrap text-[15px] leading-snug text-[#0b1220]">{renderBody(body)}</p>
        <div className="mt-1.5 flex items-center justify-end gap-1 text-[11px] text-slate-500">
          <span>{time ? formatTime(time) : 'now'}</span>
          {state === 'failed' ? (
            <AlertTriangle size={13} className="text-rose-500" />
          ) : state === 'read' ? (
            <CheckCheck size={14} className="text-sky-500" />
          ) : state === 'delivered' ? (
            <CheckCheck size={14} className="text-slate-500" />
          ) : (
            <Check size={14} className="text-slate-500" />
          )}
        </div>
      </div>
    </div>
  );
}
