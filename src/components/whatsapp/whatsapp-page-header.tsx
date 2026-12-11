import { WhatsappIcon } from "@/components/whatsapp/whatsapp-icon";

export function WhatsappPageHeader({ description }: { description?: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-[#25D366]/30 bg-gradient-to-br from-[#25D366]/15 via-[#DCF8C6]/40 to-background dark:from-[#075E54]/40 dark:via-[#128C7E]/20 dark:to-background">
      <div className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:gap-5">
        <div
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white shadow-md"
          aria-hidden
        >
          <WhatsappIcon size={32} title="" />
        </div>
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-[#075E54] dark:text-[#DCF8C6]">
            WhatsApp
          </h1>
          {description ? (
            <p className="text-sm text-[#128C7E]/90 dark:text-[#DCF8C6]/80">{description}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
