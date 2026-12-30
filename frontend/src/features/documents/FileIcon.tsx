/** The file type as a small page, so a list can be scanned by kind. */
export const FileIcon = ({ type }: { type: string }) => (
  <span aria-hidden className="relative grid h-10 w-8 shrink-0 place-items-end justify-center rounded-sm border border-border-strong bg-elevated pb-1 text-[11px] font-semibold leading-none text-muted-foreground after:absolute after:-right-px after:-top-px after:size-2 after:rounded-bl-sm after:border-b after:border-l after:border-border-strong after:bg-card">
    {type.toUpperCase().slice(0, 4).replace("DOCX", "DOC")}
  </span>
);
