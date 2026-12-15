import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useRef } from 'preact/hooks';
import { MessageCtx } from '../message';

/** A bottom sheet built on <dialog>, so focus and the Escape key work for free. */
export function Sheet({ title, onClose, children }: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const message = useContext(MessageCtx);
  const downOnBackdrop = useRef(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} class="sheet" aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { downOnBackdrop.current = e.target === ref.current; }}
      onClick={(e) => {
        // Only a tap that starts and ends outside the sheet closes it, so the finger lifted
        // after a long-press (which opened the sheet) doesn't close it straight away.
        if (e.target === ref.current && downOnBackdrop.current) onClose();
        downOnBackdrop.current = false;
      }}>
      <div class="sheet-body">
        <div class="sheet-grabber" aria-hidden="true" />
        <h2>{title}</h2>
        {children}
      </div>
      {message && <div class="toast" role="status">{message}</div>}
    </dialog>
  );
}
