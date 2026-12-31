import { useState } from 'react';
import {
  CheckCircle2, Lock, Mail, MessageSquare, Phone, QrCode, Send,
  ShieldCheck, Upload, Wifi, Zap,
} from 'lucide-react';
import { BackendApi } from '../utils/api.ts';

const STEPS = [
  {
    num: '1',
    icon: Wifi,
    title: 'Connect to the Same Wi-Fi',
    desc: 'Make sure both your phone and computer (or two phones) are on the same Wi-Fi or phone hotspot.',
  },
  {
    num: '2',
    icon: Upload,
    title: 'Pick Your Files or Folder',
    desc: 'Tap Send Files and choose photos, videos, APKs, documents, or an entire folder — no size anxiety.',
  },
  {
    num: '3',
    icon: QrCode,
    title: 'Scan QR or Enter the 6-Character Code',
    desc: 'On the other device, scan the QR code with your camera or open Receive Files and type the code.',
  },
  {
    num: '4',
    icon: Zap,
    title: 'Accept & Transfer at High Speed',
    desc: 'Tap Accept & Save. Received files stay organized by format in My Files, and sent files appear in History.',
  },
];

const REASONS = [
  'General Question',
  'Transfer Speed / Connection Help',
  'Report a Bug',
  'Feature Request',
  'Business / Collaboration',
];

export default function AboutView({ lanUrl }: { lanUrl: string }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [reason, setReason] = useState(REASONS[0]);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmittedMsg('');

    if (!name.trim()) { setError('Please enter your name.'); return; }
    if (!email.trim() || !email.includes('@')) { setError('Please enter a valid email address.'); return; }
    if (!message.trim()) { setError('Please tell us why you are contacting us.'); return; }

    setSubmitting(true);
    const resp = await BackendApi.submitContact({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      reason,
      message: message.trim(),
    });
    setSubmitting(false);

    if (!resp.ok) {
      setError(resp.error || 'Could not send your message. Please try again.');
      return;
    }

    setSubmittedMsg(resp.message || 'Thank you! Your message has been received.');
    setName('');
    setEmail('');
    setPhone('');
    setReason(REASONS[0]);
    setMessage('');
  };

  return (
    <div className="flex flex-col gap-6 max-w-4xl mx-auto w-full">
      {/* Hero / Brand Overview */}
      <section className="neo-surface rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
        <div className="w-20 h-20 rounded-2xl bg-white p-1.5 shadow-sm border border-black/10 flex items-center justify-center shrink-0 overflow-hidden">
          <img src="/xender-neo-logo.png" alt="fileDroprr logo" className="w-full h-full object-contain" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl sm:text-3xl font-bold neo-text">
            About file<span className="text-[#FF6A00]">Droprr</span>
          </h1>
          <p className="mt-1 text-sm font-medium neo-muted">Share Anything. Anywhere. Securely.</p>
          <p className="mt-3 text-sm neo-subtle leading-relaxed">
            fileDroprr is a fast, private, cross-device file sharing app built for everyday use over local Wi-Fi or hotspot.
            Share photos, HD videos, APKs, documents, and entire folders between phones and computers — with no cloud uploads,
            no cables, and no sign-up required.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/12 text-emerald-500 font-medium">
              <Lock className="w-3.5 h-3.5" />Private &amp; Local
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-neo-blue/12 text-neo-blue font-medium">
              <Zap className="w-3.5 h-3.5" />Turbo Wi-Fi Speed
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full neo-elevated neo-muted font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-neo-blue" />Verified Transfers
            </span>
          </div>
        </div>
      </section>

      {/* How to Use */}
      <section className="neo-surface rounded-2xl p-6 flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-bold neo-text">How to Use fileDroprr</h2>
          <p className="text-xs neo-subtle mt-0.5">
            Open <span className="font-mono neo-text">{lanUrl || window.location.origin}</span> on the other device and follow these 4 quick steps.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {STEPS.map(({ num, icon: Icon, title, desc }) => (
            <div key={num} className="neo-elevated rounded-xl p-4 flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-neo-blue/15 text-neo-blue flex items-center justify-center shrink-0 relative">
                <Icon className="w-5 h-5" />
                <span className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-neo-blue text-white text-[10px] font-bold flex items-center justify-center">
                  {num}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-semibold neo-text">{title}</h3>
                <p className="text-xs neo-subtle mt-1 leading-relaxed">{desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl bg-neo-blue/8 border border-neo-blue/20 px-4 py-3 text-xs neo-muted leading-relaxed">
          <strong className="neo-text">Tip for fastest speed:</strong> Keep <strong>Standard Direct (WebRTC)</strong> selected for cloud or cross-network transfers (direct peer-to-peer). On the same 5 GHz Wi-Fi or hotspot with a local server, switch to <strong>Turbo Wi-Fi</strong> in Settings for high-speed LAN streaming.
        </div>
      </section>

      {/* Contact Us Form */}
      <section className="neo-surface rounded-2xl p-6 flex flex-col gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-neo-blue/15 text-neo-blue flex items-center justify-center">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold neo-text">Contact Us</h2>
            <p className="text-xs neo-subtle">Have a question, feedback, or need help? Drop us a quick message.</p>
          </div>
        </div>

        {submittedMsg && (
          <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-4 py-3 flex items-center gap-2.5 text-sm text-emerald-500 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{submittedMsg}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-500/12 border border-rose-500/30 px-4 py-3 text-xs text-rose-500 font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="contact-name" className="text-xs font-semibold neo-text">Full Name *</label>
            <input
              id="contact-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="Your name"
              className="neo-input px-3.5 py-2.5 rounded-xl text-sm"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="contact-email" className="text-xs font-semibold neo-text inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-neo-blue" />Email Address *
            </label>
            <input
              id="contact-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={120}
              placeholder="you@example.com"
              className="neo-input px-3.5 py-2.5 rounded-xl text-sm"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="contact-phone" className="text-xs font-semibold neo-text inline-flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-neo-blue" />Contact Number (optional)
            </label>
            <input
              id="contact-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={30}
              placeholder="+91 98765 43210"
              className="neo-input px-3.5 py-2.5 rounded-xl text-sm"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="contact-reason" className="text-xs font-semibold neo-text">Why are you contacting us?</label>
            <select
              id="contact-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="neo-input px-3.5 py-2.5 rounded-xl text-sm"
            >
              {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          <div className="sm:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="contact-message" className="text-xs font-semibold neo-text">Message *</label>
            <textarea
              id="contact-message"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={1500}
              placeholder="Tell us how we can help you..."
              className="neo-input px-3.5 py-2.5 rounded-xl text-sm resize-y"
            />
          </div>

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="focus-neo inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-neo-blue hover:bg-neo-bright disabled:opacity-50 text-white text-sm font-semibold"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Sending...' : 'Send Message'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
