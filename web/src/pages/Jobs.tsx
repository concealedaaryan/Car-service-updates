import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClipboardList, Search } from '../components/icons';
import JobCard from '../components/JobCard';
import { EmptyState, PageHeader, Reveal, Section, Segmented, SkeletonSection } from '../components/ui';
import { api } from '../lib/api';
import type { Job } from '../lib/types';

type Filter = 'all' | 'today' | 'unsent';

export default function Jobs() {
  const [searchParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>(searchParams.get('unsent') === '1' ? 'unsent' : 'all');
  const [query, setQuery] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.jobs({
          q: query.trim() || undefined,
          date: filter === 'today' ? 'today' : undefined,
          unsent: filter === 'unsent' ? true : undefined,
          limit: 100,
        });
        setJobs(result.jobs);
      } catch {
        setJobs([]);
      } finally {
        setLoading(false);
      }
    }, query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [filter, query]);

  // The band carries what the list is: the studio's work, or the backlog waiting on a person.
  const listHue = filter === 'unsent' ? 'amber' : 'teal';

  // Flats first, cars under them: jobs group by the flat on the car, so one
  // flat with three cars reads as one block. Cars with no flat sit last.
  const groups = useMemo(() => {
    const byFlat = new Map<string, Job[]>();
    for (const job of jobs) {
      const flat = job.bay?.trim() || '';
      const list = byFlat.get(flat) ?? [];
      list.push(job);
      byFlat.set(flat, list);
    }
    return [...byFlat.entries()].sort(([a], [b]) => {
      if (!a) return 1;
      if (!b) return -1;
      return a.localeCompare(b, undefined, { numeric: true });
    });
  }, [jobs]);

  return (
    <div className="stack">
      <PageHeader eyebrow="Floor" title="Jobs" />

      <div className="relative">
        <Search
          size={17}
          strokeWidth={2}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4a5468]"
        />
        <input
          className="input pl-10"
          placeholder="Car number, customer, bay or service"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <Segmented<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'today', label: 'Today' },
          { value: 'unsent', label: 'Not sent' },
        ]}
      />

      {loading && jobs.length === 0 ? (
        <SkeletonSection title="Jobs on the floor" rows={4} hue={listHue} />
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={30} />}
          title="Nothing here"
          body={
            filter === 'unsent'
              ? 'Every job has a message attached. Nothing to catch up on.'
              : 'Jobs appear here as soon as a worker sends an update.'
          }
        />
      ) : (
        <Reveal delay={60}>
          {groups.map(([flat, flatJobs], index) => (
            <Section
              key={flat || 'no-flat'}
              title={flat || 'No flat yet'}
              hue={index % 2 === 0 ? listHue : listHue === 'teal' ? 'blue' : 'teal'}
              aside={
                <span className="chip">
                  {flatJobs.length} job{flatJobs.length === 1 ? '' : 's'}
                </span>
              }
            >
              {flatJobs.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </Section>
          ))}
        </Reveal>
      )}
    </div>
  );
}
