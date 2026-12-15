import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

/** A bottom sheet built on <dialog>, so focus and the Escape key work for free. */
export function Sheet({ title, onClose, children, locked = false }: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  /** While true the sheet cannot be dismissed (for example during an update). */
  locked?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={title}
      onCancel={(e) => { e.preventDefault(); if (!locked) onClose(); }}
      onClick={(e) => e.target === ref.current && !locked && onClose()}>
      <div class="sheet-body">
        <div class="sheet-grabber" aria-hidden="true" />
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
