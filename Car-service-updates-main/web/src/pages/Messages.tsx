import { useCallback, useEffect, useState } from 'react';
import { Inbox, RefreshCw, Reply, Search, Send, TriangleAlert } from '../components/icons';
import { MessageStateChip } from '../components/JobCard';
import WhatsappBubble from '../components/WhatsappBubble';
import { Alert, Button, EmptyState, PageHeader, Reveal, Row, RowArrow, Section, Segmented, Sheet, SkeletonSection } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { carPlate, formatDateTime, prettyPhone, timeAgo } from '../lib/format';
import type { Message } from '../lib/types';

type Box = 'out' | 'in';

export default function Messages() {
  const { whatsapp } = useApp();
  const { user } = useAuth();
  const { toast } = useToast();
  // The floor sees only what it needs to know: flat number, status and time.
  const isWorker = user?.role === 'worker';
  const [box, setBox] = useState<Box>('out');
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Message | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [simulating, setSimulating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (isWorker) {
        const result = await api.workerMessages({ q: query.trim() || undefined });
        setMessages(result.messages);
      } else {
        const result = await api.messages({ direction: box, q: query.trim() || undefined, limit: 150 });
        setMessages(result.messages);
      }
    } catch {
      setMessages([]);
    } finally {
      setLoading(false);
    }
  }, [box, query, isWorker]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  const retry = async () => {
    if (!selected) return;
    setRetrying(true);
    try {
      const result = await api.retryMessage(selected.id);
      toast(result.ok ? 'Message sent.' : `Still not sent: ${result.error}`, result.ok ? 'success' : 'error');
      setSelected(null);
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not retry', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const simulateReply = async () => {
    if (!selected?.customerId) return;
    setSimulating(true);
    try {
      await api.simulateInbound(selected.customerId, 'Thanks, will pick it up this evening 👍');
      toast('Test reply recorded — open Received to see it.', 'success');
      setSelected(null);
      setBox('in');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not add the test reply', 'error');
    } finally {
      setSimulating(false);
    }
  };

  // Sent is the studio's own record; received is a conversation in hand.
  const boxHue = box === 'out' ? 'teal' : 'blue';

  return (
    <div className="stack">
      <PageHeader
        eyebrow="WhatsApp"
        title={isWorker ? 'Message status' : 'Messages'}
        action={
          <span className="chip" data-hue={whatsapp?.mode === 'live' ? 'emerald' : 'amber'}>
            {whatsapp?.mode === 'live' ? 'Live' : 'Simulator'}
          </span>
        }
      />

      {isWorker ? (
        <Section title="Messages sent" hue="teal" aside={<span className="chip">Sent only</span>}>
          <p className="px-4 pb-3 pt-1 text-[12px] leading-relaxed text-[#4a5468]">
            Flat number, status and time of every update the floor sent.
          </p>
        </Section>
      ) : (
        <Segmented<Box>
          value={box}
          onChange={setBox}
          options={[
            { value: 'out', label: 'Sent' },
            { value: 'in', label: 'Received' },
          ]}
        />
      )}

      <div className="relative">
        <Search
          size={17}
          strokeWidth={2}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4a5468]"
        />
        <input
          className="input pl-10"
          placeholder={isWorker ? 'Search by flat number' : 'Search by customer, car number or phone'}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {loading && messages.length === 0 ? (
        <SkeletonSection
          title={box === 'out' ? 'Sent messages' : 'Customer replies'}
          rows={5}
          withThumb={false}
          hue={boxHue}
        />
      ) : messages.length === 0 ? (
        <EmptyState
          icon={box === 'out' ? <Send size={28} strokeWidth={1.6} /> : <Inbox size={28} strokeWidth={1.6} />}
          title={box === 'out' ? 'No messages sent yet' : 'No replies yet'}
          body={
            box === 'out'
              ? 'Send a service update from the New tab and it will show up here.'
              : 'Customer replies arrive here once the WhatsApp webhook is connected.'
          }
        />
      ) : (
        <Reveal delay={60}>
          <Section
            title={box === 'out' ? 'Sent messages' : 'Customer replies'}
            hue={boxHue}
            aside={<span className="chip">{messages.length}</span>}
          >
            {messages.map((message) => (
              <button
                key={message.id}
                type="button"
                onClick={() => setSelected(message)}
                className="group flex w-full items-start gap-3.5 px-4 py-3.5 text-left transition duration-200 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.02)] active:bg-[rgba(11,18,32,0.05)]"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--hue-tint)] text-[var(--hue)]">
                  {message.direction === 'in' ? (
                    <Reply size={17} strokeWidth={2} />
                  ) : (
                    <Send size={16} strokeWidth={2} />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[15px] font-bold tracking-[-0.01em] text-[#0b1220]">
                      {isWorker
                        ? message.bay ?? 'Flat not set'
                        : (message.customerName ?? prettyPhone(message.phone))}
                    </span>
                    <span className="shrink-0 text-[11px] font-medium text-[#4a5468]">{timeAgo(message.createdAt)}</span>
                  </span>
                  {isWorker ? null : (
                    <span className="mt-0.5 block truncate font-mono text-[12px] text-[#4a5468]">
                      {message.carNumber ? carPlate(message.carNumber) : prettyPhone(message.phone)}
                      {message.serviceName ? ` · ${message.serviceName}` : ''}
                    </span>
                  )}
                  <span className="mt-1 block line-clamp-2 text-[13px] leading-snug text-[#4a5468]">
                    {message.body}
                  </span>
                  <span className="mt-1.5 flex items-center gap-2">
                    {message.direction === 'in' ? (
                      <span className="chip" data-hue="blue">
                        <Reply size={12} strokeWidth={2.4} /> Reply
                      </span>
                    ) : (
                      <MessageStateChip state={message.state} />
                    )}
                    {message.mode === 'simulator' ? (
                      <span className="chip bg-[rgba(11,18,32,0.05)] text-[#4a5468]">Simulator</span>
                    ) : null}
                  </span>
                </span>
                <RowArrow className="self-center" />
              </button>
            ))}
          </Section>
        </Reveal>
      )}

      <Sheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.direction === 'in' ? 'Received reply' : 'Sent message'}
      >
        {selected ? (
          <div className="space-y-4">
            <WhatsappBubble
              body={selected.body}
              time={selected.createdAt}
              state={selected.direction === 'in' ? 'read' : selected.state}
            />

            <div className="panel hairline">
              {isWorker ? null : (
                <Row label="To" value={`${selected.toName ?? '—'} · ${prettyPhone(selected.phone)}`} />
              )}
              <Row label="When" value={formatDateTime(selected.createdAt)} />
              <Row
                label="Status"
                value={selected.direction === 'in' ? 'Received from the customer' : selected.state}
              />
              {selected.wamid && !isWorker ? (
                <Row
                  label="WhatsApp id"
                  value={<span className="block truncate font-mono text-[11px] font-medium text-[#4a5468]">{selected.wamid}</span>}
                />
              ) : null}
            </div>

            {selected.state === 'failed' && selected.direction === 'out' ? (
              <Alert
                tone="error"
                icon={<TriangleAlert size={20} />}
                title="This message did not go out"
                action={
                  <Button size="sm" variant="secondary" onClick={retry} loading={retrying}>
                    <RefreshCw size={15} /> Send again
                  </Button>
                }
              >
                {selected.error ?? 'The WhatsApp API rejected the message.'}
              </Alert>
            ) : null}

            {!isWorker && whatsapp?.mode === 'simulator' && selected.direction === 'out' && selected.customerId ? (
              <Button variant="secondary" size="md" className="w-full" onClick={simulateReply} loading={simulating}>
                <Reply size={16} strokeWidth={2} /> Add a test customer reply
              </Button>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
