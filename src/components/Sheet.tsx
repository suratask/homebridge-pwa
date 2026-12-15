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
  const downOnBackdrop = useRef(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={title}
      onCancel={(e) => { e.preventDefault(); if (!locked) onClose(); }}
      onPointerDown={(e) => { downOnBackdrop.current = e.target === ref.current; }}
      onClick={(e) => {
        // Only a tap that starts and ends outside the sheet closes it, so the finger lifted
        // after a long-press (which opened the sheet) doesn't close it straight away.
        if (e.target === ref.current && downOnBackdrop.current && !locked) onClose();
        downOnBackdrop.current = false;
      }}>
      <div class="sheet-body">
        <div class="sheet-grabber" aria-hidden="true" />
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
