import { useEffect, useMemo, useState } from 'react';
import {
  Archive, ArrowDownLeft, ArrowUpRight, CheckSquare, CopyCheck, Download, Eye,
  File as FileIcon, FileText, FolderPlus, HardDrive, Image as ImageIcon, Music,
  Package, Search, ShieldCheck, Square, Trash2, Video, X,
} from 'lucide-react';
import { formatBytes, sanitizeFilename } from '../utils/crypto.ts';
import type { FileCollection, IndexedFileRecord } from '../types/protocol.ts';

const FORMAT_GROUPS = [
  { id: 'Images', label: 'Images', short: 'IMG', color: '#10B981', hint: 'JPG, PNG, WEBP, GIF' },
  { id: 'Videos', label: 'Videos', short: 'VIDEO', color: '#8B5CF6', hint: 'MP4, MKV, MOV, WEBM' },
  { id: 'APK / Apps', label: 'APK / Apps', short: 'APK', color: '#EC4899', hint: 'APK, EXE, DMG, IPA' },
  { id: 'Documents', label: 'Documents', short: 'DOC', color: '#1E7BFF', hint: 'PDF, DOC, PPT, TXT' },
  { id: 'Audio', label: 'Audio', short: 'AUDIO', color: '#F59E0B', hint: 'MP3, WAV, M4A, FLAC' },
  { id: 'Archives', label: 'Archives', short: 'ZIP', color: '#06B6D4', hint: 'ZIP, RAR, 7Z, TAR' },
  { id: 'Other', label: 'Other Files', short: 'OTHER', color: '#64748B', hint: 'All other formats' },
] as const;

const COLORS: Record<string, string> = Object.fromEntries(FORMAT_GROUPS.map((g) => [g.id, g.color]));

function CatIcon({ category, className = 'w-4 h-4' }: { category: string; className?: string }) {
  if (category === 'Images') return <ImageIcon className={className} />;
  if (category === 'Videos') return <Video className={className} />;
  if (category === 'Audio') return <Music className={className} />;
  if (category === 'Documents') return <FileText className={className} />;
  if (category === 'Archives') return <Archive className={className} />;
  if (category === 'APK / Apps' || category === 'Applications') return <Package className={className} />;
  return <FileIcon className={className} />;
}

function getFileExt(name: string): string {
  const parts = name.split('.');
  if (parts.length < 2) return 'FILE';
  return parts.pop()!.toUpperCase().slice(0, 6);
}

function ImageThumb({ blob, name, fallbackColor }: { blob: Blob | null; name: string; fallbackColor: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return undefined; }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  if (!url) {
    return (
      <div className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ backgroundColor: fallbackColor }}>
        <ImageIcon className="w-5 h-5" />
      </div>
    );
  }
  return <img src={url} alt={name} className="w-11 h-11 rounded-lg object-cover shrink-0 border border-[var(--neo-border)]" />;
}

interface FilesViewProps {
  files: IndexedFileRecord[];
  collections: FileCollection[];
  onDeleteFiles: (ids: string[], description?: string, onConfirmed?: () => void) => void;
  onCreateCollection: (name: string) => void;
  onToggleFileCollection: (fileId: string, colId: string) => void;
  onDownloadFile: (file: IndexedFileRecord) => void;
}

export default function FilesView({
  files, collections, onDeleteFiles, onCreateCollection, onToggleFileCollection, onDownloadFile,
}: FilesViewProps) {
  // Show ONLY received files in My Files (sent files are tracked in History)
  const receivedFiles = useMemo(() => files.filter((f) => f.direction === 'received'), [files]);

  const [category, setCategory] = useState<string>('All');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showDupsOnly, setShowDupsOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newCol, setNewCol] = useState('');
  const [showColForm, setShowColForm] = useState(false);
  const [previewFile, setPreviewFile] = useState<IndexedFileRecord | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [previewIsValidPdf, setPreviewIsValidPdf] = useState(false);

  const dupGroups = useMemo(() => {
    const map = new Map<string, IndexedFileRecord[]>();
    for (const f of receivedFiles) if (f.sha256) { const l = map.get(f.sha256) ?? []; l.push(f); map.set(f.sha256, l); }
    return Array.from(map.entries()).filter(([, l]) => l.length > 1).map(([hash, list]) => ({ hash, files: list }));
  }, [receivedFiles]);

  const dupIds = useMemo(() => {
    const s = new Set<string>();
    for (const g of dupGroups) for (const f of g.files) s.add(f.id);
    return s;
  }, [dupGroups]);

  const stats = useMemo(() => {
    const totals: Record<string, number> = {};
    const counts: Record<string, number> = {};
    let totalBytes = 0;
    let dupBytes = 0;
    for (const f of receivedFiles) {
      totalBytes += f.size || 0;
      totals[f.category] = (totals[f.category] || 0) + (f.size || 0);
      counts[f.category] = (counts[f.category] || 0) + 1;
    }
    for (const g of dupGroups) dupBytes += (g.files[0]?.size || 0) * (g.files.length - 1);
    return { totalBytes, totals, counts, dupBytes };
  }, [receivedFiles, dupGroups]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return receivedFiles.filter((f) => {
      if (category !== 'All' && f.category !== category) return false;
      if (collectionFilter && !f.collectionIds.includes(collectionFilter)) return false;
      if (showDupsOnly && !dupIds.has(f.id)) return false;
      if (q && !`${f.name} ${f.type} ${f.category} ${f.sourceDevice || ''} ${formatBytes(f.size)}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [receivedFiles, category, collectionFilter, showDupsOnly, dupIds, search]);

  // Arrange filtered files into ordered format sections (Images, Videos, APK / Apps, Documents, Audio, Archives, Other)
  const groupedSections = useMemo(() => {
    const map = new Map<string, IndexedFileRecord[]>();
    for (const f of filtered) {
      const list = map.get(f.category) ?? [];
      list.push(f);
      map.set(f.category, list);
    }
    return FORMAT_GROUPS
      .map((g) => ({
        ...g,
        items: map.get(g.id) ?? [],
        bytes: (map.get(g.id) ?? []).reduce((sum, x) => sum + (x.size || 0), 0),
      }))
      .filter((s) => s.items.length > 0);
  }, [filtered]);

  useEffect(() => {
    setPreviewText('');
    setPreviewIsValidPdf(false);
    if (!previewFile?.blob) { setPreviewUrl(''); return undefined; }
    let active = true;
    const url = URL.createObjectURL(previewFile.blob);
    setPreviewUrl(url);
    if (previewFile.type === 'application/pdf') {
      // Sniff PDF magic header (%PDF-) before embedding untrusted sender blobs in an iframe
      previewFile.blob.slice(0, 5).arrayBuffer().then((buf) => {
        if (!active) return;
        const head = new TextDecoder().decode(buf);
        setPreviewIsValidPdf(head === '%PDF-');
      }).catch(() => { if (active) setPreviewIsValidPdf(false); });
    }
    if (previewFile.type.startsWith('text/') || /\.(txt|md|json|csv|log|ts|tsx|js|css|html|xml)$/i.test(previewFile.name)) {
      if (previewFile.blob.size <= 512 * 1024) previewFile.blob.text().then((t) => { if (active) setPreviewText(t); }).catch(() => { if (active) setPreviewText(''); });
    }
    return () => { active = false; URL.revokeObjectURL(url); };
  }, [previewFile]);

  const toggle = (id: string) => setSelectedIds((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const batchDownload = () => {
    let i = 0;
    for (const id of selectedIds) {
      const f = files.find((x) => x.id === id);
      if (f?.blob) {
        const d = i * 250;
        i += 1;
        setTimeout(() => onDownloadFile(f), d);
      }
    }
  };

  const renderFileCard = (f: IndexedFileRecord) => {
    const sel = selectedIds.has(f.id);
    const color = COLORS[f.category] || '#64748B';
    return (
      <div key={f.id} className={`neo-surface rounded-xl p-4 flex flex-col gap-3 transition-colors ${sel ? 'border-neo-blue' : ''}`}>
        <div className="flex items-start gap-3">
          <button type="button" onClick={() => toggle(f.id)} className="focus-neo mt-1 neo-subtle hover:text-neo-blue" aria-label={`Select ${f.name}`}>
            {sel ? <CheckSquare className="w-4 h-4 text-neo-blue" /> : <Square className="w-4 h-4" />}
          </button>

          {f.category === 'Images' && f.blob ? (
            <ImageThumb blob={f.blob} name={f.name} fallbackColor={color} />
          ) : (
            <div className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0 text-white" style={{ backgroundColor: color }}>
              <CatIcon category={f.category} className="w-5 h-5" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold neo-text truncate">{f.name}</p>
            <p className="text-[11px] neo-subtle mt-0.5">
              <span className="font-mono font-semibold neo-muted">{getFileExt(f.name)}</span>
              {' · '}
              {formatBytes(f.size)}
              {' · '}
              {new Date(f.createdAt).toLocaleDateString()}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <span className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                f.direction === 'sent' ? 'bg-neo-blue/15 text-neo-blue' : 'bg-emerald-500/15 text-emerald-500'
              }`}>
                {f.direction === 'sent' ? <ArrowUpRight className="w-2.5 h-2.5" /> : <ArrowDownLeft className="w-2.5 h-2.5" />}
                {f.direction === 'sent' ? 'Sent' : 'Received'}
              </span>
              {f.verified && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
                  <ShieldCheck className="w-2.5 h-2.5" />Verified
                </span>
              )}
              {dupIds.has(f.id) && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">Duplicate</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--neo-border)]">
          <select id={`file-col-${f.id}`} name={`fileCollection-${f.id}`} aria-label={`Add ${f.name} to collection`} value="" onChange={(e) => { if (e.target.value) onToggleFileCollection(f.id, e.target.value); }} className="neo-input px-2 py-1 pr-6 rounded-lg text-[11px] max-w-[130px]">
            <option value="">+ Collection</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>{f.collectionIds.includes(c.id) ? `✓ ${c.name}` : c.name}</option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            {f.blob && (
              <button type="button" onClick={() => setPreviewFile(f)} className="focus-neo p-1.5 rounded-lg neo-hover neo-muted" title="Preview">
                <Eye className="w-4 h-4" />
              </button>
            )}
            {f.blob && (
              <button type="button" onClick={() => onDownloadFile(f)} className="focus-neo p-1.5 rounded-lg neo-hover text-neo-blue" title="Download">
                <Download className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDeleteFiles([f.id], `"${f.name}"`, () => {
                  setSelectedIds((prev) => { const n = new Set(prev); n.delete(f.id); return n; });
                });
              }}
              className="focus-neo inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-[11px] font-semibold"
              title="Delete file"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6 max-w-5xl mx-auto w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold neo-text">My Files (Received)</h1>
          <p className="text-sm neo-subtle">
            Only files received on this device are shown here, arranged by format. Check <strong>History</strong> to see files you sent.
          </p>
        </div>
        <button type="button" onClick={() => setShowColForm((v) => !v)} className="focus-neo inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl neo-elevated hover:border-neo-blue/40 neo-text text-xs font-semibold shrink-0">
          <FolderPlus className="w-4 h-4 text-neo-blue" />New Collection
        </button>
      </div>

      {showColForm && (
        <form onSubmit={(e) => { e.preventDefault(); if (!newCol.trim()) return; onCreateCollection(newCol.trim()); setNewCol(''); setShowColForm(false); }} className="neo-surface rounded-xl p-4 flex gap-2">
          <input id="new-collection-name" name="newCollectionName" type="text" value={newCol} onChange={(e) => setNewCol(e.target.value)} placeholder="Collection name" className="neo-input flex-1 px-3 py-2 rounded-lg text-sm" />
          <button type="submit" className="focus-neo px-4 py-2 rounded-lg bg-neo-blue text-white text-xs font-semibold">Create</button>
        </form>
      )}

      {/* Quick Format Summary Grid (IMG, VIDEO, APK, DOC, AUDIO, ZIP, OTHER) */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {FORMAT_GROUPS.map((g) => {
          const count = stats.counts[g.id] || 0;
          const bytes = stats.totals[g.id] || 0;
          const active = category === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setCategory(active ? 'All' : g.id)}
              className={`focus-neo neo-surface rounded-xl p-3 text-left flex flex-col gap-1.5 transition-colors ${
                active ? 'border-neo-blue bg-neo-blue/10' : 'hover:border-neo-blue/35'
              }`}
              title={g.hint}
            >
              <div className="flex items-center justify-between">
                <div className="w-7 h-7 rounded-lg flex items-center justify-center text-white" style={{ backgroundColor: g.color }}>
                  <CatIcon category={g.id} className="w-3.5 h-3.5" />
                </div>
                <span className="font-mono text-sm font-bold neo-text">{count}</span>
              </div>
              <div>
                <p className="text-[11px] font-bold neo-text">{g.short}</p>
                <p className="text-[10px] neo-subtle font-mono">{count > 0 ? formatBytes(bytes) : 'Empty'}</p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Storage bar & duplicates */}
      <section className="neo-surface rounded-2xl p-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-neo-blue" />
            <span className="font-semibold neo-text">Saved on This Device:</span>
            <strong className="font-mono neo-text">{formatBytes(stats.totalBytes)}</strong>
            <span className="neo-subtle">({receivedFiles.length} received file{receivedFiles.length === 1 ? '' : 's'})</span>
          </div>
          {dupGroups.length > 0 && (
            <button type="button" onClick={() => setShowDupsOnly((v) => !v)} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold ${showDupsOnly ? 'bg-amber-500 text-white' : 'bg-amber-500/15 text-amber-500'}`}>
              <CopyCheck className="w-3.5 h-3.5" />
              {dupGroups.length} duplicate group{dupGroups.length > 1 ? 's' : ''} ({formatBytes(stats.dupBytes)})
            </button>
          )}
        </div>
        <div className="w-full h-2.5 rounded-full neo-elevated overflow-hidden flex">
          {stats.totalBytes > 0 ? FORMAT_GROUPS.map((g) => {
            const b = stats.totals[g.id] || 0;
            if (b <= 0) return null;
            return <div key={g.id} title={`${g.label}: ${formatBytes(b)}`} style={{ width: `${Math.max(2, (b / stats.totalBytes) * 100)}%`, backgroundColor: g.color }} />;
          }) : <div className="w-full h-full bg-slate-500/10" />}
        </div>
      </section>

      {/* Search + Sent/Received + Collection + Reset Category */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 neo-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input id="files-search" name="filesSearch" type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search received files by name, format, or size..." className="neo-input w-full pl-10 pr-4 py-2.5 rounded-xl text-sm" />
        </div>
        <select id="files-collection-filter" name="filesCollectionFilter" aria-label="Filter by collection" value={collectionFilter} onChange={(e) => setCollectionFilter(e.target.value)} className="neo-input pl-3 pr-7 py-2.5 rounded-xl text-xs sm:w-48">
          <option value="">All Collections</option>
          {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {category !== 'All' && (
          <button type="button" onClick={() => setCategory('All')} className="focus-neo px-3 py-2 rounded-xl neo-elevated text-xs font-semibold text-neo-blue shrink-0">
            Show All
          </button>
        )}
      </div>

      {/* Selected Batch Action Bar */}
      {selectedIds.size > 0 && (
        <div className="neo-surface rounded-xl px-4 py-3 border-neo-blue/40 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold neo-text">{selectedIds.size} file{selectedIds.size === 1 ? '' : 's'} selected</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={batchDownload} className="focus-neo inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neo-blue text-white text-xs font-medium">
              <Download className="w-3.5 h-3.5" />Download
            </button>
            <button
              type="button"
              onClick={() => {
                const ids = Array.from(selectedIds);
                onDeleteFiles(ids, `${ids.length} selected file${ids.length === 1 ? '' : 's'}`, () => setSelectedIds(new Set()));
              }}
              className="focus-neo inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-medium"
            >
              <Trash2 className="w-3.5 h-3.5" />Delete Selected
            </button>
            <button type="button" onClick={() => setSelectedIds(new Set())} className="focus-neo px-2.5 py-1.5 rounded-lg neo-hover neo-muted text-xs">Clear</button>
          </div>
        </div>
      )}

      {/* Grouped File Format Sections */}
      {groupedSections.length === 0 ? (
        <div className="neo-surface rounded-2xl p-12 text-center">
          <p className="text-sm font-semibold neo-text">{receivedFiles.length === 0 ? 'No received files yet' : 'No files match your filter'}</p>
          <p className="text-xs neo-subtle mt-1">
            {receivedFiles.length === 0
              ? 'Files received in this browser appear here automatically, organized by format. Transfer history metadata from other devices appears in Recent Transfers.'
              : 'Try clearing your search or switching back to All formats.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {groupedSections.map((sec) => (
            <section key={sec.id} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[var(--neo-border)]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white" style={{ backgroundColor: sec.color }}>
                    <CatIcon category={sec.id} className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold neo-text leading-tight">
                      {sec.label} <span className="font-mono neo-subtle font-medium">({sec.items.length})</span>
                    </h2>
                    <p className="text-[11px] neo-subtle">{formatBytes(sec.bytes)} · {sec.hint}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const ids = sec.items.map((x) => x.id);
                    onDeleteFiles(ids, `all ${sec.items.length} ${sec.label.toLowerCase()}`, () => {
                      setSelectedIds((prev) => {
                        const n = new Set(prev);
                        for (const x of sec.items) n.delete(x.id);
                        return n;
                      });
                    });
                  }}
                  className="focus-neo inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete All {sec.short}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sec.items.map(renderFileCard)}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setPreviewFile(null)}>
          <div className="neo-surface rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-3.5 border-b border-[var(--neo-border)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold neo-text truncate">{sanitizeFilename(previewFile.name)}</p>
                <p className="text-[11px] neo-subtle">{formatBytes(previewFile.size)} · {getFileExt(previewFile.name)}</p>
              </div>
              <div className="flex items-center gap-1.5">
                {previewFile.blob && (
                  <button type="button" onClick={() => onDownloadFile(previewFile)} className="focus-neo px-3 py-1.5 rounded-lg bg-neo-blue text-white text-xs font-semibold">
                    Download
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const target = previewFile;
                    onDeleteFiles([target.id], `"${target.name}"`, () => {
                      setPreviewFile(null);
                      setSelectedIds((prev) => { const n = new Set(prev); n.delete(target.id); return n; });
                    });
                  }}
                  className="focus-neo px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-500 text-xs font-semibold"
                >
                  Delete
                </button>
                <button type="button" onClick={() => setPreviewFile(null)} className="focus-neo p-1.5 rounded-lg neo-hover neo-muted">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-5 flex items-center justify-center bg-black/20">
              {previewFile.category === 'Images' && previewUrl && <img src={previewUrl} alt={previewFile.name} className="max-h-[65vh] rounded-lg object-contain" />}
              {previewFile.category === 'Videos' && previewUrl && <video src={previewUrl} controls className="max-h-[65vh] w-full rounded-lg" />}
              {previewFile.category === 'Audio' && previewUrl && <audio src={previewUrl} controls className="w-full max-w-md" />}
              {previewFile.type === 'application/pdf' && previewIsValidPdf && (
                <div className="text-center py-8 max-w-sm">
                  <div className="w-12 h-12 mx-auto rounded-xl bg-neo-blue/15 text-neo-blue flex items-center justify-center mb-3">
                    <FileText className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold neo-text">Valid PDF Document</p>
                  <p className="text-xs neo-subtle mt-1">
                    For your security, untrusted PDFs aren&apos;t embedded inline. Download the file to open it in your system PDF viewer.
                  </p>
                  <button type="button" onClick={() => onDownloadFile(previewFile)} className="mt-4 px-4 py-2 rounded-xl bg-neo-blue text-white text-xs font-semibold">
                    Download PDF
                  </button>
                </div>
              )}
              {previewText && <pre className="w-full max-h-[65vh] overflow-auto neo-elevated rounded-xl p-4 text-xs font-mono neo-text whitespace-pre-wrap break-words">{previewText}</pre>}
              {!previewText && previewFile.category !== 'Images' && previewFile.category !== 'Videos' && previewFile.category !== 'Audio' && !(previewFile.type === 'application/pdf' && previewIsValidPdf) && (
                <div className="text-center py-8">
                  <p className="text-sm neo-muted">Preview isn&apos;t available for {getFileExt(previewFile.name)} files.</p>
                  <button type="button" onClick={() => onDownloadFile(previewFile)} className="mt-4 px-4 py-2 rounded-xl bg-neo-blue text-white text-xs font-semibold">
                    Download File
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
