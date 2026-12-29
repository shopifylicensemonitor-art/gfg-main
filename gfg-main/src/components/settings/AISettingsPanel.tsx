import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, ChevronRight, ExternalLink, TriangleAlert } from 'lucide-react';
import { api, type AIRules, type AIWanted } from '@/api';
import { ModelSheet } from '@/components/settings/ModelSheet';
import { SettingsCard } from '@/components/settings/AccountSettingsForms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { showError, toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/format';
import { useKept } from '@/lib/keepPlace';

interface Service { id: string; name: string; baseUrl: string; model: string; keys: string }

/** The model is only a start: services retire them, so "Choose" asks what they have now. */
const SERVICES: Service[] = [
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', keys: 'https://openrouter.ai/keys' },
  { id: 'gemini', name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite', keys: 'https://aistudio.google.com/apikey' },
  { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', keys: 'https://console.groq.com/keys' },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keys: 'https://platform.openai.com/api-keys' },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', keys: 'https://platform.deepseek.com/api_keys' },
  { id: 'nvidia', name: 'Nvidia', baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/nemotron-3.5-lightning-30b-a3b', keys: 'https://build.nvidia.com' },
  { id: 'custom', name: 'Another service', baseUrl: '', model: '', keys: '' },
];

const FIRST: AIWanted = { provider: 'openrouter', apiKey: '', baseUrl: SERVICES[0].baseUrl, model: SERVICES[0].model };

function Connection() {
  const [form, setForm] = useState<AIWanted | null>(null);
  const [saved, setSaved] = useState<{ baseUrl: string; provider: string; model: string; key: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const c = await api.getAIConfig();
      if (c.provider && c.baseUrl) {
        const known = SERVICES.some((s) => s.id === c.provider) ? c.provider : 'custom';
        setSaved({ baseUrl: c.baseUrl, provider: known, model: c.model || '', key: c.maskedApiKey || '' });
        setForm({ provider: known, apiKey: '', baseUrl: c.baseUrl, model: c.model || '' });
      } else setForm(FIRST);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };
  useEffect(() => { load(); }, []);

  if (error) return <SettingsCard title="AI service" description={error}><Button variant="outline" onClick={load}>Try again</Button></SettingsCard>;
  if (!form) return <div role="status" aria-label="Loading" className="space-y-3 rounded-xl border border-border bg-card p-6"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>;

  const service = SERVICES.find((s) => s.id === form.provider)!;
  const own = form.provider === 'custom';
  const keptKey = saved && saved.baseUrl === form.baseUrl ? saved.key : '';
  const change = (next: Partial<AIWanted>) => { setForm({ ...form, ...next }); setResult(null); };
  const choose = (id: string) => {
    const next = SERVICES.find((s) => s.id === id)!;
    // Back to the saved one: as it was saved.
    change(saved?.provider === id ? { provider: id, baseUrl: saved.baseUrl, model: saved.model, apiKey: '' } : { provider: id, baseUrl: next.baseUrl, model: next.model, apiKey: '' });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      await api.saveAIConfig(form);
    } catch (err) {
      setResult({ ok: false, text: errorText(err) });
      setBusy(false);
      return;
    }
    try {
      await api.testAIConnection(form);
      setResult({ ok: true, text: 'Saved, and it works. The AI buttons in your emails and inbox use it from now on.' });
    } catch (err) {
      setResult({ ok: false, text: `Saved, but it doesn’t work yet. ${errorText(err)}` });
    }
    await load();
    setBusy(false);
  };

  return (
    <SettingsCard title="AI service" description="You bring your own key, so you only pay the service for what you use.">
      <form onSubmit={save} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="ai-service" className="block text-sm font-medium text-foreground">Service</label>
          <Select id="ai-service" value={form.provider} onChange={(e) => choose(e.target.value)}>
            {SERVICES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>

        {own && (
          <div className="space-y-1.5">
            <label htmlFor="ai-address" className="block text-sm font-medium text-foreground">Server address</label>
            <Input id="ai-address" type="url" inputMode="url" autoCapitalize="none" required placeholder="https://ai.example.com/v1" value={form.baseUrl} onChange={(e) => change({ baseUrl: e.target.value })} aria-describedby="ai-address-hint" />
            <p id="ai-address-hint" className="text-xs text-muted-foreground">Any service that works with OpenAI’s format.</p>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="ai-key" className="block text-sm font-medium text-foreground">API key{own && ' (optional)'}</label>
          <Input id="ai-key" type="password" autoComplete="off" placeholder={keptKey ? 'Leave empty to keep the saved key' : 'Paste your key'} value={form.apiKey} onChange={(e) => change({ apiKey: e.target.value })} aria-describedby="ai-key-hint" />
          <p id="ai-key-hint" className="text-xs text-muted-foreground">{keptKey ? `Saved: ${keptKey}. ` : ''}It’s stored encrypted and never shown in full again.</p>
          {service.keys && <a href={service.keys} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-link hover:underline">Get a key from {service.name} <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" /></a>}
        </div>

        <div className="space-y-1.5">
          <p id="ai-model" className="text-sm font-medium text-foreground">Model</p>
          <button type="button" aria-describedby="ai-model" onClick={() => setChoosing(true)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-control border border-input bg-card px-3 py-2 text-left text-base text-foreground hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm">
            <span className="min-w-0 [overflow-wrap:anywhere]">{form.model || 'Choose a model'}</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </div>

        {result && (
          <p role={result.ok ? 'status' : 'alert'} className="flex items-start gap-2 text-sm text-foreground">
            {result.ok ? <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{result.text}</span>
          </p>
        )}
        <div className="flex justify-end border-t border-border pt-4">
          <Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? 'Checking…' : 'Save and check'}</Button>
        </div>
      </form>
      <ModelSheet open={choosing} onOpenChange={setChoosing} wanted={form} service={own ? 'this service' : service.name} onPick={(model) => change({ model })} />
    </SettingsCard>
  );
}

const RULES: { id: keyof AIRules; label: string; example: string }[] = [
  { id: 'knowledge', label: 'About your business', example: 'What you sell, who it’s for, prices, and links the AI may use.' },
  { id: 'initial', label: 'First email', example: 'Under 100 words. Start with something about their store. End with a simple question.' },
  { id: 'followup_1', label: 'First follow-up', example: 'Two or three sentences with one short example. Don’t push.' },
  { id: 'followup_2', label: 'Later follow-ups', example: 'Friendly. Ask if now is a bad time, and say it’s fine to say no.' },
  { id: 'objection', label: 'Answering replies', example: 'If they ask the price, give it. If they’re not interested, thank them and stop.' },
];

function Rules() {
  const [rules, setRules] = useState<AIRules | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const load = () => api.getAIRules().then((r) => { setRules(r); setError(null); }, (e) => setError(errorText(e)));
  useEffect(() => { load(); }, []);

  if (error) return <SettingsCard title="Writing rules" description={error}><Button variant="outline" onClick={load}>Try again</Button></SettingsCard>;
  if (!rules) return <div role="status" aria-label="Loading" className="space-y-3 rounded-xl border border-border bg-card p-6"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-20 w-full" /></div>;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.saveAIRules(rules);
      toast({ title: 'Saved', description: 'The AI follows these from now on.' });
    } catch (err) {
      showError(err);
    }
    setSaving(false);
  };

  return (
    <SettingsCard title="Writing rules" description="The AI reads these before it writes an email or an answer. Leave out what you don’t need.">
      <form onSubmit={save} className="space-y-4">
        {RULES.map(({ id, label, example }) => (
          <div key={id} className="space-y-1.5">
            <label htmlFor={`rule-${id}`} className="block text-sm font-medium text-foreground">{label}</label>
            <Textarea id={`rule-${id}`} rows={3} placeholder={example} value={rules[id] || ''} onChange={(e) => setRules({ ...rules, [id]: e.target.value })} />
          </div>
        ))}
        <div className="flex justify-end border-t border-border pt-4">
          <Button type="submit" disabled={saving} className="w-full sm:w-auto">{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </SettingsCard>
  );
}

/** Settings → AI & rules: the AI service you bring, and the rules it writes by. */
export function AISettingsPanel() {
  const [tab, setTab] = useKept('ai-tab', 'connection');
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList aria-label="AI settings">
        <TabsTrigger value="connection">AI service</TabsTrigger>
        <TabsTrigger value="rules">Writing rules</TabsTrigger>
      </TabsList>
      <TabsContent value="connection"><Connection /></TabsContent>
      <TabsContent value="rules"><Rules /></TabsContent>
    </Tabs>
  );
}
