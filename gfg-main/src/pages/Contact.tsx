import { ListGroup } from "@/components/ui/list-row";
import { ChevronRight, Facebook, Instagram, Mail, MessageCircle } from "lucide-react";
import { SEO } from "@/components/SEO";
import { PageFrame, BackToDashboard } from "@/components/public/PageFrame";
import { SUPPORT_EMAIL, supportLink } from '@/lib/support';
import { Link } from 'react-router-dom';

const WAYS = [
  { icon: Mail, name: 'Email', detail: SUPPORT_EMAIL, href: supportLink() },
  { icon: MessageCircle, name: 'WhatsApp', detail: 'The quickest way to a reply', href: 'https://wa.me/2347058176122' },
  { icon: Instagram, name: 'Instagram', detail: '@peakconix', href: 'https://www.instagram.com/peakconix?utm_source=qr&igsh=Y2xoanAxN3RjM2oy' },
  { icon: Facebook, name: 'Facebook', detail: 'Our page', href: 'https://www.facebook.com/share/18ci8zQYkf/' },
];

export default function Contact() {
  return (
    <PageFrame>
      <SEO
        title="Contact Support - Direct Feedback & Custom Coding"
        description="Get in touch with the Peak Xender team. Reach out via email support or direct WhatsApp chat for rapid feedback, business integrations, custom development, or general inquiries."
        keywords={[
          'contact Peak Xender',
          'email outreach support',
          'Peak Xender custom development',
          'direct WhatsApp outreach tool'
        ]}
        schema={{
          '@context': 'https://schema.org',
          '@type': 'ContactPage',
          'name': 'Contact Peak Xender',
          'description': 'Get in touch with the Peak Xender team via support email or direct WhatsApp chat.',
          'contactPoint': [
            {
              '@type': 'ContactPoint',
              'contactType': 'customer support',
              'email': SUPPORT_EMAIL,
              'availableLanguage': ['English']
            },
            {
              '@type': 'ContactPoint',
              'contactType': 'WhatsApp developer chat',
              'telephone': '+2347058176122',
              'availableLanguage': ['English']
            }
          ]
        }}
      />
      <div className="mx-auto max-w-2xl space-y-6">
        <BackToDashboard />
        <div className="space-y-2">
          <h1 className="text-display font-bold">Contact us</h1>
          <p className="text-base text-muted-foreground">Questions, feedback or custom development: get in touch directly. We usually answer within 24 hours.</p>
        </div>
        <ListGroup>
          {WAYS.map(({ icon: Icon, name, detail, href }) => (
            <a key={name} href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="flex min-h-[60px] items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-link" />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-medium text-foreground">{name}</span>
                <span className="block break-words text-sm text-muted-foreground">{detail}</span>
              </span>
              <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            </a>
          ))}
        </ListGroup>
        <p className="text-base text-muted-foreground">Got an email you didn’t want? <Link to="/report-abuse" className="font-medium text-link hover:underline">Report it here</Link>.</p>
      </div>
    </PageFrame>
  );
}
