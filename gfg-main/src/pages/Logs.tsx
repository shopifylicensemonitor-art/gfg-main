import { useState, useEffect, useCallback } from 'react';
import { api, type LogItem } from '../api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { EmailBody } from '@/components/campaigns/EmailPreview';
import { EmptyState } from '@/components/ui/empty-state';
import { ListGroup, ListRow } from '@/components/ui/list-row';
import { SkeletonRows } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';
import { FileText, RefreshCw } from 'lucide-react';
import { FilterChips } from '@/components/ui/filter-chips';
import { PageHeading } from '@/components/PageHeader';
import { useKept } from '@/lib/keepPlace';
import { timeAgo } from '@/lib/time';

export default function Logs() {
  const [logs, setLogs] = useState<LogItem[] | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useKept<string>('status', 'all');
  const [limit, setLimit] = useKept<number>('limit', 50);
  const [selectedLog, setSelectedLog] = useState<LogItem | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);

  const openLog = (log: LogItem) => { setSelectedLog(log); setIsPreviewOpen(true); };

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getRecentLogs(limit);
      setLogs(data);
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Error loading logs',
        description: e.message || 'Could not fetch active email transactions.'
      });
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filteredLogs = (logs ?? []).filter(log => {
    if (statusFilter === 'all') return true;
    return log.status.toLowerCase() === statusFilter.toLowerCase();
  });

  return (
    <AppShell>
      <SEO
        title="Outreach Dispatch Logs - Peak Xender"
        description="Verify delivery audits, track Gmail rotating records, and inspect error details for cold email sends."
        noindex={true}
      />
      <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <PageHeading description="Every send, delivery result and error, newest first." />
            
            <div className="flex items-center gap-2">
              <select
                aria-label="How many to show"
                value={limit}
                onChange={e => setLimit(Number(e.target.value))}
                className="h-11 rounded-full border-0 bg-muted px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10"
              >
                <option value={20}>Show 20</option>
                <option value={50}>Show 50</option>
                <option value={100}>Show 100</option>
              </select>
              <Button
                variant="outline"
                onClick={loadLogs}
                disabled={loading}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </Button>
            </div>
          </div>

          {/* Filtering row */}
          <FilterChips
            label="Filter by result"
            chips={[{ value: 'all', label: 'All' }, { value: 'sent', label: 'Sent' }, { value: 'failed', label: 'Failed' }]}
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as string)}
          />

          {!logs ? <SkeletonRows rows={6} /> : filteredLogs.length === 0 ? (
            <EmptyState icon={FileText} title={statusFilter === 'all' ? 'No emails yet' : 'None here'} description={statusFilter === 'all' ? 'Every email you send shows up here, with what happened to it.' : undefined} />
          ) : (
            <ListGroup>
              {filteredLogs.map((log) => {
                const sent = log.status.toLowerCase() === 'sent';
                return (
                  <ListRow
                    key={log.id}
                    title={log.recipient_email}
                    subtitle={[log.campaign_name || 'Single email', timeAgo(log.created_at)].join(', ')}
                    below={!sent && (log.reason || log.message) ? <p className="mt-1 line-clamp-2 text-sm text-destructive [overflow-wrap:anywhere]">{log.reason || log.message}</p> : undefined}
                    meta={[<span key="from" className="block max-w-56 truncate">{log.sender_email}</span>]}
                    trailing={<StatusPill status={sent ? 'sent' : log.status.toLowerCase() === 'failed' ? 'failed' : 'risky'} label={sent || log.status.toLowerCase() === 'failed' ? undefined : 'Trying again'} />}
                    onClick={log.final_subject || log.final_body ? () => openLog(log) : undefined}
                  />
                );
              })}
            </ListGroup>
          )}
      </div>

      <Sheet open={isPreviewOpen} onOpenChange={setIsPreviewOpen} title={selectedLog?.final_subject || 'No subject'} className="md:w-[560px]">
        {selectedLog && (
          <>
            <dl className="mb-4 space-y-1 break-words text-sm">
              <div><dt className="inline text-muted-foreground">To </dt><dd className="inline text-foreground">{selectedLog.recipient_email}</dd></div>
              {selectedLog.sender_email && <div><dt className="inline text-muted-foreground">From </dt><dd className="inline text-foreground">{selectedLog.sender_email}</dd></div>}
            </dl>
            {selectedLog.final_body
              ? <EmailBody fonts html={selectedLog.final_body} title={`Email to ${selectedLog.recipient_email}`} />
              : <p className="text-sm text-muted-foreground">This email had no message.</p>}
          </>
        )}
      </Sheet>
    </AppShell>
  );
}
