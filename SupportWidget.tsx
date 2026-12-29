import React, { useEffect, useRef, useState } from 'react';
import { Headphones, ImagePlus, Send, X, ArrowLeft, CheckCircle2, Clock } from 'lucide-react';
import type { SupportMessage, SupportTicket, UserPublic } from '../shared/types.ts';
import { apiRequest, formatDateTime, formatElapsed, readImageAsDataUrl, screenshotUrl } from '../lib/api.ts';

interface SupportWidgetProps {
  token: string;
  user: UserPublic;
  initialOnline: boolean;
  initialStatusNote: string;
  openRequestCount?: number;
}

export function SupportWidget({
  token,
  user,
  initialOnline,
  initialStatusNote,
  openRequestCount = 0,
}: SupportWidgetProps) {
  const [open, setOpen] = useState(false);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [messagesByTicket, setMessagesByTicket] = useState<Record<string, SupportMessage[]>>({});
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [online, setOnline] = useState(initialOnline);
  const [statusNote, setStatusNote] = useState(initialStatusNote);
  const [subject, setSubject] = useState('');
  const [draft, setDraft] = useState('');
  const [attachmentDataUrl, setAttachmentDataUrl] = useState<string | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const fileRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadTickets = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{
        tickets: SupportTicket[];
        messagesByTicket: Record<string, SupportMessage[]>;
        supportOnline: boolean;
        supportStatusNote: string;
      }>('/api/user/support/tickets', { token });
      setTickets(data.tickets);
      setMessagesByTicket(data.messagesByTicket);
      setOnline(data.supportOnline);
      setStatusNote(data.supportStatusNote);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load support chat.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      loadTickets();
      const timer = setInterval(() => setNowMs(Date.now()), 1000);
      return () => clearInterval(timer);
    }
  }, [open, token]);

  useEffect(() => {
    if (openRequestCount > 0) {
      setOpen(true);
    }
  }, [openRequestCount]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeTicketId, messagesByTicket, open]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await readImageAsDataUrl(file);
      setAttachmentDataUrl(url);
      setAttachmentName(file.name);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid image file.');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() && !attachmentDataUrl) return;
    setSending(true);
    setError(null);
    try {
      if (!activeTicketId) {
        const res = await apiRequest<{ ticket: SupportTicket; message: SupportMessage }>(
          '/api/user/support/tickets',
          {
            method: 'POST',
            token,
            body: {
              subject: subject.trim() || 'Account & Payment Support',
              message: draft.trim(),
              screenshotDataUrl: attachmentDataUrl ?? undefined,
            },
          }
        );
        setTickets((prev) => [res.ticket, ...prev]);
        setMessagesByTicket((prev) => ({ ...prev, [res.ticket.id]: [res.message] }));
        setActiveTicketId(res.ticket.id);
        setSubject('');
      } else {
        const res = await apiRequest<{ message: SupportMessage }>(
          `/api/user/support/tickets/${activeTicketId}/messages`,
          {
            method: 'POST',
            token,
            body: {
              message: draft.trim(),
              screenshotDataUrl: attachmentDataUrl ?? undefined,
            },
          }
        );
        setMessagesByTicket((prev) => ({
          ...prev,
          [activeTicketId]: [...(prev[activeTicketId] ?? []), res.message],
        }));
        setTickets((prev) =>
          prev.map((t) =>
            t.id === activeTicketId ? { ...t, updatedAt: res.message.createdAt, status: t.status === 'resolved' ? 'open' : t.status } : t
          )
        );
      }
      setDraft('');
      setAttachmentDataUrl(null);
      setAttachmentName(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const activeTicket = tickets.find((t) => t.id === activeTicketId) ?? null;
  const activeMessages = activeTicketId ? messagesByTicket[activeTicketId] ?? [] : [];

  return (
    <>
      {/* Fixed Bright Red Circular Customer Support Icon on RIGHT SIDE */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close Customer Support' : 'Open Customer Support'}
        className="fixed right-4 bottom-20 lg:bottom-6 z-50 w-14 h-14 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] active:scale-95 text-white ring-2 ring-white/25 shadow-[0_8px_28px_rgba(220,38,38,0.55)] flex items-center justify-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5C451] cursor-pointer"
      >
        {open ? <X className="w-6 h-6" strokeWidth={2.2} /> : <Headphones className="w-7 h-7" strokeWidth={2} />}
      </button>

      {/* Smooth Slide-Up Chat Window */}
      <div
        className={`fixed right-3 sm:right-5 bottom-36 lg:bottom-24 z-50 w-[calc(100vw-24px)] sm:w-[400px] max-h-[72vh] flex flex-col rounded-2xl overflow-hidden bg-[#0A1411] border border-[#1E362E] shadow-[0_24px_60px_rgba(0,0,0,0.75)] transition-all duration-200 origin-bottom-right ${
          open ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto' : 'opacity-0 scale-95 translate-y-3 pointer-events-none'
        }`}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0F241C] via-[#132B22] to-[#0E1E18] px-4 py-3.5 border-b border-[#1E362E] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold tracking-wider text-[#F5C451] leading-snug">
              AL BARAKAH INVESTMENT CUSTOMER SUPPORT
            </h3>
            <div className="mt-1 flex items-center gap-2 text-xs">
              <span className={online ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-medium'}>
                {online ? 'ONLINE NOW' : 'SUPPORT OFFLINE · TICKET QUEUE'}
              </span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="font-mono-num text-slate-300 truncate">{user.userId}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Minimize support chat"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[260px]">
          {activeTicket ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1E362E]">
                <button
                  type="button"
                  onClick={() => setActiveTicketId(null)}
                  className="inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 font-medium whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  All Tickets
                </button>
                <div className="text-right min-w-0">
                  <div className="text-xs font-mono-num text-slate-200">{activeTicket.id}</div>
                  <div className="text-[11px] text-slate-400">
                    {activeTicket.status === 'resolved' ? (
                      <span className="text-emerald-400 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Resolved
                      </span>
                    ) : (
                      <span className="text-amber-300 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {activeTicket.status.replace('_', ' ')} · {formatElapsed(activeTicket.createdAt, nowMs)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {activeMessages.map((m) => {
                  const isUser = m.senderRole === 'user';
                  const img = screenshotUrl(m.screenshotFile, token);
                  return (
                    <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          isUser
                            ? 'bg-emerald-600/25 border border-emerald-500/35 text-emerald-50'
                            : 'bg-[#142620] border border-[#234136] text-slate-100'
                        }`}
                      >
                        <div className="text-[10px] text-slate-400 mb-1">
                          {isUser ? 'You' : m.senderName} · {formatDateTime(m.createdAt)}
                        </div>
                        <p className="whitespace-pre-wrap break-words">{m.message}</p>
                        {img && (
                          <a href={img} target="_blank" rel="noreferrer" className="block mt-2">
                            <img
                              src={img}
                              alt="Support attachment"
                              referrerPolicy="no-referrer"
                              className="max-h-40 rounded-lg border border-white/10 object-cover"
                            />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
            </>
          ) : (
            <>
              {/* Welcome Message in English & Urdu */}
              <div className="rounded-xl bg-[#0F1F1A] border border-[#1E362E] p-3.5 space-y-2.5">
                <p className="text-xs text-slate-100 leading-relaxed whitespace-pre-line">
                  Welcome to Al Barakah Baraka Investment!{'\n\n'}Welcome! How can I help you today?
                </p>
                <div className="border-t border-[#1E362E] pt-2">
                  <p dir="rtl" className="font-urdu text-sm text-[#F5C451] text-right">
                    {online
                      ? 'السلام علیکم! البرکہ انویسٹمنٹ کسٹمر سپورٹ میں خوش آمدید۔ ہمارا نمائندہ اس وقت آن لائن ہے۔ میں آپ کی کیا مدد کر سکتا ہوں؟'
                      : 'السلام علیکم! البرکہ انویسٹمنٹ کسٹمر سپورٹ میں خوش آمدید۔ اس وقت لائیو ایجنٹ دستیاب نہیں، براہِ کرم اپنا ٹکٹ چھوڑ دیں، ہماری ٹیم جلد جواب دے گی۔'}
                  </p>
                </div>
                {!online && (
                  <p className="text-[11px] text-amber-200/90 pt-1">
                    Live agent status: Offline. {statusNote}
                  </p>
                )}
              </div>

              {/* Ticket Creation Subject */}
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">New Ticket Subject</label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Deposit verification, withdrawal, or VIP plan help"
                  className="w-full rounded-lg bg-[#0E1B17] border border-[#1E362E] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Previous Tickets */}
              <div className="pt-1">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-slate-300">Your Support Tickets</span>
                  {loading && <span className="text-[11px] text-slate-400">Loading...</span>}
                </div>
                {tickets.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">No tickets yet. Send a message below to open a ticket.</p>
                ) : (
                  <div className="divide-y divide-[#1E362E] border-t border-b border-[#1E362E]">
                    {tickets.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTicketId(t.id)}
                        className="w-full py-2.5 text-left hover:bg-white/[0.03] transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-100 truncate">{t.subject}</div>
                          <div className="text-[11px] text-slate-400 font-mono-num">
                            {t.id} · {t.status}
                          </div>
                        </div>
                        <div className="text-[11px] text-amber-300 font-mono-num whitespace-nowrap">
                          {t.status === 'resolved' ? 'Closed' : formatElapsed(t.createdAt, nowMs)}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {error && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}
        </div>

        {/* Composer */}
        <form onSubmit={handleSend} className="p-3 border-t border-[#1E362E] bg-[#08110E] space-y-2">
          {attachmentName && (
            <div className="flex items-center justify-between text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-md px-2.5 py-1.5">
              <span className="truncate">{attachmentName}</span>
              <button
                type="button"
                onClick={() => {
                  setAttachmentDataUrl(null);
                  setAttachmentName(null);
                  if (fileRef.current) fileRef.current.value = '';
                }}
                className="text-slate-300 hover:text-white ml-2"
              >
                Remove
              </button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Upload screenshot"
              className="min-w-[40px] min-h-[40px] rounded-lg bg-[#12221D] border border-[#1E362E] text-slate-300 hover:text-white hover:border-emerald-500/50 flex items-center justify-center transition-colors"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={activeTicket ? 'Write a reply...' : 'Describe how we can help...'}
              className="flex-1 min-w-0 rounded-lg bg-[#12221D] border border-[#1E362E] px-3 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={sending || (!draft.trim() && !attachmentDataUrl)}
              aria-label="Send message"
              className="min-w-[40px] min-h-[40px] rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#04120D] flex items-center justify-center transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
