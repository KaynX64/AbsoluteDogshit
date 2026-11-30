import Dialog from '../../shared/ui/Dialog';
import { T, btnGhost } from '../../theme';
import Icon from '../../shared/ui/Icon';

interface Props {
  previewModal: { url: string; fileName: string; mimeType: string; };
  handleClosePreviewModal: () => void;
}

export default function AttachmentPreviewDialog({
  previewModal,
  handleClosePreviewModal,
}: Props) {
  return (
    <Dialog label={previewModal.fileName} size="wide" backdropDismiss onDismiss={handleClosePreviewModal}>
      <div
        className="modal-card"
        style={{
          maxWidth: 960,
          width: '92vw',
          height: '86vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 22,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
            paddingBottom: 10,
            borderBottom: `1px solid ${T.border}`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              minWidth: 0,
            }}
          >
            <span style={{ fontSize: 22 }}><Icon name="draft" size={22} /></span>
            <div style={{ minWidth: 0 }}>
              <h3 tabIndex={-1} data-dialog-initial
                style={{
                  margin: 0,
                  fontSize: 16,
                  fontWeight: 800,
                  color: T.text,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {previewModal.fileName}
              </h3>
              <span style={{ fontSize: 11.5, color: T.textSub }}>
                Document / attachment preview
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => {
                const a = document.createElement('a');
                a.href = previewModal.url;
                a.download = previewModal.fileName;
                document.body.appendChild(a);
                a.click();
                a.remove();
              }}
              style={{
                ...btnGhost,
                padding: '6px 14px',
                fontSize: 12,
                fontWeight: 700,
                color: T.primary,
              }}
            >
              <Icon name="save" size={14} /> Save to PC
            </button>
            <button
              type="button"
              onClick={handleClosePreviewModal}
              style={{
                background: 'none',
                border: 'none',
                fontSize: 22,
                cursor: 'pointer',
                color: T.textSub,
                lineHeight: 1,
              }}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            background: T.surfaceMuted,
            borderRadius: T.radius.md,
            overflow: 'hidden',
            border: `1px solid ${T.border}`,
            display: 'flex',
          }}
        >
          {previewModal.mimeType.includes('pdf') ||
          previewModal.fileName.toLowerCase().endsWith('.pdf') ? (
            <iframe
              src={previewModal.url}
              title={previewModal.fileName}
              style={{ width: '100%', height: '100%', border: 'none' }}
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'grid',
                placeItems: 'center',
                padding: 16,
                overflow: 'auto',
              }}
            >
              <img
                src={previewModal.url}
                alt={previewModal.fileName}
                style={{
                  maxWidth: '100%',
                  maxHeight: '100%',
                  objectFit: 'contain',
                }}
              />
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
