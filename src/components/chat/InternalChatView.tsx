"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Paperclip,
  Pencil,
  RefreshCw,
  Reply,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  clearChatThread,
  deleteChatMessage,
  editChatMessage,
  getChatContacts,
  getChatThread,
  searchChatReferences,
  sendChatMessage,
  toggleChatReaction,
  uploadChatAttachment,
  type ChatContact,
  type ChatMessageItem,
  type ChatReferenceItem,
} from "@/server/actions/internal-chat";

import { getChatPollDelay, mergeChatWindow } from "@/lib/chat-window";

const IDLE_SLOW_MS = 120_000;
const IDLE_STOP_MS = 300_000;
const FULL_RECONCILE_MS = 60_000;
const QUICK_REACTIONS = ["👍", "✅", "🙏"] as const;

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function ChatAvatar({
  name,
  avatarUrl,
}: {
  name: string;
  avatarUrl: string | null;
}) {
  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={name}
        className="h-9 w-9 shrink-0 rounded-full object-cover border border-border/60"
      />
    );
  }
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
      {getInitials(name)}
    </span>
  );
}

function getDateDividerLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(d, now)) return "Hari Ini";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return "Kemarin";

  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function isImageAttachment(type: string | null, url: string | null): boolean {
  if (type?.startsWith("image/")) return true;
  if (!url) return false;
  return /\.(png|jpe?g|gif|webp)(\?|$)/i.test(url);
}

function renderMessageBody(body: string, isMine: boolean) {
  const parts = body.split(/(\[\[[^[\]|]+\|\/[^[\]]+\]\])/g);
  return parts.map((part, idx) => {
    const match = part.match(/^\[\[([^[\]|]+)\|(\/[^[\]]+)\]\]$/);
    if (match) {
      const [, label, href] = match;
      return (
        <Link
          key={idx}
          href={href!}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium underline-offset-2 hover:underline mx-0.5 align-baseline",
            isMine
              ? "bg-primary-foreground/20 text-primary-foreground"
              : "bg-primary/10 text-primary",
          )}
        >
          <span>{label}</span>
          <ExternalLink className="h-3 w-3 shrink-0" />
        </Link>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function InternalChatView({
  currentUserId,
  initialContacts,
  initialPeerId = null,
}: {
  currentUserId: string;
  initialContacts: ChatContact[];
  initialPeerId?: string | null;
}) {
  const [contacts, setContacts] = useState<ChatContact[]>(initialContacts);
  const [search, setSearch] = useState("");
  const [contactFilter, setContactFilter] = useState<"recent" | "unread" | "all">("recent");
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(() => !!initialPeerId && initialContacts.some((c) => c.id === initialPeerId));
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(() => {
    if (initialPeerId && initialContacts.some((c) => c.id === initialPeerId)) {
      return initialPeerId;
    }
    return null;
  });
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    url: string;
    name: string;
    type: string;
  } | null>(null);
  const [clearing, setClearing] = useState(false);

  // Enrichment: Reply, Edit, dan Cari Pesan (client-side)
  const [replyTo, setReplyTo] = useState<{ id: string; preview: string } | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [showMsgSearch, setShowMsgSearch] = useState(false);
  const [msgSearch, setMsgSearch] = useState("");

  // Slash command "/" untuk mention entitas ARKA (Project, Kelas, Surat)
  const [slashResults, setSlashResults] = useState<ChatReferenceItem[]>([]);
  const [slashLoading, setSlashLoading] = useState(false);

  const slashMatch = useMemo(() => draft.match(/(?:^|\s)\/([^\s]*)$/), [draft]);
  const slashQuery = slashMatch ? (slashMatch[1] ?? "") : null;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const messageScrollRef = useRef<HTMLDivElement | null>(null);
  const activePeerRef = useRef(selectedPeerId);
  const threadRequestRef = useRef(0);
  const snapshotRef = useRef<{ peerId: string; rows: ChatMessageItem[] } | null>(null);
  const lastFullSyncRef = useRef(0);
  const lastActivityRef = useRef(0);

  const selectedPeer = useMemo(
    () => contacts.find((c) => c.id === selectedPeerId) ?? null,
    [contacts, selectedPeerId],
  );

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      const matches = !q || c.namaLengkap.toLowerCase().includes(q) || (c.divisiNama ?? "").toLowerCase().includes(q);
      return matches && (contactFilter === "all" || (contactFilter === "unread" ? c.unreadCount > 0 : !!c.lastMessageAt));
    }).sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? "") || a.namaLengkap.localeCompare(b.namaLengkap));
  }, [contacts, search, contactFilter]);
  const unreadTotal = contacts.reduce((sum, c) => sum + c.unreadCount, 0);

  const displayedMessages = useMemo(() => {
    const q = msgSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.body.toLowerCase().includes(q) ||
        (m.attachmentName ?? "").toLowerCase().includes(q),
    );
  }, [messages, msgSearch]);

  const loadThread = useCallback(async (peerId: string, silent = false, incremental = false) => {
    const request = ++threadRequestRef.current;
    if (!silent) setLoadingThread(true);
    try {
      const previous = snapshotRef.current?.peerId === peerId ? snapshotRef.current.rows : [];
      const cursor = incremental ? previous[previous.length - 1]?.createdAt : undefined;
      const fetched = await getChatThread(peerId, cursor);
      if (activePeerRef.current !== peerId || request !== threadRequestRef.current) return;
      const rows = cursor ? mergeChatWindow(previous, fetched) : fetched;
      if (!cursor) lastFullSyncRef.current = Date.now();
      snapshotRef.current = { peerId, rows };
      setMessages(rows);
      const last = rows[rows.length - 1];
      setContacts((prev) =>
        prev.map((c) => (c.id === peerId ? { ...c, unreadCount: 0, lastMessage: last ? last.body.trim() || (last.attachmentName ? `📎 ${last.attachmentName}` : "Lampiran") : null, lastMessageAt: last?.createdAt ?? null } : c)),
      );
    } catch {
      if (!silent && activePeerRef.current === peerId && request === threadRequestRef.current) toast.error("Gagal memuat pesan.");
    } finally {
      if (activePeerRef.current === peerId && request === threadRequestRef.current) setLoadingThread(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedPeerId || (!desktop && !mobileThreadOpen)) return;
    setReplyTo(null);
    setEditingMsgId(null);
    setMsgSearch("");
    setShowMsgSearch(false);
    void loadThread(selectedPeerId);
  }, [selectedPeerId, loadThread, desktop, mobileThreadOpen]);

  useEffect(() => {
    if (!msgSearch) {
      const pane = messageScrollRef.current;
      if (pane) pane.scrollTop = pane.scrollHeight;
    }
  }, [messages.length, selectedPeerId, msgSearch, mobileThreadOpen]);

  // Poll only an open thread. Reconcile edits, deletions, reactions and read
  // receipts periodically; between reconciliations fetch the incremental window.
  useEffect(() => {
    if (!selectedPeerId || (!desktop && !mobileThreadOpen) || sending || loadingThread || clearing) return;
    if (!lastActivityRef.current) lastActivityRef.current = Date.now();
    let disposed = false;
    let running = false;
    let timer: number | undefined;
    const stop = () => { if (timer !== undefined) window.clearTimeout(timer); timer = undefined; };
    const schedule = () => {
      stop();
      const idle = Date.now() - lastActivityRef.current;
      const delay = getChatPollDelay(idle, document.visibilityState === "visible");
      if (disposed || running || delay === null) return;
      timer = window.setTimeout(() => { void poll(); }, delay);
    };
    const poll = async (forceFull = false) => {
      stop();
      if (disposed || running || document.visibilityState !== "visible" || Date.now() - lastActivityRef.current >= IDLE_STOP_MS) return;
      running = true;
      try {
        await loadThread(selectedPeerId, true, !forceFull && Date.now() - lastFullSyncRef.current < FULL_RECONCILE_MS);
      } finally {
        running = false;
        schedule();
      }
    };
    const activity = () => {
      const wasIdle = Date.now() - lastActivityRef.current >= IDLE_SLOW_MS;
      lastActivityRef.current = Date.now();
      if (wasIdle && document.visibilityState === "visible") void poll(true);
      else if (timer === undefined) schedule();
    };
    const visibility = () => {
      if (document.visibilityState !== "visible") { stop(); return; }
      lastActivityRef.current = Date.now();
      void poll(true);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach(event => window.addEventListener(event, activity, { passive: true }));
    window.addEventListener("focus", activity);
    document.addEventListener("visibilitychange", visibility);
    schedule();
    return () => {
      disposed = true;
      stop();
      events.forEach(event => window.removeEventListener(event, activity));
      window.removeEventListener("focus", activity);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [selectedPeerId, loadThread, desktop, mobileThreadOpen, sending, loadingThread, clearing]);

  useEffect(() => {
    if (slashQuery === null || slashQuery.length < 2) {
      setSlashResults([]);
      setSlashLoading(false);
      return;
    }

    let cancelled = false;
    setSlashLoading(true);
    const timer = window.setTimeout(() => {
      searchChatReferences(slashQuery)
        .then((items) => {
          if (!cancelled) setSlashResults(items);
        })
        .catch(() => {
          if (!cancelled) setSlashResults([]);
        })
        .finally(() => {
          if (!cancelled) setSlashLoading(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slashQuery]);

  function handleSelectReference(item: ChatReferenceItem) {
    const token = `[[${item.category}: ${item.title}|${item.href}]] `;
    setDraft((prev) => prev.replace(/(^|\s)\/[^\s]*$/, `$1${token}`));
    setSlashResults([]);
    textInputRef.current?.focus();
  }

  async function handleRefresh() {
    try {
      const freshContacts = await getChatContacts();
      setContacts(freshContacts.contacts);
      if (selectedPeerId && (desktop || mobileThreadOpen)) await loadThread(selectedPeerId, true);
    } catch {
      toast.error("Gagal memperbarui percakapan.");
    }
  }

  async function uploadFile(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await uploadChatAttachment(fd);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setPendingAttachment({ url: res.url, name: res.name, type: res.type });
      toast.success(`Lampiran "${res.name}" siap dikirim.`);
    } catch {
      toast.error("Gagal mengunggah lampiran.");
    } finally {
      setUploading(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await uploadFile(file);
  }

  // #1 Paste Screenshot langsung (Ctrl+V)
  async function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          const named = new File(
            [file],
            `screenshot-${Date.now()}.png`,
            { type: file.type || "image/png" },
          );
          await uploadFile(named);
          return;
        }
      }
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPeerId) return;
    const text = draft.trim();

    // Mode Edit Pesan
    if (editingMsgId) {
      if (!text) return;
      setSending(true);
      try {
        const res = await editChatMessage({
          messageId: editingMsgId,
          body: text,
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        ++threadRequestRef.current;
        lastFullSyncRef.current = 0;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === editingMsgId
              ? { ...m, body: res.body, editedAt: res.editedAt }
              : m,
          ),
        );
        setEditingMsgId(null);
        setDraft("");
        toast.success("Pesan diperbarui.");
      } finally {
        setSending(false);
      }
      return;
    }

    if (!text && !pendingAttachment) return;

    setSending(true);
    setDraft("");
    const attachmentToSend = pendingAttachment;
    const replyToSend = replyTo;
    setPendingAttachment(null);
    setReplyTo(null);

    try {
      const res = await sendChatMessage({
        receiverId: selectedPeerId,
        body: text,
        attachmentUrl: attachmentToSend?.url ?? null,
        attachmentName: attachmentToSend?.name ?? null,
        attachmentType: attachmentToSend?.type ?? null,
        replyToId: replyToSend?.id ?? null,
        replyToPreview: replyToSend?.preview ?? null,
      });
      if (!res.ok) {
        toast.error(res.error);
        setDraft(text);
        setPendingAttachment(attachmentToSend);
        setReplyTo(replyToSend);
        return;
      }
      ++threadRequestRef.current;
      lastFullSyncRef.current = 0;
      setMessages((prev) => [...prev, res.message]);
      const preview =
        res.message.body ||
        (res.message.attachmentName ? `📎 ${res.message.attachmentName}` : "Lampiran");
      setContacts((prev) =>
        prev.map((c) =>
          c.id === selectedPeerId
            ? {
                ...c,
                lastMessage: preview,
                lastMessageAt: res.message.createdAt,
              }
            : c,
        ),
      );
    } catch {
      toast.error("Gagal mengirim pesan.");
      setDraft(text);
      setPendingAttachment(attachmentToSend);
      setReplyTo(replyToSend);
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(messageId: string) {
    const res = await deleteChatMessage(messageId);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    ++threadRequestRef.current;
    lastFullSyncRef.current = 0;
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    toast.success("Pesan dihapus.");
  }

  async function handleToggleReaction(messageId: string, emoji: string) {
    const res = await toggleChatReaction({ messageId, emoji });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    ++threadRequestRef.current;
    lastFullSyncRef.current = 0;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, reactions: res.reactions } : m,
      ),
    );
  }

  async function handleClearThread() {
    if (!selectedPeer) return;
    const ok = window.confirm(
      `Hapus seluruh riwayat chat dengan ${selectedPeer.namaLengkap}? Tindakan ini akan menghapus pesan dari database dan tidak dapat dibatalkan.`,
    );
    if (!ok) return;

    setClearing(true);
    try {
      const res = await clearChatThread(selectedPeer.id);
      if (!res.ok) {
        toast.error("Gagal membersihkan percakapan.");
        return;
      }
      ++threadRequestRef.current;
      lastFullSyncRef.current = 0;
      setMessages([]);
      setContacts((prev) =>
        prev.map((c) =>
          c.id === selectedPeer.id
            ? { ...c, lastMessage: null, lastMessageAt: null, unreadCount: 0 }
            : c,
        ),
      );
      toast.success("Seluruh riwayat chat berhasil dihapus.");
    } finally {
      setClearing(false);
    }
  }

  return (
    <Card className="rounded-[24px] overflow-hidden grid grid-rows-[minmax(0,1fr)] gap-0 py-0 h-[max(260px,calc(100dvh-180px-var(--mobile-nav-height)-var(--mobile-nav-bottom)-var(--mobile-nav-logo-rise)))] md:h-[75vh] md:min-h-[560px] md:grid-cols-[300px_minmax(0,1fr)]">
      {/* Daftar Kontak */}
      <div className={cn("min-h-0 min-w-0 flex-col md:border-r border-border/60 md:flex", mobileThreadOpen && selectedPeer ? "hidden" : "flex")}>
        <div className="p-3 border-b border-border/60 flex shrink-0 items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau divisi..."
              className="pl-8 h-9"
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0"
            onClick={handleRefresh}
            title="Refresh percakapan"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-border/60 px-3 py-2">
          {([{ value: "recent", label: "Chat" }, { value: "unread", label: `Belum dibaca${unreadTotal ? ` (${unreadTotal})` : ""}` }, { value: "all", label: "Anggota" }] as const).map((filter) => (
            <Button key={filter.value} type="button" size="sm" variant={contactFilter === filter.value ? "default" : "ghost"} aria-pressed={contactFilter === filter.value} onClick={() => setContactFilter(filter.value)} className="min-h-10 rounded-full px-2.5 text-xs">{filter.label}</Button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain divide-y divide-border/40">
          {filteredContacts.length === 0 ? (
            <p className="p-4 text-xs text-muted-foreground text-center">
              {search.trim() ? "Tidak ada hasil pencarian." : contactFilter === "unread" ? "Tidak ada pesan belum dibaca." : contactFilter === "recent" ? "Belum ada percakapan. Pilih Anggota untuk memulai chat." : "Tidak ada anggota ditemukan."}
            </p>
          ) : (
            filteredContacts.map((c) => {
              const active = c.id === selectedPeerId;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={sending || uploading || clearing}
                  onClick={() => {
                    if (c.id !== selectedPeerId) {
                      activePeerRef.current = c.id;
                      ++threadRequestRef.current;
                      lastActivityRef.current = Date.now();
                      snapshotRef.current = null;
                      lastFullSyncRef.current = 0;
                      setMessages([]);
                      setLoadingThread(true);
                      setDraft("");
                      setPendingAttachment(null);
                      setReplyTo(null);
                      setEditingMsgId(null);
                    }
                    setSelectedPeerId(c.id);
                    setMobileThreadOpen(true);
                  }}
                  className={cn(
                    "w-full text-left px-3.5 py-3 motion-safe:transition-colors hover:bg-muted/50 active:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring flex items-center gap-3",
                    active && "bg-primary/10",
                  )}
                >
                  <ChatAvatar name={c.namaLengkap} avatarUrl={c.avatarUrl} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={cn("text-sm truncate", c.unreadCount > 0 ? "font-semibold" : "font-medium")}>{c.namaLengkap}</p>
                      {c.lastMessageAt && <span className="shrink-0 text-[10px] text-muted-foreground">{getDateDividerLabel(c.lastMessageAt) === "Hari Ini" ? new Date(c.lastMessageAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : getDateDividerLabel(c.lastMessageAt)}</span>}
                      {c.unreadCount > 0 && (
                        <Badge
                          variant="default"
                          className="shrink-0 h-5 px-1.5 text-[10px]"
                        >
                          {c.unreadCount}
                        </Badge>
                      )}
                    </div>
                    {c.divisiNama && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        {c.divisiNama}
                      </p>
                    )}
                    {c.lastMessage && (
                      <p className={cn("text-xs truncate mt-0.5", c.unreadCount > 0 ? "font-medium text-foreground" : "text-muted-foreground")}>
                        {c.lastMessage.replace(/\[\[([^|]+)\|[^\]]+\]\]/g, "$1")}
                      </p>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Area Percakapan */}
      <div className={cn("min-h-0 min-w-0 flex-col md:flex", mobileThreadOpen && selectedPeer ? "flex" : "hidden")}>
        {selectedPeer ? (
          <>
            <div className="px-3 md:px-4 py-3 border-b border-border/60 flex shrink-0 items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <Button type="button" variant="ghost" size="icon" className="md:hidden shrink-0" aria-label="Kembali ke daftar kontak" disabled={sending || uploading || clearing} onClick={() => setMobileThreadOpen(false)}>
                  <ArrowLeft className="h-5 w-5" />
                </Button>
                <ChatAvatar
                  name={selectedPeer.namaLengkap}
                  avatarUrl={selectedPeer.avatarUrl}
                />
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate">
                    {selectedPeer.namaLengkap}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {[selectedPeer.jabatan, selectedPeer.divisiNama]
                      .filter(Boolean)
                      .join(" · ") || "Anggota ARKA"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant={showMsgSearch ? "secondary" : "ghost"}
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => {
                    setShowMsgSearch((v) => !v);
                    if (showMsgSearch) setMsgSearch("");
                  }}
                  title="Cari pesan di percakapan ini"
                >
                  <Search className="h-4 w-4" />
                </Button>
                {messages.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearThread}
                    disabled={clearing}
                    className="h-8 text-xs text-destructive hover:text-destructive"
                    title="Hapus seluruh percakapan untuk menghemat database"
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    <span className="hidden sm:inline">Bersihkan</span>
                  </Button>
                )}
              </div>
            </div>

            {showMsgSearch && (
              <div className="px-4 py-2 border-b border-border/60 bg-muted/20 flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <Input
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Cari kata kunci atau nama file di percakapan ini..."
                  className="h-8 text-xs"
                  autoFocus
                />
                {msgSearch && (
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {displayedMessages.length} hasil
                  </span>
                )}
              </div>
            )}

            <div ref={messageScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 md:p-4 space-y-2.5 bg-muted/15">
              {loadingThread ? (
                <div role="status" aria-label="Memuat pesan" className="space-y-4 py-3 motion-safe:animate-pulse">
                  <span className="sr-only">Memuat pesan...</span>
                  {[0, 1, 2, 3].map((index) => (
                    <div key={index} aria-hidden="true" className={cn("w-2/3 space-y-2 rounded-2xl bg-muted p-3", index % 2 === 1 && "ml-auto bg-primary/10")}>
                      <div className="h-3 w-4/5 rounded bg-foreground/10" />
                      <div className="h-3 w-1/2 rounded bg-foreground/10" />
                    </div>
                  ))}
                </div>
              ) : displayedMessages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-5 text-center text-muted-foreground text-sm gap-3">
                  <MessageSquare className="h-8 w-8 opacity-40" />
                  <p>
                    {msgSearch
                      ? `Tidak ada pesan yang cocok dengan "${msgSearch}".`
                      : `Belum ada pesan. Mulai percakapan dengan ${selectedPeer.namaLengkap}.`}
                  </p>
                </div>
              ) : (
                displayedMessages.map((m, idx) => {
                  const isMine = m.senderId === currentUserId;
                  const currentLabel = getDateDividerLabel(m.createdAt);
                  const prevLabel =
                    idx > 0
                      ? getDateDividerLabel(displayedMessages[idx - 1]!.createdAt)
                      : null;
                  const showDivider = currentLabel !== prevLabel;
                  const reactionEntries = Object.entries(m.reactions ?? {}).filter(
                    ([, uids]) => uids.length > 0,
                  );

                  const actionButtons = (
                    <div className="opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity flex items-center gap-0.5">
                      {!isMine &&
                        QUICK_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleToggleReaction(m.id, emoji)}
                            className="p-1 rounded-md text-xs hover:bg-muted"
                            title={`Reaksi ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(null);
                          setReplyTo({
                            id: m.id,
                            preview:
                              (m.body || m.attachmentName || "Lampiran").slice(0, 120),
                          });
                          textInputRef.current?.focus();
                        }}
                        className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
                        title="Balas pesan"
                      >
                        <Reply className="h-3.5 w-3.5" />
                      </button>
                      {isMine && m.body && (
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTo(null);
                            setEditingMsgId(m.id);
                            setDraft(m.body);
                            textInputRef.current?.focus();
                          }}
                          className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
                          title="Edit pesan"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {isMine && (
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(m.id)}
                          className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-muted"
                          title="Hapus pesan"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );

                  return (
                    <div key={m.id} className="space-y-2">
                      {showDivider && (
                        <div className="flex justify-center py-1">
                          <span className="rounded-full bg-muted px-3 py-0.5 text-[11px] text-muted-foreground">
                            {currentLabel}
                          </span>
                        </div>
                      )}
                      <div
                        className={cn(
                          "group flex flex-col",
                          isMine ? "items-end" : "items-start",
                        )}
                      >
                        <div
                          className={cn(
                            "flex items-center gap-1.5 max-w-full",
                            isMine ? "justify-end" : "justify-start",
                          )}
                        >
                          {isMine && actionButtons}
                          <div
                            className={cn(
                              "max-w-[75%] rounded-2xl px-3.5 py-2 text-sm shadow-xs space-y-1.5",
                              isMine
                                ? "bg-primary text-primary-foreground rounded-br-sm"
                                : "bg-background border border-border/70 rounded-bl-sm",
                            )}
                          >
                            {m.replyToPreview && (
                              <div
                                className={cn(
                                  "rounded-lg border-l-2 px-2 py-1 text-xs line-clamp-2",
                                  isMine
                                    ? "border-primary-foreground/60 bg-primary-foreground/10 text-primary-foreground/90"
                                    : "border-primary bg-muted/60 text-muted-foreground",
                                )}
                              >
                                {m.replyToPreview}
                              </div>
                            )}

                            {m.attachmentUrl && (
                              isImageAttachment(m.attachmentType, m.attachmentUrl) ? (
                                <a
                                  href={m.attachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block overflow-hidden rounded-lg"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={m.attachmentUrl}
                                    alt={m.attachmentName ?? "Lampiran gambar"}
                                    className="max-h-56 max-w-full w-auto rounded-lg object-cover"
                                  />
                                </a>
                              ) : (
                                <a
                                  href={m.attachmentUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={cn(
                                    "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs underline-offset-2 hover:underline",
                                    isMine
                                      ? "border-primary-foreground/30 bg-primary-foreground/10 text-primary-foreground"
                                      : "border-border bg-muted/40 text-foreground",
                                  )}
                                >
                                  <FileText className="h-4 w-4 shrink-0" />
                                  <span className="truncate">
                                    {m.attachmentName ?? "Unduh Lampiran"}
                                  </span>
                                </a>
                              )
                            )}

                            {m.body && (
                              <p className="whitespace-pre-wrap break-words">
                                {renderMessageBody(m.body, isMine)}
                              </p>
                            )}

                            <div
                              className={cn(
                                "flex items-center justify-end gap-1 text-[10px]",
                                isMine
                                  ? "text-primary-foreground/75"
                                  : "text-muted-foreground",
                              )}
                            >
                              {m.editedAt && <span className="italic">diedit ·</span>}
                              <span>
                                {new Date(m.createdAt).toLocaleTimeString(
                                  "id-ID",
                                  {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  },
                                )}
                              </span>
                              {isMine &&
                                (m.isRead ? (
                                  <CheckCheck
                                    className="h-3.5 w-3.5 text-sky-200"
                                    aria-label="Dibaca"
                                  />
                                ) : (
                                  <Check
                                    className="h-3.5 w-3.5 opacity-75"
                                    aria-label="Terkirim"
                                  />
                                ))}
                            </div>
                          </div>
                          {!isMine && actionButtons}
                        </div>

                        {reactionEntries.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1 px-1">
                            {reactionEntries.map(([emoji, uids]) => {
                              const reactedByMe = uids.includes(currentUserId);
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  disabled={isMine}
                                  onClick={() => {
                                    if (!isMine) void handleToggleReaction(m.id, emoji);
                                  }}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                                    reactedByMe
                                      ? "border-primary bg-primary/10 text-primary font-medium"
                                      : "border-border bg-background text-muted-foreground",
                                    !isMine && "hover:bg-muted cursor-pointer",
                                    isMine && "cursor-default",
                                  )}
                                >
                                  <span>{emoji}</span>
                                  <span>{uids.length}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

            </div>

            {(replyTo || editingMsgId) && (
              <div className="px-3 py-2 border-t border-border/60 bg-muted/40 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {editingMsgId ? (
                    <Pencil className="h-3.5 w-3.5 text-primary shrink-0" />
                  ) : (
                    <Reply className="h-3.5 w-3.5 text-primary shrink-0" />
                  )}
                  <span className="truncate text-muted-foreground">
                    {editingMsgId
                      ? "Mengedit pesan..."
                      : `Membalas: ${replyTo?.preview}`}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0"
                  onClick={() => {
                    setReplyTo(null);
                    if (editingMsgId) {
                      setEditingMsgId(null);
                      setDraft("");
                    }
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}

            {pendingAttachment && (
              <div className="px-3 py-2 border-t border-border/60 bg-muted/30 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Paperclip className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="truncate font-medium">
                    {pendingAttachment.name}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0"
                  onClick={() => setPendingAttachment(null)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}

            <div className="relative shrink-0">
              {slashQuery !== null && (
                <div className="absolute bottom-full left-3 right-3 mb-2 z-20 rounded-xl border border-border bg-popover p-2 shadow-lg">
                  {slashQuery.length < 2 ? (
                    <p className="px-2 py-1.5 text-xs text-muted-foreground">
                      Ketik minimal 2 huruf setelah <span className="font-semibold">/</span> untuk mencari Project, Kelas, atau Surat...
                    </p>
                  ) : slashLoading ? (
                    <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Mencari &ldquo;{slashQuery}&rdquo;...
                    </div>
                  ) : slashResults.length === 0 ? (
                    <p className="px-2 py-1.5 text-xs text-muted-foreground">
                      Tidak ada Project, Kelas, atau Surat yang cocok dengan &ldquo;{slashQuery}&rdquo;.
                    </p>
                  ) : (
                    <div className="max-h-52 overflow-y-auto space-y-0.5">
                      {slashResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectReference(item)}
                          className="w-full text-left flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-muted transition-colors"
                        >
                          <span className="truncate font-medium">{item.title}</span>
                          <Badge variant="outline" className="shrink-0 text-[10px]">
                            {item.category}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <form
                onSubmit={handleSend}
                className="p-2 md:p-3 border-t border-border/60 flex items-center gap-2 bg-background"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                  onChange={handleFileChange}
                />
                {!editingMsgId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    disabled={uploading || sending}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Lampirkan file"
                    className="size-11 shrink-0 md:size-9"
                    title="Lampirkan file atau Ctrl+V screenshot (maks. 5 MB)"
                  >
                    {uploading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Paperclip className="h-4 w-4" />
                    )}
                  </Button>
                )}
                <Input
                  ref={textInputRef}
                  className="min-w-0 flex-1 text-base md:text-sm"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onPaste={handlePaste}
                  placeholder={
                    editingMsgId
                      ? "Edit pesan Anda..."
                      : "Tulis pesan..."
                  }
                  disabled={sending}
                  maxLength={2000}
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label="Kirim pesan"
                  className="size-11 shrink-0 md:size-9"
                  disabled={sending || (!draft.trim() && !pendingAttachment)}
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </Button>
              </form>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center px-5 text-center text-muted-foreground text-sm gap-3">
            <MessageSquare className="h-10 w-10 opacity-40" />
            <p>Pilih anggota di sebelah kiri untuk mulai chat.</p>
          </div>
        )}
      </div>
    </Card>
  );
}
