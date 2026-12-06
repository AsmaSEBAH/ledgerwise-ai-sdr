import { CircleAlert, CircleCheck } from "lucide-react";

/** The one-time message shown after a button press (see src/lib/flash.ts). */
export function FlashNote({ flash }: { flash: { ok: boolean; message: string } | null }) {
  if (!flash) return null;
  const Icon = flash.ok ? CircleCheck : CircleAlert;
  return (
    <div
      role="status"
      className={
        flash.ok
          ? "flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
          : "flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
      }
    >
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p>{flash.message}</p>
    </div>
  );
}
