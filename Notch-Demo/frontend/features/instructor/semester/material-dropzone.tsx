"use client";

import { useId, useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInstructor } from "@/features/instructor/portal/context";
import { cn } from "@/lib/utils";

export function MaterialDropzone({ title, hint, formats, accept, disabled, validate, onFiles }: {
  title: string;
  hint: string;
  formats: string;
  accept: string;
  disabled?: boolean;
  validate: (file: File) => string | undefined;
  onFiles: (files: File[]) => void;
}) {
  const { t } = useInstructor();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  function take(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (input.current) input.current.value = "";
    if (disabled || !picked.length) return;
    const files: File[] = [];
    const rejected: string[] = [];
    for (const file of picked) {
      const error = validate(file);
      if (error) rejected.push(error);
      else files.push(file);
    }
    setErrors(rejected);
    if (files.length) onFiles(files);
  }

  return (
    <div>
      <div
        onDragOver={e => { e.preventDefault(); if (!disabled) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}
        className={cn("rounded-xl border-2 border-dashed p-6 text-center transition-colors", over && !disabled ? "border-primary bg-secondary/60" : "bg-muted/30")}
      >
        <UploadCloud className="mx-auto mb-2 size-8 text-primary" aria-hidden="true" />
        <p id={`${id}-title`} className="font-medium">{title}</p>
        <p className="mb-3 mt-1 text-sm text-muted-foreground">{hint}</p>
        <input ref={input} type="file" multiple accept={accept} disabled={disabled} tabIndex={-1} className="sr-only"
          aria-labelledby={`${id}-title`} aria-describedby={errors.length ? `${id}-formats ${id}-errors` : `${id}-formats`}
          onChange={e => take(e.currentTarget.files)} />
        <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>{t("Choose files", "اختيار الملفات")}</Button>
        <p id={`${id}-formats`} className="mt-2 text-xs text-muted-foreground">{formats}</p>
      </div>
      {errors.length > 0 && <ul id={`${id}-errors`} role="alert" className="mt-2 space-y-1 break-words text-sm text-danger">
        {errors.map((error, index) => <li key={index}>{error}</li>)}
      </ul>}
    </div>
  );
}
