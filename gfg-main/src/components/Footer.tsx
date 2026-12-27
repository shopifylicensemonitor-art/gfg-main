import { Link } from 'react-router-dom';
import { Mail, MessageCircle, HelpCircle, Shield, FileText, Info, Home, Instagram, Facebook, BarChart3, BookOpen } from 'lucide-react';

export function Footer() {
  return (
    <footer className="w-full py-12 mt-20 border-t border-border">
      <div className="mx-auto max-w-4xl px-4 grid grid-cols-1 md:grid-cols-3 gap-8">
        {/* Brand Column */}
        <div className="space-y-3 text-center md:text-left">
          <p className="text-sm font-semibold tracking-tight text-foreground/90">Peak Xender</p>
          <p className="text-xs text-muted-foreground max-w-xs mx-auto md:mx-0 leading-relaxed">
            One email and its follow-ups, sent at your pace.
          </p>
        </div>

        {/* Navigation Column */}
        <div className="flex flex-col items-center md:items-start space-y-3">
          <h4 className="text-sm font-semibold text-muted-foreground/80">Navigation</h4>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-center md:text-left">
            <Link to="/" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <Home className="h-3 w-3" /> Home
            </Link>
            <Link to="/dashboard" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <BarChart3 className="h-3 w-3" /> Dashboard
            </Link>
            <Link to="/tracker" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <FileText className="h-3 w-3" /> Tracker
            </Link>
            <Link to="/help" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <HelpCircle className="h-3 w-3" /> Help
            </Link>
            <Link to="/about" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <Info className="h-3 w-3" /> About Us
            </Link>
            <Link to="/contact" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <Mail className="h-3 w-3" /> Contact
            </Link>
            <Link to="/privacy" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <Shield className="h-3 w-3" /> Privacy
            </Link>
            <Link to="/terms" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <FileText className="h-3 w-3" /> Terms
            </Link>
            <Link to="/blog" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <BookOpen className="h-3 w-3" /> Blog
            </Link>
            <Link to="/blog/mastering-cold-email-deliverability" className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-1.5 justify-center md:justify-start">
              <FileText className="h-3 w-3" /> Outreach Guide
            </Link>
          </div>
        </div>

        {/* Contact Column */}
        <div className="flex flex-col items-center md:items-start space-y-3">
          <h4 className="text-sm font-semibold text-muted-foreground/80">Get In Touch</h4>
          <div className="space-y-2 w-full max-w-[240px]">
            <a 
              href="mailto:peakconix@gmail.com" 
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-border/60 bg-card/50 hover:bg-primary/5 hover:border-primary/30 transition-all group"
            >
              <Mail className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
              <span className="text-xs font-mono text-muted-foreground group-hover:text-foreground transition-colors truncate">
                peakxender@gmail.com
              </span>
            </a>
            <a 
              href="https://wa.me/2347058176122" 
              target="_blank" 
              rel="noopener noreferrer" 
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-border/60 bg-card/50 hover:bg-success/5 hover:border-success/30 transition-all group"
            >
              <MessageCircle className="h-3.5 w-3.5 text-muted-foreground group-hover:text-success transition-colors" />
              <span className="text-xs font-mono text-muted-foreground group-hover:text-foreground transition-colors">
                +234 705 817 6122
              </span>
            </a>
            <a 
              href="https://www.instagram.com/peakconix" 
              target="_blank" 
              rel="noopener noreferrer" 
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-border/60 bg-card/50 hover:bg-destructive/5 hover:border-destructive/30 transition-all group"
            >
              <Instagram className="h-3.5 w-3.5 text-muted-foreground group-hover:text-destructive transition-colors" />
              <span className="text-xs font-mono text-muted-foreground group-hover:text-foreground transition-colors">
                @peakxender
              </span>
            </a>
            <a 
              href="https://www.facebook.com/share/18ci8zQYkf/" 
              target="_blank" 
              rel="noopener noreferrer" 
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-border/60 bg-card/50 hover:bg-primary/5 hover:border-primary/30 transition-all group"
            >
              <Facebook className="h-3.5 w-3.5 text-muted-foreground group-hover:text-link transition-colors" />
              <span className="text-xs font-mono text-muted-foreground group-hover:text-foreground transition-colors">
                Facebook Page
              </span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
