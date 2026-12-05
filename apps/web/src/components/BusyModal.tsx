export function BusyModal({ open, title, detail }: { open: boolean; title: string; detail?: string }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-digiya-ink/45 px-6 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-3xl bg-white p-7 text-center shadow-2xl">
        <div className="mx-auto h-11 w-11 rounded-full border-[3px] border-digiya-mist border-t-digiya-ink animate-[spin_0.8s_linear_infinite]" />
        <p className="mt-5 text-lg font-semibold text-digiya-ink">{title}</p>
        {detail ? <p className="mt-2 text-sm text-digiya-mute">{detail}</p> : null}
      </div>
    </div>
  );
}
