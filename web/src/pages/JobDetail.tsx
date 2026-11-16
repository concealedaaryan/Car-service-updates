import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, MessageCircle, RefreshCw, Trash2, TriangleAlert } from '../components/icons';
import WhatsappBubble from '../components/WhatsappBubble';
import { MessageStateChip } from '../components/JobCard';
import { Alert, Button, Reveal, Row, Section, SkeletonSection } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { api, mediaUrl } from '../lib/api';
import { carPlate, formatDateTime, prettyPhone } from '../lib/format';
import type { Customer, Job, Message, Service } from '../lib/types';

export default function JobDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [job, setJob] = useState<Job | null>(null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api.job(Number(id));
      setJob(result.job);
      setCustomer(result.customer);
      setService(result.service);
      setMessages(result.messages);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load this job', 'error');
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const latest = messages.find((message) => message.direction === 'out') ?? null;
  const failed = latest?.state === 'failed';

  const retry = async () => {
    if (!latest) return;
    setRetrying(true);
    try {
      const result = await api.retryMessage(latest.id);
      toast(result.ok ? 'Message sent.' : `Still not sent: ${result.error}`, result.ok ? 'success' : 'error');
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not retry', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const remove = async () => {
    if (!job) return;
    if (!window.confirm(`Delete the job for ${carPlate(job.carNumber)}? The photo and message history go with it.`)) {
      return;
    }
    setDeleting(true);
    try {
      await api.deleteJob(job.id);
      toast('Job deleted.', 'success');
      navigate('/jobs');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete', 'error');
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="stack">
        <div className="skeleton h-44 w-full rounded-[2rem]" />
        <div className="space-y-3 px-1">
          <span className="skeleton block h-5 w-32 rounded-full" />
          <span className="skeleton block h-8 w-52" />
          <span className="skeleton block h-4 w-36" />
        </div>
        <SkeletonSection title="Job details" rows={4} withThumb={false} hue="blue" />
      </div>
    );
  }

  if (!job || !customer) {
    return <Alert tone="error" title="Job not found">It may have been deleted.</Alert>;
  }

  return (
    <div className="stack">
      <div className="flex items-center justify-between">
        <Link to="/jobs" className="btn btn-secondary btn-sm">
          <ChevronLeft size={16} /> Jobs
        </Link>
        <MessageStateChip state={job.messageState} />
      </div>

      {/* the car, its photo and the message that went out — the studio's own colour */}
      <Reveal>
        <section className="zone" data-hue="teal">
          <div className="zone-head">
            <div className="flex min-w-0 items-center gap-2">
              <span className="zone-swatch" aria-hidden />
              <span className="zone-index" aria-hidden />
              <h2 className="zone-title truncate">{service?.name ?? job.serviceName}</h2>
            </div>
            <span className="zone-meta">{formatDateTime(job.createdAt)}</span>
          </div>

          <div className="panel hairline">
            {job.photoPath ? (
              <img
                src={mediaUrl(job.photoPath)}
                alt={`${carPlate(job.carNumber)} after service`}
                className="max-h-96 w-full object-cover"
              />
            ) : (
              <div className="grid h-32 place-items-center text-[13px] text-[#4a5468]">No photo for this job</div>
            )}

            <div className="px-4 py-4">
              <h1 className="font-mono text-[28px] font-extrabold leading-[1.05] tracking-[-0.02em] text-[#0b1220]">
                {carPlate(job.carNumber)}
              </h1>

              {latest ? (
                <div className="mt-3.5">
                  <p className="eyebrow" data-hue="teal">
                    Message to the customer
                  </p>
                  <div className="mt-2">
                    <WhatsappBubble body={latest.body} time={latest.createdAt} state={latest.state} />
                  </div>
                  {messages.length > 1 ? (
                    <p className="mt-2 text-[11px] text-[#4a5468]">
                      {messages.length} message records on this job — open Messages for the full trail.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </section>
      </Reveal>

      {failed && latest ? (
        <Alert
          tone="error"
          icon={<TriangleAlert size={20} />}
          title="The customer never got this message"
          action={
            <Button size="sm" variant="secondary" onClick={retry} loading={retrying}>
              <RefreshCw size={15} /> Send again
            </Button>
          }
        >
          {latest.error ?? 'The WhatsApp API rejected this message.'}
        </Alert>
      ) : null}

      {latest ? null : (
        <Alert tone="warning" title="No message on this job">
          No WhatsApp message was sent for this car.
        </Alert>
      )}

      <Reveal delay={90}>
        <Section title="Job details" hue="blue">
          <Row label="Customer" value={customer.name ?? 'Not named'} />
          <Row
            label="Phone"
            value={
              customer.phone ? (
                <span className="flex items-center justify-end gap-3">
                  <a href={`tel:${customer.phone}`} className="font-semibold text-[#0b1220]">
                    {prettyPhone(customer.phone)}
                  </a>
                  <a
                    href={`https://wa.me/${customer.phone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="chip chip-solid hit"
                    data-hue="teal"
                  >
                    <MessageCircle size={12} strokeWidth={2.4} /> Chat
                  </a>
                </span>
              ) : '—'
            }
          />
          <Row label="Parking bay" value={customer.bay ?? '—'} />
          <Row label="Service" value={service?.name ?? job.serviceName} />
          {job.worker ? <Row label="Done by" value={job.worker} /> : null}
        </Section>
      </Reveal>

      <Button variant="secondary" size="md" className="w-full text-[#be123c]" onClick={remove} loading={deleting}>
        <Trash2 size={16} strokeWidth={2} /> Delete this job
      </Button>
    </div>
  );
}
