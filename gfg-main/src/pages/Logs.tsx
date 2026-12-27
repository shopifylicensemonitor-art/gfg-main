import { useState, useEffect, useCallback } from 'react';
import { api, type LogItem } from '../api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { EmailBody } from '@/components/campaigns/EmailPreview';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { toast } from '@/hooks/use-toast';
import { FileText, RefreshCw, Send, CheckCircle, XCircle, AlertCircle, Filter, Calendar } from 'lucide-react';
import { FilterChips } from '@/components/ui/filter-chips';
import { PageHeading } from '@/components/PageHeader';
import { useKept } from '@/lib/keepPlace';

export default function Logs() {
  const [logs, setLogs] = useState<LogItem[]>([]);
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

  const filteredLogs = logs.filter(log => {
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

          {/* Logs Table Card */}
          <Card className="rounded-xl border-0 bg-card shadow-none overflow-hidden">
            <CardHeader className="border-b border-border/10 pb-4">
              <CardTitle className="text-base font-bold text-foreground">Emails ({filteredLogs.length})</CardTitle>
              <CardDescription className="text-xs">
                Tap one to see what was sent.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {filteredLogs.length === 0 ? (
                <div className="text-center p-12 text-muted-foreground text-xs space-y-2">
                  <FileText className="h-8 w-8 mx-auto opacity-30 text-muted-foreground" />
                  <p>No recent email logs recorded. Active campaigns populate entries here.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table data-dense className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-muted/40 border-b border-border/10 text-muted-foreground font-bold text-xs">
                        <th className="p-3 w-10 text-center">Status</th>
                        <th className="p-3 w-40">Recipient</th>
                        <th className="hidden p-3 w-40 md:table-cell">Sent from</th>
                        <th className="p-3">Campaign / Details</th>
                        <th className="p-3 w-28 text-right">Timestamp</th>
                        <th className="p-3 w-12 text-center">Email</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/5">
                      {filteredLogs.map(log => {
                        const isSent = log.status.toLowerCase() === 'sent';
                        const hasEmail = Boolean(log.final_subject || log.final_body);
                        return (
                          <tr key={log.id} onClick={hasEmail ? () => openLog(log) : undefined} className={`hover:bg-muted/5 font-medium transition-colors ${hasEmail ? 'cursor-pointer' : ''}`}>
                            <td className="p-3 text-center">
                              {isSent ? (
                                <CheckCircle className="h-4.5 w-4.5 text-success mx-auto" />
                              ) : (
                                <XCircle className="h-4.5 w-4.5 text-destructive mx-auto" />
                              )}
                            </td>
                            <td className="p-3 font-semibold text-foreground break-all">
                              {log.recipient_email}
                            </td>
                            <td className="hidden p-3 text-muted-foreground truncate max-w-[160px] md:table-cell">
                              {log.sender_email || '—'}
                            </td>
                            <td className="p-3 space-y-0.5">
                              <div className="text-foreground font-bold">
                                {log.campaign_name || 'Individual Send'}
                              </div>
                              <div className={`text-xs ${isSent ? 'text-muted-foreground' : 'text-destructive font-semibold'}`}>
                                {log.message}
                              </div>
                            </td>
                            <td className="p-3 text-right text-muted-foreground whitespace-nowrap text-xs">
                              <span className="flex items-center justify-end gap-1.5 font-mono">
                                <Calendar className="h-3 w-3" />
                                {new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                              </span>
                            </td>
                            <td className="p-3 text-center">
                              {hasEmail ? (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={(e) => { e.stopPropagation(); openLog(log); }}
                                  className="text-link"
                                  title="See the email"
                                  aria-label={`See the email to ${log.recipient_email}`}
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                </Button>
                              ) : (
                                <span className="text-muted-foreground/30">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
      </div>

      <Sheet open={isPreviewOpen} onOpenChange={setIsPreviewOpen} title={selectedLog?.final_subject || 'No subject'} className="md:w-[560px]">
        {selectedLog && (
          <>
            <dl className="mb-4 space-y-1 break-words text-sm">
              <div><dt className="inline text-muted-foreground">To </dt><dd className="inline text-foreground">{selectedLog.recipient_email}</dd></div>
              {selectedLog.sender_email && <div><dt className="inline text-muted-foreground">From </dt><dd className="inline text-foreground">{selectedLog.sender_email}</dd></div>}
            </dl>
            {selectedLog.final_body
              ? <EmailBody html={selectedLog.final_body} title={`Email to ${selectedLog.recipient_email}`} />
              : <p className="text-sm text-muted-foreground">This email had no message.</p>}
          </>
        )}
      </Sheet>
    </AppShell>
  );
}
