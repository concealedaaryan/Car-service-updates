import { Link } from 'react-router-dom';
import { RowArrow } from './ui';
import { AlertTriangle, Car, Check, CheckCheck } from './icons';
import type { Job } from '../lib/types';
import { carPlate, timeAgo } from '../lib/format';
import { mediaUrl } from '../lib/api';

/** The message's state, in the state's own colour — never a bare dot. */
export function MessageStateChip({ state }: { state: string | null }) {
  if (state === 'read') {
    return (
      <span className="chip chip-solid" data-hue="blue">
        <CheckCheck size={12} strokeWidth={2.6} /> Read
      </span>
    );
  }
  if (state === 'delivered') {
    return (
      <span className="chip chip-solid" data-hue="emerald">
        <CheckCheck size={12} strokeWidth={2.6} /> Delivered
      </span>
    );
  }
  if (state === 'sent') {
    return (
      <span className="chip chip-solid" data-hue="teal">
        <Check size={12} strokeWidth={2.6} /> Sent
      </span>
    );
  }
  if (state === 'failed') {
    return (
      <span className="chip chip-solid" data-hue="rose">
        <AlertTriangle size={12} strokeWidth={2.6} /> Not sent
      </span>
    );
  }
  return <span className="chip bg-[rgba(11,18,32,0.06)] text-[#4a5468]">No message</span>;
}

/** Which marking the row carries: filled once the car is off the board. */
function rowState(state: string | null) {
  if (state === 'sent' || state === 'delivered' || state === 'read') return 'sent';
  if (state === 'queued') return 'queued';
  if (state === 'failed') return 'failed';
  return 'none';
}

/** One row of a job list: the car leads, the message state trails. */
export default function JobCard({ job }: { job: Job }) {
  const state = rowState(job.messageState);

  return (
    <Link
      to={`/jobs/${job.id}`}
      data-state-row={state}
      className="group relative flex items-center gap-3.5 py-3.5 pl-5 pr-4 transition duration-150 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.015)] active:bg-[rgba(11,18,32,0.03)]"
    >
      {/* The signature move: the rail fills the moment this car's update is sent. */}
      <span className="row-rail" aria-hidden />

      {job.photoPath ? (
        <img
          src={mediaUrl(job.photoPath)}
          alt={`${carPlate(job.carNumber)} after service`}
          loading="lazy"
          className="h-14 w-14 shrink-0 rounded-[1.1rem] object-cover ring-1 ring-[rgba(11,18,32,0.08)]"
        />
      ) : (
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[1.1rem] bg-[rgba(11,18,32,0.04)] text-[#8b95a6]">
          <Car size={22} strokeWidth={1.7} />
        </span>
      )}

      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2">
            <span className="swatch" data-state={state} aria-hidden />
            <span className="truncate text-[16px] font-extrabold tracking-[-0.01em] text-[#0b1220]">
              {carPlate(job.carNumber)}
            </span>
          </span>
          <span className="shrink-0 font-mono text-[11px] text-[#4a5468]">{timeAgo(job.createdAt)}</span>
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-[#4a5468]">
          {job.serviceName}
          {job.carModel ? ` · ${job.carModel}` : ''}
        </span>
        <span className="mt-1.5 block">
          <MessageStateChip state={job.messageState} />
        </span>
      </span>

      <RowArrow />
    </Link>
  );
}
