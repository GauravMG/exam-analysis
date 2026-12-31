import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileAudio, FileVideo, Trash2, Upload } from 'lucide-react';
import { api, errorMessage, qs } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { Badge, Button, EmptyState, ErrorState, Input, Modal, PageHeader, Pagination, Select, Spinner } from '@/components/ui';
import { useList } from './common';

export interface MediaRow {
  id: string;
  kind: 'IMAGE' | 'AUDIO' | 'VIDEO';
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  createdAt: string;
  _count: { usages: number };
}

export function useUpload(onDone?: (rows: MediaRow[]) => void) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append('files', f);
    setBusy(true);
    try {
      const r = await api.post<{ created: MediaRow[]; failed: { name: string; error: string }[] }>('/admin/media', fd, { timeoutMs: 120000 });
      if (r.data.created.length) toast.success(`${r.data.created.length} file(s) uploaded`);
      for (const f of r.data.failed) toast.error(f.error);
      qc.invalidateQueries({ queryKey: ['media'] });
      onDone?.(r.data.created);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { upload, busy };
}

function Thumb({ m }: { m: Pick<MediaRow, 'id' | 'kind' | 'originalName'> }) {
  if (m.kind === 'IMAGE') return <img src={`/api/media/${m.id}`} alt={m.originalName} className="h-24 w-full rounded-md bg-slate-50 object-contain" loading="lazy" />;
  const Icon = m.kind === 'AUDIO' ? FileAudio : FileVideo;
  return <div className="flex h-24 items-center justify-center rounded-md bg-slate-50"><Icon className="h-10 w-10 text-slate-400" /></div>;
}

export default function MediaPage() {
  const list = useList<MediaRow>('media', '/admin/media', { pageSize: '24' });
  const input = useRef<HTMLInputElement>(null);
  const { upload, busy } = useUpload();
  const remove = async (id: string) => {
    try {
      await api.delete(`/admin/media/${id}`);
      toast.success('Deleted');
      void list.refetch();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <div>
      <PageHeader
        title="Media library"
        subtitle="Images (JPG, PNG, WEBP, GIF ≤ 2 MB), audio (MP3, M4A, OGG, WAV ≤ 10 MB) and video (MP4, WEBM ≤ 50 MB). Files are validated by content, not just extension."
        actions={<><input ref={input} type="file" multiple hidden accept="image/*,audio/*,video/mp4,video/webm" onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} /><Button loading={busy} icon={<Upload className="h-4 w-4" />} onClick={() => input.current?.click()}>Upload files</Button></>}
      />
      <div className="mb-4 flex gap-2">
        <Input placeholder="Search file name" className="max-w-xs" onKeyDown={(e) => e.key === 'Enter' && list.set('q', (e.target as HTMLInputElement).value)} />
        <Select value={list.params.kind ?? ''} onChange={(e) => list.set('kind', e.target.value)} className="w-auto"><option value="">All types</option><option value="IMAGE">Images</option><option value="AUDIO">Audio</option><option value="VIDEO">Video</option></Select>
      </div>
      {list.isLoading ? <Spinner /> : list.error ? <ErrorState error={list.error} /> : !list.rows?.length ? (
        <EmptyState title="No media yet" description="Upload images, audio or video to use in questions or reference them by file name in CSV imports." />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {list.rows.map((m) => (
            <div key={m.id} className="rounded-lg border border-slate-200 bg-white p-2 text-xs">
              <Thumb m={m} />
              <p className="mt-1 truncate font-medium" title={m.originalName}>{m.originalName}</p>
              <p className="text-slate-500">{(m.sizeBytes / 1024).toFixed(0)} KB · {fmtDateTime(m.createdAt)}</p>
              <div className="mt-1 flex items-center justify-between">
                <Badge>{m._count.usages ? `Used ${m._count.usages}×` : 'Unused'}</Badge>
                {!m._count.usages && <button onClick={() => remove(m.id)} aria-label="Delete" className="text-red-600"><Trash2 className="h-4 w-4" /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
      <Pagination meta={list.meta} onPage={(p) => list.set('page', String(p))} />
    </div>
  );
}

export function MediaPicker({ onPick, onClose, kind }: { onPick: (m: MediaRow) => void; onClose: () => void; kind?: 'IMAGE' | 'AUDIO' | 'VIDEO' }) {
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['media', 'picker', q, kind], queryFn: async () => (await api.get<MediaRow[]>(`/admin/media${qs({ q, kind, pageSize: 30 })}`)).data });
  const input = useRef<HTMLInputElement>(null);
  const { upload, busy } = useUpload((rows) => rows[0] && onPick(rows[0]));
  return (
    <Modal open onClose={onClose} title="Choose media" size="xl" footer={<><input ref={input} type="file" hidden accept={kind === 'IMAGE' ? 'image/*' : 'image/*,audio/*,video/mp4,video/webm'} onChange={(e) => void upload(e.target.files)} /><Button loading={busy} icon={<Upload className="h-4 w-4" />} onClick={() => input.current?.click()}>Upload new</Button></>}>
      <Input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3 max-w-xs" />
      {list.isLoading ? <Spinner /> : !list.data?.length ? <p className="text-sm text-slate-500">No files. Upload one.</p> : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {list.data.map((m) => (
            <button key={m.id} onClick={() => onPick(m)} className="rounded-lg border border-slate-200 p-2 text-left text-xs hover:border-brand-500">
              <Thumb m={m} />
              <p className="mt-1 truncate">{m.originalName}</p>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
