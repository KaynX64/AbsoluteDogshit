import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../shared/ui/Icon';

export const RESPONSE_MAP_PREVIEW_ID = 'response-map-preview';
export type PreviewInput = 'pointer' | 'focus';
export type PreviewBounds = Pick<DOMRectReadOnly, 'left' | 'top' | 'right' | 'bottom'>;
export type PreviewField = { label: string; value: string; sectionStart?: boolean };

type Props = {
  kind: 'sos' | 'responder';
  name: string;
  fields: PreviewField[];
  stale?: boolean;
  getAnchor: () => PreviewBounds | null;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
};

export default function ResponseMapPreview({
  kind, name, fields, stale, getAnchor, onPointerEnter, onPointerLeave,
}: Props) {
  const cardRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    let frame: number;
    let lastPosition = '';
    const margin = 8;

    // Follow the one active anchor across marker updates, map movement and scrolling.
    function place() {
      if (!card) return;
      const anchor = getAnchor();
      card.style.visibility = anchor ? 'visible' : 'hidden';
      if (anchor) {
        const { width, height } = card.getBoundingClientRect();
        const center = (anchor.left + anchor.right) / 2;
        const left = Math.max(margin, Math.min(center - width / 2, window.innerWidth - width - margin));
        const above = anchor.top - height - margin;
        const top = above >= margin ? above
          : Math.max(margin, Math.min(anchor.bottom + margin, window.innerHeight - height - margin));
        const position = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
        if (position !== lastPosition) card.style.transform = lastPosition = position;
      }
      frame = requestAnimationFrame(place);
    }

    place();
    return () => cancelAnimationFrame(frame);
  }, [getAnchor]);

  return createPortal(
    <div ref={cardRef} id={RESPONSE_MAP_PREVIEW_ID} role="tooltip" className={`live-response__preview live-response__preview--${kind}`}
      onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      <div className="live-response__preview-title">
        <span className={`live-response__symbol live-response__symbol--${kind}${stale ? ' is-stale' : ''}`} aria-hidden="true">
          <Icon name={kind === 'sos' ? 'emergency' : 'my_location'} size={16} />
        </span>
        <strong>{name}</strong>
        {stale && <span className="live-response__preview-stale">Delayed</span>}
      </div>
      <dl>
        {fields.map(({ label, value, sectionStart }) => (
          <div key={label} className={sectionStart ? 'live-response__preview-section-start' : undefined}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>,
    document.body,
  );
}
