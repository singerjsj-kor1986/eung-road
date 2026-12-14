'use client';

import { useEffect, useRef, useState } from 'react';
import { FieldJob, FieldPhoto, PHOTO_PHASES, PhotoPhase } from '@/lib/admin/types';

interface UploadTask {
  key: string;
  name: string;
  file: File;
  progress: number;
  status: 'queued' | 'uploading' | 'error' | 'done';
  error?: string;
}

function koreaDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function dateLabel(photo: FieldPhoto): string {
  const uploaded = `업로드 ${koreaDate(photo.uploadedAt)}`;
  return photo.capturedAt ? `촬영 ${photo.capturedAt} · ${uploaded}` : `촬영일 없음 · ${uploaded}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0B';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function putFile(url: string, file: Blob, contentType: string, onProgress: (value: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error('사진을 저장소에 올리지 못했습니다.'));
    };
    xhr.onerror = () => reject(new Error('네트워크 오류로 사진을 올리지 못했습니다.'));
    xhr.send(file);
  });
}

async function makePreview(file: File): Promise<{ blob: Blob; width: number; height: number } | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return null;
    }
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((result) => resolve(result), 'image/jpeg', 0.74));
    if (!blob || blob.size > 4 * 1024 * 1024) return null;
    return { blob, width, height };
  } catch {
    return null;
  }
}

async function uploadFile(
  file: File,
  fields: { jobId: string; phase: PhotoPhase; memo: string; capturedAt: string },
  onProgress: (value: number) => void,
): Promise<FieldPhoto> {
  if (file.size > 15 * 1024 * 1024) throw new Error('사진은 15MB 이하만 올릴 수 있습니다.');
  const headerBytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const header = btoa(String.fromCharCode(...headerBytes));
  const prepared = await fetch('/api/admin/photos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jobId: fields.jobId,
      phase: fields.phase,
      memo: fields.memo,
      capturedAt: fields.capturedAt,
      byteSize: file.size,
      header,
    }),
  });
  const preparation = await prepared.json();
  if (!prepared.ok) throw new Error(preparation.error ?? '사진 업로드를 시작하지 못했습니다.');
  await putFile(preparation.originalUploadUrl, file, preparation.contentType || file.type || 'application/octet-stream', (value) => onProgress(Math.round(value * 0.9)));
  const preview = await makePreview(file);
  if (preview) await putFile(preparation.previewUploadUrl, preview.blob, 'image/jpeg', () => undefined);
  onProgress(95);
  const completed = await fetch('/api/admin/photos/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      photoId: preparation.photoId,
      jobId: fields.jobId,
      phase: fields.phase,
      memo: fields.memo,
      capturedAt: fields.capturedAt,
      originalName: file.name,
      hasPreview: Boolean(preview),
      width: preview?.width ?? null,
      height: preview?.height ?? null,
    }),
  });
  const data = await completed.json();
  if (!completed.ok || !data.photo) throw new Error(data.error ?? '사진을 저장하지 못했습니다.');
  onProgress(100);
  return data.photo as FieldPhoto;
}

function PhotoEditor({ photo, onChange, onDelete, onOpen }: {
  photo: FieldPhoto;
  onChange: (photo: FieldPhoto) => void;
  onDelete: (photo: FieldPhoto) => void;
  onOpen: (photo: FieldPhoto) => void;
}) {
  const [phase, setPhase] = useState(photo.phase);
  const [memo, setMemo] = useState(photo.memo);
  const [capturedAt, setCapturedAt] = useState(photo.capturedAt ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/photos/${photo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phase, memo, capturedAt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? '사진 정보를 저장하지 못했습니다.');
      onChange(data.photo as FieldPhoto);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '사진 정보를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className="overflow-hidden rounded-2xl border border-white/10 bg-[#020617]">
      <button type="button" onClick={() => onOpen(photo)} className="block w-full">
        <img
          src={`/api/admin/photos/${photo.id}/file?variant=preview`}
          alt={photo.originalName || '현장 사진 미리보기'}
          className="h-40 w-full object-cover"
        />
      </button>
      <div className="space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-full bg-white/10 px-2 py-1 text-[11px] font-black">
            {PHOTO_PHASES.find((item) => item.id === photo.phase)?.label}
          </span>
          <span className="text-right text-[11px] leading-relaxed text-white/50">{dateLabel(photo)} · {formatBytes(photo.byteSize)}</span>
        </div>
        <label className="block text-[11px] font-bold text-white/45">
          구분
          <select className="mt-1 w-full rounded-lg border border-white/10 bg-[#0F172A] px-2 py-2 text-xs" value={phase} onChange={(event) => setPhase(event.target.value as PhotoPhase)}>
            {PHOTO_PHASES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="block text-[11px] font-bold text-white/45">
          촬영일
          <input className="mt-1 w-full rounded-lg border border-white/10 bg-[#0F172A] px-2 py-2 text-xs" type="date" value={capturedAt} onChange={(event) => setCapturedAt(event.target.value)} />
        </label>
        <label className="block text-[11px] font-bold text-white/45">
          메모
          <textarea className="mt-1 min-h-16 w-full rounded-lg border border-white/10 bg-[#0F172A] px-2 py-2 text-xs" value={memo} maxLength={500} onChange={(event) => setMemo(event.target.value)} />
        </label>
        {error && <p className="text-[11px] text-[#FCA5A5]">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void save()} disabled={saving} className="rounded-lg bg-white/10 px-2.5 py-2 text-[11px] font-bold disabled:opacity-50">
            {saving ? '저장 중' : '메모 저장'}
          </button>
          <button type="button" onClick={() => onOpen(photo)} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">확대</button>
          <a href={`/api/admin/photos/${photo.id}/file?variant=original`} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">원본 다운로드</a>
          <button type="button" onClick={() => onDelete(photo)} className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold text-red-300">삭제</button>
        </div>
      </div>
    </article>
  );
}

export function PhotoBoard({ jobs, loading, initialJobId }: { jobs: FieldJob[]; loading: boolean; initialJobId: string | null }) {
  const [openId, setOpenId] = useState<string | null>(initialJobId);
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!initialJobId) return;
    const timer = window.setTimeout(() => setOpenId(initialJobId), 0);
    return () => window.clearTimeout(timer);
  }, [initialJobId]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/photos')
      .then((response) => response.json())
      .then((data) => {
        if (active && data.counts) setCounts(data.counts as Record<string, number>);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [jobs.length]);

  if (loading) return <p className="text-sm text-[#64748B]">불러오는 중...</p>;
  const shown = initialJobId ? jobs.filter((job) => job.id === initialJobId) : jobs;
  if (shown.length === 0) return <p className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-6 text-center text-sm text-[#64748B]">{initialJobId ? '사진을 연결할 현장을 찾지 못했습니다.' : '등록된 현장이 없습니다. 현장을 먼저 등록하세요.'}</p>;

  return (
    <div className="space-y-3">
      {initialJobId && <p className="text-sm font-black text-[#172B42]">{shown[0]?.siteName} 사진</p>}
      <p className="text-xs leading-relaxed text-[#64748B]">현장 사진은 로그인한 관리자만 볼 수 있으며 홈페이지에 자동으로 공개되지 않습니다.</p>
      {shown.map((job) => {
        const open = initialJobId ? true : openId === job.id;
        return (
          <section key={job.id} id={`job-photo-${job.id}`} className="rounded-3xl border border-white/10 bg-[#020617] p-4">
            <button type="button" onClick={() => setOpenId(open ? null : job.id)} className="flex w-full items-start justify-between gap-3 text-left">
              <span>
                <span className="block text-xs font-bold text-white/40">{job.workDate}</span>
                <span className="mt-1 block font-black">{job.siteName}</span>
                <span className="block text-sm text-white/70">{job.region}</span>
              </span>
              <span className="shrink-0 rounded-full bg-white/10 px-2 py-1 text-[11px] font-black text-[#22C55E]">
                사진 {counts[job.id] ?? 0}
              </span>
            </button>
            {open && <JobPhotos jobId={job.id} onCount={(count) => setCounts((current) => ({ ...current, [job.id]: count }))} />}
          </section>
        );
      })}
    </div>
  );
}

export function JobPhotoPanel({ jobId }: { jobId: string }) {
  return <JobPhotos jobId={jobId} onCount={() => undefined} />;
}

function JobPhotos({ jobId, onCount }: { jobId: string; onCount: (count: number) => void }) {
  const [photos, setPhotos] = useState<FieldPhoto[]>([]);
  const [phase, setPhase] = useState<PhotoPhase>('before');
  const [memo, setMemo] = useState('');
  const [capturedAt, setCapturedAt] = useState('');
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const [notice, setNotice] = useState('');
  const [viewer, setViewer] = useState<FieldPhoto | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const tasksRef = useRef<UploadTask[]>([]);
  const fieldsRef = useRef({ phase, memo, capturedAt });
  const onCountRef = useRef(onCount);
  fieldsRef.current = { phase, memo, capturedAt };
  onCountRef.current = onCount;

  const replaceTasks = (updater: (current: UploadTask[]) => UploadTask[]) => {
    const next = updater(tasksRef.current);
    tasksRef.current = next;
    setTasks(next);
  };

  const load = async () => {
    const response = await fetch(`/api/admin/photos?jobId=${jobId}`);
    const data = await response.json();
    if (!response.ok) {
      setNotice(data.error ?? '사진을 불러오지 못했습니다.');
      return;
    }
    const next = (data.photos ?? []) as FieldPhoto[];
    setPhotos(next);
    onCountRef.current(next.length);
  };

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/photos?jobId=${jobId}`)
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) setNotice(data.error ?? '사진을 불러오지 못했습니다.');
        else {
          const next = (data.photos ?? []) as FieldPhoto[];
          setPhotos(next);
          onCountRef.current(next.length);
        }
      })
      .catch(() => {
        if (active) setNotice('사진을 불러오지 못했습니다.');
      });
    return () => {
      active = false;
    };
  }, [jobId]);

  const enqueue = (files: File[]) => {
    const accepted = files.filter((file) => file.size > 0 && file.size <= 15 * 1024 * 1024);
    const rejected = files.length - accepted.length;
    if (rejected > 0) setNotice('15MB를 넘는 파일은 제외했습니다. JPG, PNG, WEBP, HEIC만 올릴 수 있습니다.');
    replaceTasks((current) => [
      ...current,
      ...accepted.map((file) => ({
        key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
        name: file.name,
        file,
        progress: 0,
        status: 'queued' as const,
      })),
    ]);
    void processQueue();
  };

  const processQueue = async () => {
    if (uploading.current) return;
    const pending = tasksRef.current.find((task) => task.status === 'queued');
    if (!pending) return;
    uploading.current = true;
    replaceTasks((current) => current.map((task) => task.key === pending.key ? { ...task, status: 'uploading', progress: 0 } : task));
    try {
      await uploadFile(pending.file, { jobId, ...fieldsRef.current }, (progress) => {
        replaceTasks((current) => current.map((task) => task.key === pending.key ? { ...task, progress } : task));
      });
      replaceTasks((current) => current.map((task) => task.key === pending.key ? { ...task, status: 'done', progress: 100 } : task));
    } catch (error) {
      replaceTasks((current) => current.map((task) => task.key === pending.key ? {
        ...task,
        status: 'error',
        error: error instanceof Error ? error.message : '사진을 올리지 못했습니다.',
      } : task));
    }
    try {
      await load();
    } catch {
      setNotice('사진은 저장되었을 수 있습니다. 목록을 다시 열어 확인하세요.');
    } finally {
      uploading.current = false;
      void processQueue();
    }
  };

  const retry = (key: string) => {
    replaceTasks((current) => current.map((task) => task.key === key ? { ...task, status: 'queued', progress: 0, error: undefined } : task));
    void processQueue();
  };

  const remove = async (photo: FieldPhoto) => {
    if (!window.confirm('이 현장 사진을 삭제할까요? 원본 파일도 함께 삭제됩니다.')) return;
    const response = await fetch(`/api/admin/photos/${photo.id}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) {
      setNotice(data.error ?? '사진을 삭제하지 못했습니다.');
      return;
    }
    if (viewer?.id === photo.id) setViewer(null);
    await load();
  };

  return (
    <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
      <div className="grid grid-cols-3 gap-2">
        {PHOTO_PHASES.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPhase(item.id)}
            className={`rounded-xl px-2 py-2 text-xs font-black ${phase === item.id ? 'bg-[#22C55E] text-[#020617]' : 'border border-white/10 text-white/70'}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <label className="block text-[11px] font-bold text-white/45">
        촬영일
        <span className="mt-1 block font-normal leading-relaxed text-white/35">비워 두면 사진에 기록된 촬영일을 읽고, 없으면 업로드일로 구분합니다.</span>
        <input className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-2 text-sm" type="date" value={capturedAt} onChange={(event) => setCapturedAt(event.target.value)} />
      </label>
      <label className="block text-[11px] font-bold text-white/45">
        이번 업로드 메모
        <input className="mt-1 w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-2 text-sm" value={memo} maxLength={500} onChange={(event) => setMemo(event.target.value)} placeholder="예: 1차로 정지선" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => cameraRef.current?.click()} className="rounded-xl bg-[#22C55E] px-3 py-3 text-sm font-black text-[#020617]">카메라 촬영</button>
        <button type="button" onClick={() => galleryRef.current?.click()} className="rounded-xl border border-white/15 px-3 py-3 text-sm font-black">갤러리 선택</button>
        <input ref={cameraRef} className="hidden" type="file" accept="image/*" capture="environment" onChange={(event) => { enqueue([...(event.target.files ?? [])]); event.target.value = ''; }} />
        <input ref={galleryRef} className="hidden" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif" multiple onChange={(event) => { enqueue([...(event.target.files ?? [])]); event.target.value = ''; }} />
      </div>
      {notice && <p className="text-xs leading-relaxed text-[#FDE68A]">{notice}</p>}
      {tasks.filter((task) => task.status !== 'done').map((task) => (
        <div key={task.key} className="rounded-xl border border-white/10 p-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-bold">{task.name}</span>
            <span className="shrink-0 text-white/50">{task.status === 'error' ? '실패' : `${task.progress}%`}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-[#22C55E]" style={{ width: `${task.progress}%` }} />
          </div>
          {task.error && <p className="mt-2 text-[11px] leading-relaxed text-[#FCA5A5]">{task.error}</p>}
          {task.status === 'error' && (
            <button type="button" onClick={() => retry(task.key)} className="mt-2 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] font-bold">다시 시도</button>
          )}
        </div>
      ))}
      <p className="text-xs font-bold text-white/70">
        전체 {photos.length}장 · {formatBytes(photos.reduce((sum, photo) => sum + (photo.byteSize || 0), 0))}
        {PHOTO_PHASES.map((item) => ` · ${item.label} ${photos.filter((photo) => photo.phase === item.id).length}`)}
      </p>
      {PHOTO_PHASES.map((item) => {
        const group = photos.filter((photo) => photo.phase === item.id);
        return (
          <div key={item.id} className="space-y-2">
            <h3 className="text-sm font-black">{item.label} {group.length}</h3>
            {group.map((photo) => (
              <PhotoEditor
                key={photo.id}
                photo={photo}
                onChange={(next) => setPhotos((current) => current.map((itemPhoto) => itemPhoto.id === next.id ? next : itemPhoto))}
                onDelete={(target) => void remove(target)}
                onOpen={setViewer}
              />
            ))}
          </div>
        );
      })}
      {viewer && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="사진 확대">
          <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-3xl bg-[#020617] p-3">
            <img src={`/api/admin/photos/${viewer.id}/file?variant=preview`} alt={viewer.originalName || '현장 사진'} className="max-h-[70vh] w-full object-contain" />
            <p className="mt-2 text-xs text-white/60">{dateLabel(viewer)}{viewer.memo ? ` · ${viewer.memo}` : ''}</p>
            <div className="mt-3 flex gap-2">
              <a href={`/api/admin/photos/${viewer.id}/file?variant=original`} className="rounded-xl bg-[#22C55E] px-3 py-2 text-xs font-black text-[#020617]">원본 다운로드</a>
              <button type="button" onClick={() => setViewer(null)} className="rounded-xl border border-white/10 px-3 py-2 text-xs font-bold">닫기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
