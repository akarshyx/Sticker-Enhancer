import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  CloudUpload,
  FileArchive,
  FileCheck2,
  FilePlus2,
  Image as ImageIcon,
  Info,
  LoaderCircle,
  LockKeyhole,
  PackageCheck,
  Bird,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  getGetStickerGuideQueryKey,
  getGetTelegramStatusQueryKey,
  getHealthCheckQueryKey,
  useGetStickerGuide,
  useGetTelegramStatus,
  useHealthCheck,
  useProcessSticker,
  useUploadStickerPack,
} from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import penguinReference from '@assets/IMG_8375_1787105092334.jpeg';
import {
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient();

type QueueStatus = 'ready' | 'processing' | 'processed' | 'error';

type QueueItem = {
  id: string;
  file: File;
  base64: string;
  status: QueueStatus;
  processed?: ProcessedStickerShape;
  error?: string;
};

type ProcessedStickerShape = {
  id: string;
  filename: string;
  format: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
  replacement: string;
  animationPreserved: boolean;
  sourceLayerRemoved: boolean;
  note: string;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'response' in error) {
    const response = (error as { response?: { data?: { error?: string } } }).response;
    if (response?.data?.error) return response.data.error;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <ErrorBoundary>
            <Switch>
              <Route path="/" component={Studio} />
              <Route component={NotFound} />
            </Switch>
          </ErrorBoundary>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function Studio() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [packTitle, setPackTitle] = useState('Penguin repairs');
  const [shortName, setShortName] = useState('penguin_repairs');
  const [ownerUserId, setOwnerUserId] = useState('');
  const [uploadResult, setUploadResult] = useState<{
    stickerSetName: string;
    stickerSetUrl: string;
    uploadedCount: number;
    created: boolean;
    message: string;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const health = useHealthCheck({
    query: { queryKey: getHealthCheckQueryKey(), staleTime: 30000 },
  });
  const telegram = useGetTelegramStatus({
    query: { queryKey: getGetTelegramStatusQueryKey(), staleTime: 30000 },
  });
  const guide = useGetStickerGuide({
    query: { queryKey: getGetStickerGuideQueryKey(), staleTime: 300000 },
  });
  const processSticker = useProcessSticker();
  const uploadPack = useUploadStickerPack();

  const processedItems = useMemo(
    () => queue.filter((item) => item.status === 'processed' && item.processed),
    [queue],
  );
  const readyCount = queue.filter((item) => item.status === 'ready').length;
  const processingCount = queue.filter((item) => item.status === 'processing').length;
  const failedCount = queue.filter((item) => item.status === 'error').length;
  const canUpload = Boolean(
    telegram.data?.connected &&
      telegram.data.canUpload &&
      processedItems.length > 0 &&
      processedItems.length === queue.length,
  );
  const supportedFormats = guide.data?.supportedFormats?.join(', ') ?? 'TGS';

  const addFiles = async (files: File[]) => {
    const accepted = files.filter((file) => {
      const extension = file.name.split('.').pop()?.toLowerCase();
      return extension === 'tgs' || file.type === 'application/gzip' || file.type === 'application/octet-stream';
    });
    const limited = accepted.slice(0, Math.max(0, 50 - queue.length));
    const next: QueueItem[] = [];
    for (const file of limited) {
      try {
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}`,
          file,
          base64: await readFileAsBase64(file),
          status: 'ready',
        });
      } catch {
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}`,
          file,
          base64: '',
          status: 'error',
          error: 'Could not read this file.',
        });
      }
    }
    setQueue((current) => [...current, ...next]);
  };

  const onFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    await addFiles(Array.from(event.target.files ?? []));
    event.target.value = '';
  };

  const onDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    await addFiles(Array.from(event.dataTransfer.files));
  };

  const processAll = async () => {
    const nextReady = queue.filter((item) => item.status === 'ready');
    for (const item of nextReady) {
      setQueue((current) =>
        current.map((entry) => (entry.id === item.id ? { ...entry, status: 'processing', error: undefined } : entry)),
      );
      try {
        const result = await processSticker.mutateAsync({
          data: {
            filename: item.file.name,
            mimeType: item.file.type || 'application/gzip',
            contentBase64: item.base64,
          },
        });
        setQueue((current) =>
          current.map((entry) =>
            entry.id === item.id
              ? { ...entry, status: 'processed', processed: result as ProcessedStickerShape }
              : entry,
          ),
        );
      } catch (error) {
        setQueue((current) =>
          current.map((entry) =>
            entry.id === item.id
              ? { ...entry, status: 'error', error: getErrorMessage(error, 'Processing failed. Try this file again.') }
              : entry,
          ),
        );
      }
    }
  };

  const retryItem = async (item: QueueItem) => {
    setQueue((current) =>
      current.map((entry) => (entry.id === item.id ? { ...entry, status: 'ready', error: undefined } : entry)),
    );
  };

  const upload = () => {
    if (!canUpload) return;
    setUploadError(null);
    setUploadResult(null);
    uploadPack.mutate(
      {
        data: {
          ownerUserId: Number(ownerUserId) || 0,
          shortName: shortName.trim(),
          title: packTitle.trim(),
          stickers: processedItems.map(({ processed }) => ({
            filename: processed!.filename,
            contentBase64: processed!.contentBase64,
            mimeType: processed!.mimeType,
          })),
        },
      },
      {
        onSuccess: (result) => setUploadResult(result),
        onError: (error) => setUploadError(getErrorMessage(error, 'Telegram could not accept this pack.')),
      },
    );
  };

  const clearQueue = () => {
    setQueue([]);
    setUploadResult(null);
    setUploadError(null);
  };

  const telegramUnavailable = telegram.isError || (telegram.data && !telegram.data.connected);

  return (
    <main className="min-h-[100dvh] overflow-x-hidden">
      <div className="studio-grid pointer-events-none fixed inset-0 opacity-50" />
      <div className="relative mx-auto flex min-h-[100dvh] max-w-[1540px] flex-col lg:flex-row">
        <aside className="flex w-full shrink-0 flex-col bg-[hsl(var(--sidebar))] px-5 py-5 text-[hsl(var(--sidebar-foreground))] lg:sticky lg:top-0 lg:h-[100dvh] lg:w-[280px] lg:px-7 lg:py-8">
          <div className="flex items-center justify-between lg:block">
            <div className="flex items-center gap-3" data-testid="display-brand">
              <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[hsl(var(--sidebar-primary))] text-[hsl(var(--sidebar-primary-foreground))] shadow-[5px_5px_0_hsl(205_30%_27%)]">
                <Bird className="h-6 w-6" strokeWidth={2.3} />
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[hsl(var(--sidebar-foreground)/.6)]">repair studio</p>
                <p className="font-display text-lg font-bold tracking-tight">penguin / bot</p>
              </div>
            </div>
            <div className="mt-10 hidden border-t border-[hsl(var(--sidebar-border))] pt-7 lg:block">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[hsl(var(--sidebar-foreground)/.5)]">one-pass workflow</p>
              <div className="mt-5 space-y-5">
                {[
                  ['01', 'Connect', telegram.data?.connected ? 'Ready to publish' : 'Check bot access'],
                  ['02', 'Inspect', queue.length ? `${queue.length} in queue` : 'Add source files'],
                  ['03', 'Repair', processedItems.length ? `${processedItems.length} finished` : 'Replace source layer'],
                  ['04', 'Publish', uploadResult ? 'Pack is live' : 'Send to Telegram'],
                ].map(([number, label, detail], index) => (
                  <div className="flex items-start gap-3" key={number} data-testid={`workflow-step-${index + 1}`}>
                    <span className={`font-mono text-xs ${index === 3 && uploadResult ? 'text-[hsl(var(--sidebar-primary))]' : 'text-[hsl(var(--sidebar-foreground)/.4)]'}`}>{number}</span>
                    <div>
                      <p className="text-sm font-semibold">{label}</p>
                      <p className="mt-0.5 text-xs text-[hsl(var(--sidebar-foreground)/.56)]">{detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-[hsl(var(--sidebar-border))] bg-[hsl(var(--sidebar-accent))] p-4 lg:mt-auto" data-testid="display-safety-note">
            <div className="flex items-center gap-2 text-[hsl(var(--sidebar-primary))]">
              <ShieldCheck className="h-4 w-4" />
              <span className="font-mono text-[10px] uppercase tracking-[0.16em]">hands-on by design</span>
            </div>
            <p className="mt-3 text-xs leading-5 text-[hsl(var(--sidebar-foreground)/.66)]">
              Your original animation stays visible beside every repair. Nothing is silently replaced.
            </p>
          </div>
        </aside>

        <section className="min-w-0 flex-1 px-4 py-5 sm:px-7 lg:px-12 lg:py-9">
          <header className="reveal-up flex flex-col justify-between gap-6 border-b border-[hsl(var(--border))] pb-7 md:flex-row md:items-end">
            <div>
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-[hsl(var(--muted-foreground))]">
                <span className="pulse-dot h-2 w-2 rounded-full bg-[hsl(var(--accent))]" />
                telegram animated sticker repair
              </div>
              <h1 className="mt-3 max-w-3xl font-display text-4xl font-bold leading-[.96] tracking-[-0.055em] text-[hsl(var(--foreground))] sm:text-6xl">
                Make the mascot<br />
                <span className="font-serif font-normal italic text-[hsl(var(--primary))]">stand upright.</span>
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-6 text-[hsl(var(--muted-foreground))]">
                A focused repair pass for animated sticker packs. Bring the source, review the change, then publish a clean penguin pack to Telegram.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 self-start md:self-end">
              <span className={`flex items-center gap-2 rounded-full border px-3 py-2 font-mono text-[10px] uppercase tracking-[.12em] ${telegramUnavailable ? 'border-[hsl(var(--accent)/.45)] bg-[hsl(var(--accent)/.12)] text-[hsl(17 70% 40%)]' : 'border-[hsl(var(--primary)/.28)] bg-[hsl(var(--primary)/.1)] text-[hsl(var(--primary))]'}`} data-testid="status-telegram">
                <span className={`h-1.5 w-1.5 rounded-full ${telegramUnavailable ? 'bg-[hsl(var(--accent))]' : 'bg-[hsl(var(--primary))]'}`} />
                {telegram.isLoading ? 'checking bot' : telegram.data?.connected ? 'telegram ready' : 'telegram needs attention'}
              </span>
              <span className="flex items-center gap-2 rounded-full border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-3 py-2 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--muted-foreground))]" data-testid="status-health">
                <span className={`h-1.5 w-1.5 rounded-full ${health.data?.status === 'ok' ? 'bg-[hsl(169 45% 49%)]' : 'bg-[hsl(var(--muted-foreground))]'}`} />
                studio {health.isLoading ? 'checking' : health.data?.status ?? 'offline'}
              </span>
            </div>
          </header>

          <div className="mt-8 grid gap-7 xl:grid-cols-[minmax(0,1.45fr)_minmax(280px,.72fr)]">
            <div className="min-w-0 space-y-7">
              <section className="reveal-up reveal-up-delay-1" aria-labelledby="intake-heading">
                <div className="mb-3 flex items-end justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[hsl(var(--primary))]">01 / source intake</p>
                    <h2 id="intake-heading" className="mt-1 font-display text-2xl font-bold tracking-tight">Drop the originals</h2>
                  </div>
                  <span className="font-mono text-[10px] text-[hsl(var(--muted-foreground))]" data-testid="text-queue-count">{queue.length}/50 files</span>
                </div>
                <div
                  className={`group relative overflow-hidden rounded-[26px] border-2 border-dashed p-6 transition-all sm:p-8 ${isDragging ? 'border-[hsl(var(--primary))] bg-[hsl(var(--primary)/.1)]' : 'border-[hsl(var(--border))] bg-[hsl(var(--card)/.7)] hover:border-[hsl(var(--primary)/.55)] hover:bg-[hsl(var(--card))]'}`}
                  onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={onDrop}
                  data-testid="dropzone-stickers"
                >
                  <input ref={fileInputRef} className="hidden" type="file" accept=".tgs,application/gzip,application/octet-stream" multiple onChange={onFileChange} data-testid="input-sticker-files" />
                  <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-4">
                      <div className="float-slow grid h-16 w-16 shrink-0 place-items-center rounded-[20px] bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))] shadow-[4px_4px_0_hsl(var(--foreground)/.1)]">
                        <FileArchive className="h-7 w-7" strokeWidth={1.8} />
                      </div>
                      <div>
                        <h3 className="font-display text-lg font-semibold">Animated source files</h3>
                        <p className="mt-1 max-w-sm text-sm leading-5 text-[hsl(var(--muted-foreground))]">
                          Drag a batch here, or choose files from your desk. The repair accepts {supportedFormats}.
                        </p>
                      </div>
                    </div>
                    <Button type="button" onClick={() => fileInputRef.current?.click()} className="w-full shrink-0 bg-[hsl(var(--foreground))] text-[hsl(var(--background))] hover:bg-[hsl(var(--foreground)/.88)] sm:w-auto" data-testid="button-choose-files">
                      <FilePlus2 className="h-4 w-4" />
                      Choose files
                    </Button>
                  </div>
                  <div className="mt-7 flex flex-wrap gap-x-6 gap-y-2 border-t border-[hsl(var(--border)/.7)] pt-4 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--muted-foreground))]">
                    <span className="flex items-center gap-2"><Zap className="h-3.5 w-3.5 text-[hsl(var(--accent))]" /> animation stays intact</span>
                    <span className="flex items-center gap-2"><LockKeyhole className="h-3.5 w-3.5 text-[hsl(var(--primary))]" /> processed in this pass</span>
                    {guide.data?.maxSizeKb ? <span>max {guide.data.maxSizeKb} KB each</span> : null}
                  </div>
                </div>
              </section>

              <section className="reveal-up reveal-up-delay-2" aria-labelledby="queue-heading">
                <div className="mb-3 flex items-end justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[hsl(var(--primary))]">02 / repair queue</p>
                    <h2 id="queue-heading" className="mt-1 font-display text-2xl font-bold tracking-tight">See exactly what changed</h2>
                  </div>
                  {queue.length > 0 ? <button type="button" className="font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--muted-foreground))] underline decoration-[hsl(var(--border))] underline-offset-4 hover:text-[hsl(var(--foreground))]" onClick={clearQueue} data-testid="button-clear-queue">Clear queue</button> : null}
                </div>
                {queue.length === 0 ? (
                  <div className="flex min-h-[208px] flex-col items-center justify-center rounded-[26px] border border-[hsl(var(--border))] bg-[hsl(var(--card)/.64)] px-6 text-center" data-testid="empty-queue">
                    <div className="grid h-12 w-12 place-items-center rounded-full border border-[hsl(var(--border))] bg-[hsl(var(--background))] text-[hsl(var(--muted-foreground))]">
                      <UploadCloud className="h-5 w-5" />
                    </div>
                    <p className="mt-4 font-display text-lg font-semibold">Your workbench is clear</p>
                    <p className="mt-1 max-w-sm text-sm text-[hsl(var(--muted-foreground))]">Add one or more .tgs files above. They will appear here before anything is sent anywhere.</p>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-[26px] border border-[hsl(var(--border))] bg-[hsl(var(--card)/.8)] paper-shadow">
                    <div className="hidden grid-cols-[minmax(160px,1fr)_120px_130px_110px] gap-3 border-b border-[hsl(var(--border))] bg-[hsl(var(--muted)/.56)] px-5 py-3 font-mono text-[10px] uppercase tracking-[.13em] text-[hsl(var(--muted-foreground))] sm:grid">
                      <span>source</span><span>size</span><span>replacement</span><span>state</span>
                    </div>
                    <div className="divide-y divide-[hsl(var(--border))]">
                      {queue.map((item) => (
                        <div className="grid gap-3 px-5 py-4 sm:grid-cols-[minmax(160px,1fr)_120px_130px_110px] sm:items-center" key={item.id} data-testid={`row-sticker-${item.id}`}>
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[hsl(var(--background))] text-[hsl(var(--primary))]">
                              <FileArchive className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">{item.file.name}</p>
                              <p className="mt-0.5 font-mono text-[10px] uppercase text-[hsl(var(--muted-foreground))]">{item.file.type || 'animated sticker'}</p>
                            </div>
                          </div>
                          <p className="font-mono text-xs text-[hsl(var(--muted-foreground))]">{formatBytes(item.file.size)}</p>
                          <p className="flex items-center gap-2 text-xs text-[hsl(var(--muted-foreground))]"><Bird className="h-4 w-4 text-[hsl(var(--primary))]" /> upright penguin</p>
                          <div className="flex items-center justify-between gap-3 sm:block">
                            {item.status === 'ready' ? <Badge variant="outline" className="border-[hsl(var(--border))] bg-[hsl(var(--background))] text-[hsl(var(--muted-foreground))]">ready</Badge> : null}
                            {item.status === 'processing' ? <Badge variant="outline" className="border-[hsl(var(--primary)/.35)] bg-[hsl(var(--primary)/.08)] text-[hsl(var(--primary))]"><LoaderCircle className="mr-1 h-3 w-3 animate-spin" />repairing</Badge> : null}
                            {item.status === 'processed' ? <Badge variant="outline" className="border-[hsl(169 45% 49% / .35)] bg-[hsl(169 45% 49% / .1)] text-[hsl(169 45% 35%)]"><Check className="mr-1 h-3 w-3" />done</Badge> : null}
                            {item.status === 'error' ? <div className="flex items-center gap-2"><Badge variant="destructive"><XCircle className="mr-1 h-3 w-3" />failed</Badge><button type="button" className="rounded-md p-1 text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]" onClick={() => retryItem(item)} aria-label={`Retry ${item.file.name}`} data-testid={`button-retry-${item.id}`}><RotateCcw className="h-3.5 w-3.5" /></button></div> : null}
                          </div>
                          {item.error ? <p className="col-span-full -mt-1 text-xs text-[hsl(var(--destructive))]">{item.error}</p> : null}
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-col items-start justify-between gap-3 border-t border-[hsl(var(--border))] bg-[hsl(var(--muted)/.35)] px-5 py-4 sm:flex-row sm:items-center">
                      <div className="flex flex-wrap gap-4 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--muted-foreground))]">
                        <span>{readyCount} waiting</span><span>{processingCount} in repair</span><span className={failedCount ? 'text-[hsl(var(--destructive))]' : ''}>{failedCount} failed</span>
                      </div>
                      <Button type="button" onClick={processAll} disabled={readyCount === 0 || processSticker.isPending} className="w-full bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] hover:bg-[hsl(var(--primary)/.88)] sm:w-auto" data-testid="button-process-stickers">
                        {processSticker.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        {processSticker.isPending ? 'Repairing…' : readyCount ? `Repair ${readyCount} ${readyCount === 1 ? 'sticker' : 'stickers'}` : 'Queue repaired'}
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}
              </section>

              <section className="reveal-up reveal-up-delay-3" aria-labelledby="results-heading">
                <div className="mb-3 flex items-end justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[hsl(var(--primary))]">03 / visual result</p>
                    <h2 id="results-heading" className="mt-1 font-display text-2xl font-bold tracking-tight">Original → repaired</h2>
                  </div>
                  {processedItems.length ? <span className="font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(169 45% 35%)]" data-testid="text-processed-count">{processedItems.length} verified</span> : null}
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Card className="overflow-hidden rounded-[26px] border-[hsl(var(--border))] bg-[hsl(var(--card)/.76)] shadow-none">
                    <div className="flex items-center justify-between border-b border-[hsl(var(--border))] px-5 py-3">
                      <span className="font-mono text-[10px] uppercase tracking-[.15em] text-[hsl(var(--muted-foreground))]">reference / source mascot</span>
                      <ImageIcon className="h-4 w-4 text-[hsl(var(--muted-foreground))]" />
                    </div>
                    <div className="checkerboard flex min-h-[240px] items-center justify-center p-8">
                      <img src={penguinReference} alt="Penguin reference showing the clean upright mascot" className="max-h-[190px] w-auto rounded-2xl object-contain shadow-[0_10px_30px_hsl(207_42%_17%/.2)]" data-testid="img-penguin-reference" />
                    </div>
                    <div className="border-t border-[hsl(var(--border))] px-5 py-4">
                      <p className="text-sm font-semibold">Keep the character, lose the clutter.</p>
                      <p className="mt-1 text-xs leading-5 text-[hsl(var(--muted-foreground))]">The reference guides the replacement: upright silhouette, clean belly, no hands or flippers.</p>
                    </div>
                  </Card>
                  <Card className="overflow-hidden rounded-[26px] border-[hsl(var(--border))] bg-[hsl(var(--card)/.76)] shadow-none">
                    <div className="flex items-center justify-between border-b border-[hsl(var(--border))] px-5 py-3">
                      <span className="font-mono text-[10px] uppercase tracking-[.15em] text-[hsl(var(--muted-foreground))]">processed / returned by studio</span>
                      <FileCheck2 className="h-4 w-4 text-[hsl(169 45% 42%)]" />
                    </div>
                    <div className="checkerboard flex min-h-[240px] items-center justify-center p-8">
                      {processedItems[0]?.processed ? (
                        <div className="flex flex-col items-center text-center" data-testid="display-first-processed">
                          <div className="grid h-20 w-20 place-items-center rounded-[25px] bg-[hsl(var(--primary)/.14)] text-[hsl(var(--primary))] shadow-[0_0_0_8px_hsl(var(--primary)/.07)]">
                            <Bird className="h-10 w-10" strokeWidth={1.5} />
                          </div>
                          <p className="mt-4 font-display text-base font-semibold">Clean penguin layer</p>
                          <p className="mt-1 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(169 45% 35%)]">animation preserved</p>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center text-center text-[hsl(var(--muted-foreground))]" data-testid="empty-processed-preview">
                          <div className="grid h-16 w-16 place-items-center rounded-2xl border border-dashed border-[hsl(var(--border))]"><Sparkles className="h-6 w-6" /></div>
                          <p className="mt-4 text-sm font-semibold">Your repaired preview lands here</p>
                          <p className="mt-1 max-w-[220px] text-xs leading-5">Process a source file to unlock the verified result.</p>
                        </div>
                      )}
                    </div>
                    <div className="border-t border-[hsl(var(--border))] px-5 py-4">
                      <p className="text-sm font-semibold">{guide.data?.replacementDescription ?? 'Upright penguin replacement, with source layer removed.'}</p>
                      <p className="mt-1 text-xs leading-5 text-[hsl(var(--muted-foreground))]">{guide.data?.animationPreserved ? 'The animation timeline remains untouched.' : 'Animation settings are checked during processing.'}</p>
                      {processedItems[0]?.processed ? (
                        <div className="mt-3 flex flex-wrap gap-2" data-testid="display-repair-facts">
                          {processedItems[0].processed.sourceLayerRemoved ? <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(169_45%_49%/.1)] px-2 py-1 font-mono text-[9px] uppercase tracking-[.1em] text-[hsl(169_45%_35%)]"><Check className="h-3 w-3" /> source layer removed</span> : null}
                          {processedItems[0].processed.animationPreserved ? <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--primary)/.1)] px-2 py-1 font-mono text-[9px] uppercase tracking-[.1em] text-[hsl(var(--primary))]"><Zap className="h-3 w-3" /> motion preserved</span> : null}
                        </div>
                      ) : null}
                    </div>
                  </Card>
                </div>
              </section>
            </div>

            <div className="min-w-0 space-y-7">
              <section className="reveal-up reveal-up-delay-1 rounded-[26px] bg-[hsl(var(--foreground))] p-6 text-[hsl(var(--background))] shadow-[0_18px_40px_hsl(207_42%_17%/.15)] sm:p-7" aria-labelledby="pack-heading">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[hsl(var(--secondary))]">04 / pack details</p>
                    <h2 id="pack-heading" className="mt-2 font-display text-2xl font-bold tracking-tight">Name the release</h2>
                  </div>
                  <PackageCheck className="h-6 w-6 text-[hsl(var(--secondary))]" />
                </div>
                <div className="mt-6 space-y-4">
                  <label className="block" htmlFor="pack-title">
                    <span className="font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--background)/.56)]">pack title</span>
                    <Input id="pack-title" value={packTitle} onChange={(event) => setPackTitle(event.target.value)} placeholder="Penguin repairs" className="mt-2 h-11 border-[hsl(var(--background)/.18)] bg-[hsl(var(--background)/.08)] text-[hsl(var(--background))] placeholder:text-[hsl(var(--background)/.35)] focus-visible:ring-[hsl(var(--secondary))]" data-testid="input-pack-title" />
                  </label>
                  <label className="block" htmlFor="short-name">
                    <span className="font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--background)/.56)]">short name</span>
                    <div className="mt-2 flex h-11 items-center rounded-md border border-[hsl(var(--background)/.18)] bg-[hsl(var(--background)/.08)] px-3 focus-within:ring-1 focus-within:ring-[hsl(var(--secondary))]">
                      <span className="font-mono text-xs text-[hsl(var(--background)/.4)]">t.me/addstickers/</span>
                      <input id="short-name" value={shortName} onChange={(event) => setShortName(event.target.value.replace(/[^a-zA-Z0-9_]/g, '_'))} className="min-w-0 flex-1 bg-transparent font-mono text-xs text-[hsl(var(--background))] outline-none" data-testid="input-pack-short-name" />
                    </div>
                  </label>
                  <label className="block" htmlFor="owner-id">
                    <span className="font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--background)/.56)]">owner user id</span>
                    <Input id="owner-id" inputMode="numeric" value={ownerUserId} onChange={(event) => setOwnerUserId(event.target.value.replace(/[^0-9]/g, ''))} placeholder="e.g. 123456789" className="mt-2 h-11 border-[hsl(var(--background)/.18)] bg-[hsl(var(--background)/.08)] text-[hsl(var(--background))] placeholder:text-[hsl(var(--background)/.35)] focus-visible:ring-[hsl(var(--secondary))]" data-testid="input-owner-user-id" />
                  </label>
                </div>
                <div className="mt-6 flex items-start gap-3 border-t border-[hsl(var(--background)/.13)] pt-5">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--secondary))]" />
                  <p className="text-xs leading-5 text-[hsl(var(--background)/.62)]">This id is sent to Telegram as the pack owner. Short names can only use letters, numbers, and underscores.</p>
                </div>
                <Button type="button" onClick={upload} disabled={!canUpload || uploadPack.isPending || !packTitle.trim() || !shortName.trim() || !ownerUserId} className="mt-6 h-12 w-full bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))] hover:bg-[hsl(var(--secondary)/.88)]" data-testid="button-upload-pack">
                  {uploadPack.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {uploadPack.isPending ? 'Publishing pack…' : 'Publish to Telegram'}
                </Button>
              </section>

              <section className="reveal-up reveal-up-delay-2 rounded-[26px] border border-[hsl(var(--border))] bg-[hsl(var(--card)/.72)] p-6" aria-labelledby="bot-heading">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[hsl(var(--primary))]">connection / bot access</p>
                    <h2 id="bot-heading" className="mt-2 font-display text-xl font-bold tracking-tight">{telegram.data?.botName ?? 'Telegram bot'}</h2>
                  </div>
                  {telegram.data?.connected ? <CheckCircle2 className="h-5 w-5 text-[hsl(169 45% 42%)]" /> : <CircleAlert className="h-5 w-5 text-[hsl(var(--accent))]" />}
                </div>
                {telegram.isLoading ? (
                  <div className="mt-5 space-y-3" data-testid="loading-telegram-status"><div className="h-3 w-3/4 animate-pulse rounded-full bg-[hsl(var(--muted))]" /><div className="h-3 w-full animate-pulse rounded-full bg-[hsl(var(--muted))]" /></div>
                ) : (
                  <>
                    <p className="mt-3 text-sm leading-5 text-[hsl(var(--muted-foreground))]" data-testid="text-telegram-message">{telegram.data?.message ?? 'Telegram connection could not be checked.'}</p>
                    <div className="mt-5 flex flex-wrap gap-2">
                      <Badge variant="outline" className={telegram.data?.connected ? 'border-[hsl(169 45% 49%/.35)] bg-[hsl(169 45% 49%/.1)] text-[hsl(169 45% 35%)]' : 'border-[hsl(var(--accent)/.35)] bg-[hsl(var(--accent)/.1)] text-[hsl(17 70% 40%)]'}>{telegram.data?.connected ? 'connected' : 'not connected'}</Badge>
                      <Badge variant="outline" className={telegram.data?.canUpload ? 'border-[hsl(var(--primary)/.35)] bg-[hsl(var(--primary)/.1)] text-[hsl(var(--primary))]' : 'border-[hsl(var(--border))] text-[hsl(var(--muted-foreground))]'}>{telegram.data?.canUpload ? 'can publish' : 'publish unavailable'}</Badge>
                    </div>
                    {telegram.data?.botUsername ? <p className="mt-4 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--muted-foreground))]">@{telegram.data.botUsername.replace(/^@/, '')}</p> : null}
                  </>
                )}
                {telegram.isError ? <button type="button" onClick={() => telegram.refetch()} className="mt-5 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--primary))] underline underline-offset-4" data-testid="button-retry-telegram"><RefreshCw className="h-3.5 w-3.5" /> Retry connection check</button> : null}
              </section>

              <section className="reveal-up reveal-up-delay-3 rounded-[26px] border border-[hsl(var(--border))] bg-[hsl(var(--card)/.72)] p-6" aria-labelledby="guide-heading">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[hsl(var(--accent))]" />
                  <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[hsl(var(--primary))]">repair notes</p>
                </div>
                <h2 id="guide-heading" className="mt-2 font-display text-xl font-bold tracking-tight">The small print, made useful</h2>
                {guide.isLoading ? (
                  <div className="mt-5 space-y-3" data-testid="loading-sticker-guide"><div className="h-3 w-full animate-pulse rounded-full bg-[hsl(var(--muted))]" /><div className="h-3 w-5/6 animate-pulse rounded-full bg-[hsl(var(--muted))]" /><div className="h-3 w-2/3 animate-pulse rounded-full bg-[hsl(var(--muted))]" /></div>
                ) : guide.isError ? (
                  <div className="mt-4 rounded-xl bg-[hsl(var(--accent)/.1)] p-3 text-xs leading-5 text-[hsl(17 70% 40%)]" data-testid="error-sticker-guide">The repair guide is unavailable. You can still add a file and let the processor validate it.</div>
                ) : (
                  <ul className="mt-4 space-y-3" data-testid="list-sticker-guide">
                    {(guide.data?.notes ?? ['The source layer is removed before the replacement is applied.', 'Animated timing and motion are kept intact.']).map((note) => (
                      <li className="flex gap-3 text-xs leading-5 text-[hsl(var(--muted-foreground))]" key={note}><span className="mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))]"><Check className="h-2.5 w-2.5" /></span>{note}</li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>

          {uploadResult ? (
            <section className="reveal-up mt-8 overflow-hidden rounded-[28px] border border-[hsl(169 45% 49%/.35)] bg-[hsl(169 45% 49%/.1)] p-6 sm:p-8" data-testid="success-upload">
              <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
                <div className="flex items-start gap-4">
                  <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[hsl(169 45% 49%)] text-[hsl(207 43% 10%)]"><PackageCheck className="h-6 w-6" /></div>
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[.16em] text-[hsl(169 45% 35%)]">published successfully</p>
                    <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-[hsl(207 42% 17%)]">{uploadResult.message}</h2>
                    <p className="mt-2 text-sm text-[hsl(207 28% 35%)]">{uploadResult.uploadedCount} repaired {uploadResult.uploadedCount === 1 ? 'sticker' : 'stickers'} are ready in your Telegram pack.</p>
                  </div>
                </div>
                <a href={uploadResult.stickerSetUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[hsl(var(--foreground))] px-4 py-2 text-sm font-semibold text-[hsl(var(--background))] transition-transform hover:-translate-y-0.5" data-testid="link-open-sticker-pack"><CloudUpload className="h-4 w-4" /> Open sticker pack</a>
              </div>
              <p className="mt-5 border-t border-[hsl(169 45% 49%/.2)] pt-4 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(169 45% 35%)]" data-testid="text-sticker-set-name">{uploadResult.stickerSetName}</p>
            </section>
          ) : null}

          {uploadError ? (
            <section className="reveal-up mt-8 flex flex-col items-start justify-between gap-4 rounded-[26px] border border-[hsl(var(--destructive)/.35)] bg-[hsl(var(--destructive)/.08)] p-6 sm:flex-row sm:items-center" data-testid="error-upload">
              <div className="flex items-start gap-3">
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(var(--destructive))]" />
                <div><p className="font-semibold text-[hsl(var(--destructive))]">Telegram kept the pack on the bench.</p><p className="mt-1 text-sm leading-5 text-[hsl(3 44% 36%)]">{uploadError}</p></div>
              </div>
              <Button type="button" variant="outline" onClick={upload} disabled={!canUpload || uploadPack.isPending} className="shrink-0 border-[hsl(var(--destructive)/.3)] bg-transparent text-[hsl(var(--destructive))]" data-testid="button-retry-upload"><RefreshCw className="h-4 w-4" /> Try publish again</Button>
            </section>
          ) : null}

          <footer className="mt-10 flex flex-col justify-between gap-3 border-t border-[hsl(var(--border))] py-6 font-mono text-[10px] uppercase tracking-[.12em] text-[hsl(var(--muted-foreground))] sm:flex-row">
            <span>penguin / bot — a careful repair tool</span>
            <span className="flex items-center gap-2"><LockKeyhole className="h-3.5 w-3.5" /> source files stay in the workflow</span>
          </footer>
        </section>
      </div>
    </main>
  );
}

function NotFound() {
  const [, setLocation] = useLocation();
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-[hsl(var(--background))] p-6 text-center">
      <div>
        <p className="font-mono text-xs uppercase tracking-[.18em] text-[hsl(var(--primary))]">404 / wrong desk</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">That page is not part of the repair.</h1>
        <Button type="button" onClick={() => setLocation('/')} className="mt-6 bg-[hsl(var(--foreground))] text-[hsl(var(--background))]" data-testid="button-back-to-studio">Back to studio</Button>
      </div>
    </div>
  );
}

export default App;