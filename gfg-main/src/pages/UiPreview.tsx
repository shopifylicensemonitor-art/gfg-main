import { useState } from "react";
import { Inbox, Mail, Pause, Pencil, Plus, Send, Trash2, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { ListGroup, ListRow } from "@/components/ui/list-row";
import { DataList, type Column } from "@/components/ui/data-list";
import { Sheet } from "@/components/ui/sheet";
import { ConfirmSheet } from "@/components/ui/confirm-sheet";
import { Stepper } from "@/components/ui/stepper";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { StatusPill, type StatusKind } from "@/components/ui/status-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonRows, SkeletonTiles } from "@/components/ui/skeleton";
import { FilterChips } from "@/components/ui/filter-chips";

/**
 * Hidden page (/ui) showing every shared building block, to check them on
 * phone and desktop, in dark and light, before pages are rebuilt with them.
 */

interface SampleCampaign { id: number; name: string; status: StatusKind; sent: number; total: number; replies: number; updated: string }

const CAMPAIGNS: SampleCampaign[] = [
  { id: 1, name: "Shopify store owners – Q1", status: "sending", sent: 412, total: 1200, replies: 18, updated: "2026-12-22" },
  { id: 2, name: "Agency follow-up", status: "paused", sent: 88, total: 150, replies: 4, updated: "2026-12-20" },
  { id: 3, name: "Black Friday recap", status: "completed", sent: 640, total: 640, replies: 31, updated: "2026-12-02" },
  { id: 4, name: "New template test", status: "draft", sent: 0, total: 0, replies: 0, updated: "2026-12-21" },
  { id: 5, name: "Cold list – EU", status: "failed", sent: 12, total: 300, replies: 0, updated: "2026-12-19" },
];

const COLUMNS: Column<SampleCampaign>[] = [
  { key: "name", header: "Campaign", cell: (c) => <span className="font-medium text-foreground">{c.name}</span>, sortValue: (c) => c.name },
  { key: "status", header: "Status", cell: (c) => <StatusPill status={c.status} />, sortValue: (c) => c.status },
  { key: "sent", header: "Sent", align: "right", cell: (c) => `${c.sent.toLocaleString()} / ${c.total.toLocaleString()}`, sortValue: (c) => c.sent },
  { key: "replies", header: "Replies", align: "right", cell: (c) => c.replies, sortValue: (c) => c.replies },
  { key: "updated", header: "Updated", align: "right", cell: (c) => c.updated, sortValue: (c) => c.updated },
];

const ALL_STATUSES: StatusKind[] = ["draft", "sending", "pending", "paused", "completed", "sent", "failed", "replied", "unsubscribed", "valid", "risky", "invalid", "unchecked"];

function Block({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      {children}
    </section>
  );
}

export default function UiPreview() {
  const [sheet, setSheet] = useState<false | "side" | "center">(false);
  const [confirm, setConfirm] = useState(false);
  const [step, setStep] = useState(0);
  const [stepName, setStepName] = useState("");
  const [filter, setFilter] = useState("all");
  const [multi, setMulti] = useState<string[]>(["unread"]);

  return (
    <AppShell>
      <SEO title="Building blocks" noindex />
      <div className="mx-auto max-w-5xl space-y-10 pb-10">
        <PageHeader
          eyebrow="Design system"
          title="Building blocks"
          description="Every shared piece the redesigned pages are built from. Resize the window or switch theme to check them."
          primaryAction={<Button variant="cta"><Plus /> New campaign</Button>}
          actions={<Button variant="outline">Secondary</Button>}
        />

        <Block title="Type and buttons" note="Sizes 12 / 14 / 16 / 20 / 24 / 32. One gradient, on the main action only. Buttons are 44px tall on phones.">
          <div className="space-y-1 rounded-xl border border-border bg-card p-4">
            <p className="text-display font-semibold">Display 32</p>
            <p className="text-2xl font-semibold">Heading 24</p>
            <p className="text-xl font-semibold">Title 20</p>
            <p className="text-base">Body 16 — for reading longer text.</p>
            <p className="text-sm">Body 14 — the default size in the app.</p>
            <p className="text-xs text-muted-foreground">Small 12 — second lines and hints.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="cta"><Send /> Launch</Button>
            <Button>Primary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive"><Trash2 /> Delete</Button>
            <Button size="sm" variant="outline">Small</Button>
          </div>
          <Input placeholder="Inputs have 10px corners" className="max-w-sm" />
        </Block>

        <Block title="Status pills" note="Green only means good, amber means check this, red means failed, indigo means in progress.">
          <div className="flex flex-wrap gap-2">
            {ALL_STATUSES.map((s) => <StatusPill key={s} status={s} />)}
          </div>
        </Block>

        <Block title="Stat tiles" note="2 per row on phones, 4 to 6 on desktop.">
          <StatGrid wide>
            <StatTile label="Sent today" value="412" hint="of 2,000" icon={Send} />
            <StatTile label="Replies" value="18" hint="3 unread" icon={Inbox} tone="good" />
            <StatTile label="Waiting" value="788" icon={Mail} />
            <StatTile label="Failed" value="12" hint="Check mailboxes" tone="bad" />
            <StatTile label="Bounce risk" value="4%" tone="warn" />
            <StatTile label="Contacts" value="9,214" icon={Users} onClick={() => undefined} />
          </StatGrid>
        </Block>

        <Block title="Filter chips" note="One line that scrolls sideways on phones; they wrap on desktop.">
          <FilterChips
            label="Campaign status"
            value={filter}
            onChange={(v) => setFilter(v as string)}
            chips={[
              { value: "all", label: "All", count: 5 },
              { value: "sending", label: "Sending", count: 1 },
              { value: "paused", label: "Paused", count: 1 },
              { value: "draft", label: "Drafts", count: 1 },
              { value: "completed", label: "Completed", count: 1 },
              { value: "failed", label: "Failed", count: 1 },
            ]}
          />
          <FilterChips
            label="Inbox filters"
            value={multi}
            onChange={(v) => setMulti(v as string[])}
            chips={[{ value: "unread", label: "Unread" }, { value: "positive", label: "Interested" }, { value: "negative", label: "Not interested" }]}
          />
        </Block>

        <Block title="List rows" note='Main text, a second line, status on the right, a "⋯" menu. Extra columns appear from tablet width.'>
          <ListGroup>
            {CAMPAIGNS.slice(0, 3).map((c) => (
              <ListRow
                key={c.id}
                title={c.name}
                subtitle={`${c.sent.toLocaleString()} of ${c.total.toLocaleString()} sent · ${c.replies} replies`}
                meta={[`${c.sent} sent`, `${c.replies} replies`]}
                trailing={<StatusPill status={c.status} />}
                onClick={() => undefined}
                actions={[
                  { label: "Edit", icon: Pencil, onSelect: () => undefined },
                  { label: "Pause", icon: Pause, onSelect: () => undefined },
                  { label: "Delete", icon: Trash2, destructive: true, onSelect: () => setConfirm(true) },
                ]}
              />
            ))}
          </ListGroup>
        </Block>

        <Block title="Data list" note="Cards on phones, a table with sortable columns from tablet width.">
          <DataList
            caption="Campaigns"
            rows={CAMPAIGNS}
            columns={COLUMNS}
            rowKey={(c) => c.id}
            initialSort={{ key: "updated", dir: "desc" }}
            onRowClick={() => undefined}
            renderCard={(c) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{c.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{c.sent} / {c.total} sent · {c.replies} replies</p>
                </div>
                <StatusPill status={c.status} />
              </div>
            )}
          />
        </Block>

        <Block title="Sheets" note="Bottom sheet on phones; side panel or centred pop-up on desktop. Confirm sheets for Delete, Disconnect, Clear.">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setSheet("side")}>Open side sheet</Button>
            <Button variant="outline" onClick={() => setSheet("center")}>Open centred sheet</Button>
            <Button variant="destructive" onClick={() => setConfirm(true)}><Trash2 /> Delete campaign…</Button>
          </div>
        </Block>

        <Block title="Stepper" note="One step per screen with Back / Next pinned at the bottom on phones; steps on the left on desktop.">
          <div className="rounded-xl border border-border bg-card p-4 sm:p-6">
            <Stepper
              steps={[
                { id: "basics", title: "Name and list", hint: "Who gets it" },
                { id: "write", title: "Write the email", hint: "Subject and body" },
                { id: "follow", title: "Follow-ups", hint: "Optional" },
                { id: "send", title: "When and from", hint: "Mailboxes, time window" },
                { id: "review", title: "Review and launch" },
              ]}
              current={step}
              onStepChange={setStep}
              validate={(i) => (i === 0 && !stepName.trim() ? "Give the campaign a name." : null)}
              finishLabel="Launch"
              onFinish={() => setStep(0)}
            >
              {step === 0 ? (
                <label className="block text-sm font-medium text-foreground">
                  Campaign name
                  <Input className="mt-1.5" value={stepName} onChange={(e) => setStepName(e.target.value)} placeholder="e.g. Shopify owners – January" />
                </label>
              ) : (
                <p className="text-sm text-muted-foreground">Step {step + 1} content goes here.</p>
              )}
            </Stepper>
          </div>
        </Block>

        <Block title="Empty state" note="An icon, one sentence, one button.">
          <EmptyState
            icon={Inbox}
            title="No replies yet"
            description="Replies to your campaigns show up here as soon as they arrive."
            action={<Button variant="outline">Check now</Button>}
          />
        </Block>

        <Block title="Loading" note="Grey shapes where content will be.">
          <SkeletonTiles />
          <SkeletonRows rows={3} />
        </Block>
      </div>

      <Sheet
        open={sheet !== false}
        onOpenChange={(o) => !o && setSheet(false)}
        desktop={sheet === "center" ? "center" : "side"}
        title="Import contacts"
        description="Paste addresses or upload a CSV."
        footer={<><Button variant="outline" onClick={() => setSheet(false)}>Cancel</Button><Button onClick={() => setSheet(false)}>Import</Button></>}
      >
        <div className="space-y-3">
          <label className="block text-sm font-medium text-foreground">
            List name
            <Input className="mt-1.5" placeholder="e.g. January leads" />
          </label>
          <p className="text-sm text-muted-foreground">Sheets scroll on their own when the content is long, and the buttons stay at the bottom.</p>
        </div>
      </Sheet>

      <ConfirmSheet
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this campaign?"
        message="Its sends, follow-ups and stats are deleted. Replies stay in your Inbox. This can't be undone."
        confirmLabel="Delete campaign"
        onConfirm={() => new Promise((r) => setTimeout(r, 600))}
      />
    </AppShell>
  );
}
