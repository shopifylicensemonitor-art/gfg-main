import React, { useState, useEffect, useRef } from 'react';
import { api, type Template } from '../api';
import { AppShell } from '@/components/AppShell';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { Layout, Plus, Trash2, Edit, ChevronDown, ChevronUp, Save, Eye, Sparkles, FileText, Info } from 'lucide-react';
import { ConfirmSheet, type ConfirmSheetProps } from '@/components/ui/confirm-sheet';
import { PageHeading } from '@/components/PageHeader';

interface TemplatesProps {
  requirePin?: (label: string, action: () => void) => void;
}

const defaultHtml = `<h2 style="color:#111;">Hello there!</h2>
<p>This is your email content. You can use HTML to style it.</p>
<p>Add images, buttons, links and more.</p>
<a href="https://yoursite.com" style="display:inline-block;padding:10px 20px;background:#111;color:#fff;border-radius:6px;text-decoration:none;">Click here</a>
<p style="color:#888;font-size:12px;margin-top:24px;">To unsubscribe, reply to this email.</p>`;

const defaultPlain = `Hello there!\n\nThis is your email content.\n\nTo unsubscribe, reply to this email.`;

export default function Templates({ requirePin }: TemplatesProps) {
  const [question, setQuestion] = useState<Omit<ConfirmSheetProps, 'open' | 'onOpenChange'> | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [showForm, setShowForm] = useState<boolean>(false);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Form State
  const [name, setName] = useState<string>('');
  const [subject, setSubject] = useState<string>('');
  const [bodyHtml, setBodyHtml] = useState<string>('');
  const [bodyPlain, setBodyPlain] = useState<string>('');
  
  const previewRef = useRef<HTMLIFrameElement | null>(null);

  const loadTemplates = async () => {
    try {
      const data = await api.getTemplates();
      setTemplates(data);
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Error loading templates',
        description: e.message || 'Could not fetch templates.'
      });
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  // Sync iframe preview
  useEffect(() => {
    if (previewRef.current && (showForm || editingTemplate)) {
      previewRef.current.srcdoc = `
        <html>
          <body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:16px;margin:0;font-size:13px;line-height:1.7;color:#111;">
            ${bodyHtml || '<p style="color:#888;font-style:italic">Email preview content goes here...</p>'}
          </body>
        </html>`;
    }
  }, [bodyHtml, showForm, editingTemplate]);

  const handleOpenNewForm = () => {
    setName('');
    setSubject('');
    setBodyHtml(defaultHtml);
    setBodyPlain(defaultPlain);
    setEditingTemplate(null);
    setShowForm(true);
  };

  const handleOpenEditForm = (t: Template) => {
    setName(t.name);
    setSubject(t.subject);
    setBodyHtml(t.body_html);
    setBodyPlain(t.body_plain);
    setEditingTemplate(t);
    setShowForm(true);
  };

  const handleSave = () => {
    const action = async () => {
      if (!name || !subject) {
        toast({
          variant: 'destructive',
          title: 'Missing fields',
          description: 'Template name and email subject line are required.'
        });
        return;
      }

      try {
        if (editingTemplate) {
          await api.updateTemplate(editingTemplate.id, {
            name, subject, body_html: bodyHtml, body_plain: bodyPlain
          });
          toast({
            title: 'Template updated',
            description: `Changes to "${name}" were saved.`
          });
        } else {
          await api.createTemplate({
            name, subject, body_html: bodyHtml, body_plain: bodyPlain
          });
          toast({
            title: 'Template saved',
            description: `"${name}" was created successfully.`
          });
        }
        setShowForm(false);
        loadTemplates();
      } catch (e: any) {
        toast({
          variant: 'destructive',
          title: 'Error saving template',
          description: e.message
        });
      }
    };

    if (requirePin) {
      requirePin('save templates changes', action);
    } else {
      action();
    }
  };

  const handleDelete = (id: number, name: string) => {
    const ask = () => setQuestion({
      title: `Delete “${name}”?`,
      message: 'This can’t be undone. Campaigns that already use its text keep it.',
      confirmLabel: 'Delete template',
      onConfirm: async () => {
        await api.deleteTemplate(id);
        toast({ title: 'Template deleted', description: name });
        loadTemplates();
      },
    });
    if (requirePin) requirePin('delete outreach templates', ask);
    else ask();
  };

  return (
    <AppShell>
      <SEO
        title="Email Outreach Templates - Peak Xender"
        description="Design reusable cold outreach HTML layouts with live preview frames and plain-text fallbacks."
        noindex={true}
      />
      <div className="space-y-6 font-sans">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <PageHeading description="Reusable HTML and plain-text emails for campaigns and Quick Send." />
            {!showForm && (
              <Button
                onClick={handleOpenNewForm}
              >
                <Plus className="h-4 w-4" />
                <span>New Template</span>
              </Button>
            )}
          </div>

          {/* Guidelines Banner */}
          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 flex gap-3 text-xs text-foreground leading-relaxed shadow-sm">
            <Info className="h-5 w-5 shrink-0 mt-0.5 text-link" />
            <div className="space-y-1">
              <p className="font-bold">Avoid spam folders using rotating content</p>
              <p>
                When launching campaign flows, you can specify multiple templates. Peak Xender dynamically rotates these layouts so that each recipient receives a slightly randomized version, disrupting signature filters and increasing inbox rates.
              </p>
            </div>
          </div>

          {/* Form Composer (Show when creating/editing) */}
          {showForm && (
            <Card className="rounded-xl border-0 bg-card shadow-none p-6 space-y-4 animate-in slide-in-from-top duration-300">
              <div className="flex justify-between items-center pb-3 border-b border-border/10">
                <h3 className="text-base font-bold text-foreground">
                  {editingTemplate ? 'Edit Template Details' : 'Design New Template'}
                </h3>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowForm(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleSave} className="gap-1.5 font-semibold">
                    <Save className="h-4 w-4" />
                    <span>Save Template</span>
                  </Button>
                </div>
              </div>

              {/* Title & Subject */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Template Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Sales Intro - Type A"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full bg-muted text-xs sm:text-sm rounded-xl border border-input px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Email Subject Line</label>
                  <input
                    type="text"
                    placeholder="e.g. Quick question about {{email}}"
                    value={subject}
                    onChange={e => setSubject(e.target.value)}
                    className="w-full bg-muted text-xs sm:text-sm rounded-xl border border-input px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                  />
                </div>
              </div>

              {/* Editor Workspace */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-muted-foreground flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  HTML Content &amp; Realtime Visualizer
                </label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border border-input rounded-xl overflow-hidden bg-card">
                  {/* Left: Code Editor */}
                  <div className="flex flex-col border-b md:border-b-0 md:border-r border-input">
                    <div className="bg-muted px-4 py-2 border-b border-input text-xs font-bold text-muted-foreground">
                      HTML Source Editor
                    </div>
                    <textarea
                      value={bodyHtml}
                      onChange={e => setBodyHtml(e.target.value)}
                      placeholder="Enter HTML layout..."
                      spellCheck={false}
                      className="w-full p-4 font-mono text-xs sm:text-xs leading-relaxed resize-y h-64 focus:outline-none bg-background text-foreground"
                    />
                  </div>
                  {/* Right: IFrame Preview */}
                  <div className="flex flex-col">
                    <div className="bg-muted px-4 py-2 border-b border-input text-xs font-bold text-muted-foreground flex items-center gap-1.5">
                      <Eye className="h-3 w-3 text-primary" />
                      Live Sandbox Preview
                    </div>
                    <iframe
                      ref={previewRef}
                      title="visual-preview"
                      sandbox="allow-same-origin"
                      className="w-full h-64 bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Plain Text Fallback */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-muted-foreground">
                  Plain-Text Alternative Quota (Spam Guard Fallback)
                </label>
                <textarea
                  value={bodyPlain}
                  onChange={e => setBodyPlain(e.target.value)}
                  placeholder="Enter fallback text email content..."
                  className="w-full bg-muted text-xs sm:text-sm rounded-xl border border-input p-3.5 min-h-[90px] focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary leading-relaxed"
                />
              </div>
            </Card>
          )}

          {/* Saved Templates List */}
          <Card className="rounded-xl border-0 bg-card shadow-none">
            <CardHeader className="border-b border-border/10 pb-4">
              <CardTitle className="text-base font-bold text-foreground">Saved Templates ({templates.length})</CardTitle>
              <CardDescription className="text-xs">Tap one to see how it looks.</CardDescription>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border/10">
              {templates.length === 0 ? (
                <div className="text-center p-12 text-muted-foreground text-xs space-y-2">
                  <Layout className="h-8 w-8 mx-auto opacity-30" />
                  <p>No templates yet. Save an email here to use it again.</p>
                </div>
              ) : (
                templates.map(t => {
                  const isExpanded = expandedId === t.id;
                  return (
                    <div key={t.id} className="transition-colors hover:bg-muted/5">
                      {/* Row Header */}
                      <div className="p-4 flex items-center justify-between gap-3 cursor-pointer" onClick={() => setExpandedId(isExpanded ? null : t.id)}>
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <div className="h-10 w-10 bg-primary/10 text-primary border border-primary/20 rounded-xl flex items-center justify-center shrink-0">
                            <FileText className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-xs sm:text-sm text-foreground truncate">{t.name}</div>
                            <div className="text-xs text-muted-foreground truncate">
                              Subject: {t.subject} · Created: {new Date(t.created_at).toLocaleDateString()}
                            </div>
                          </div>
                        </div>

                        {/* Actions & Chevron */}
                        <div className="flex items-center gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenEditForm(t)}
                            className="text-muted-foreground"
                            title="Edit"
                            aria-label={`Edit ${t.name}`}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleDelete(t.id, t.name)}
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            title="Delete"
                            aria-label={`Delete ${t.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setExpandedId(isExpanded ? null : t.id)}
                            aria-label={isExpanded ? `Hide ${t.name}` : `Show ${t.name}`}
                            aria-expanded={isExpanded}
                            className="text-muted-foreground"
                          >
                            {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                          </Button>
                        </div>
                      </div>

                      {/* Expanded Preview Sandbox */}
                      {isExpanded && (
                        <div className="px-4 pb-4 animate-in fade-in duration-200">
                          <div className="rounded-xl border border-border bg-white overflow-hidden shadow-inner">
                            <div className="bg-muted border-b border-border px-3.5 py-1.5 text-xs font-bold text-muted-foreground">
                              Visual Live Sandbox Frame
                            </div>
                            <iframe
                              srcDoc={`
                                <html>
                                  <body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:16px;margin:0;font-size:13px;line-height:1.7;color:#111;">
                                    ${t.body_html}
                                  </body>
                                </html>`}
                              title={`preview-${t.id}`}
                              sandbox="allow-same-origin"
                              className="w-full h-48 bg-white border-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
      </div>
      {question && <ConfirmSheet open onOpenChange={(open) => { if (!open) setQuestion(null); }} {...question} />}
    </AppShell>
  );
}
