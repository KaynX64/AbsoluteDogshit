import { T, softBadge } from '../../theme';
import Icon from '../../shared/ui/Icon';
import { NURSE_CSS, ConsoleHeader, SkeletonRows, EmptyState, dayLabel, isOverdue, card, microLabel, mono, iconChip } from './nursePresentation';
import { allergyIsReal } from '../../shared/formatters';
import type { ExpectedItem } from './nurseTypes';
import type { ReactNode } from 'react';

interface ExpectedArrivalsProps {
  todayLabel: string;
  expected: ExpectedItem[];
  overdueCount: number;
  loadingExpected: boolean;
  lastSync: Date | null;
  activeSosCount: number;
  fetchExpected: () => Promise<void>;
  sosBand: ReactNode;
  noticeBanner: ReactNode;
  expectedQuery: string;
  setExpectedQuery: React.Dispatch<React.SetStateAction<string>>;
  filteredExpected: ExpectedItem[];
  sosConfirmModal: ReactNode;
}

export default function ExpectedArrivals({
  todayLabel,
  expected,
  overdueCount,
  loadingExpected,
  lastSync,
  activeSosCount,
  fetchExpected,
  sosBand,
  noticeBanner,
  expectedQuery,
  setExpectedQuery,
  filteredExpected,
  sosConfirmModal,
}: ExpectedArrivalsProps) {
  return (
    <div className="nc-root" style={{ display: 'flex', flexDirection: 'column', gap: T.sp[5] }}>
      <style>{NURSE_CSS}</style>

      <ConsoleHeader
        eyebrow="Nurse station"
        title="Expected arrivals"
        subtitle={
          <>
            {todayLabel} · <b>{expected.length}</b> scheduled, not checked in
            {overdueCount > 0 && (
              <>
                {' '}
                · <b style={{ color: T.warning }}>{overdueCount}</b> past their slot
              </>
            )}
          </>
        }
        loading={loadingExpected}
        lastSync={lastSync}
        sosCount={activeSosCount}
        onRefresh={fetchExpected}
      />

      {sosBand}

      {noticeBanner}

      <section data-workspace-view style={{ ...card, padding: T.sp[5], display: 'flex', flexDirection: 'column', gap: T.sp[4] }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: T.sp[3], flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: T.sp[3], flex: 1, minWidth: 200 }}>
            <span style={iconChip(T.primaryTint, T.primary, 40)}>
              <Icon name="event_available" size={20} />
            </span>
            <div>
              <h2 style={{ margin: 0, fontSize: T.fs.title, fontWeight: T.fw.extrabold, color: T.text }}>
                Today's bookings
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: T.fs.meta, color: T.textSub }}>
                Sorted by appointment time
              </p>
            </div>
          </div>

          <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 300 }}>
            <Icon
              name="search"
              size={16}
              style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: T.textMuted, pointerEvents: 'none' }}
            />
            <input
              value={expectedQuery}
              onChange={(e) => setExpectedQuery(e.target.value)}
              placeholder="Search name, ID or doctor"
              aria-label="Search expected arrivals"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '9px 14px 9px 36px',
                borderRadius: T.radius.pill,
                border: `1px solid ${T.border}`,
                background: T.sage50,
                fontSize: T.fs.meta,
                fontFamily: T.font,
                color: T.text,
                outline: 'none',
              }}
            />
          </div>
        </div>

        {loadingExpected ? (
          <SkeletonRows count={4} />
        ) : expected.length === 0 ? (
          <EmptyState
            icon="event_available"
            title="Every booking is accounted for"
            body="No scheduled patient is still waiting to check in today."
          />
        ) : filteredExpected.length === 0 ? (
          <EmptyState
            icon="search_off"
            title="No match"
            body={`No booking matches “${expectedQuery.trim()}”. Clear the search to see all ${expected.length}.`}
          />
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filteredExpected.map((item) => {
              const overdue = isOverdue(item.date_time);
              const allergy = allergyIsReal(item.allergies);

              return (
                <li
                  key={item.appointment_id}
                  className="nc-row"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '76px minmax(0, 1fr)',
                    gap: T.sp[3],
                    alignItems: 'center',
                    padding: '14px 16px',
                    borderRadius: T.radius.lg,
                    background: T.sage50,
                    border: `1px solid ${overdue ? T.warningBorder : T.borderSoft}`,
                    borderLeft: `3px solid ${overdue ? T.warning : T.sage300}`,
                  }}
                >
                  <div>
                    <div style={{ ...mono, fontSize: T.fs.bodyLg, fontWeight: T.fw.extrabold, color: overdue ? T.warning : T.primary }}>
                      {item.time_slot}
                    </div>
                    <div style={{ ...microLabel, marginTop: 3, color: overdue ? T.warning : T.textMuted }}>
                      {overdue ? 'Overdue' : dayLabel(item.date_str)}
                    </div>
                  </div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: T.fs.bodyLg, fontWeight: T.fw.bold, color: T.text }}>
                        {item.first_name} {item.last_name}
                      </strong>
                      <span style={{ ...mono, fontSize: T.fs.meta, color: T.textMuted }}>{item.student_no}</span>
                    </div>

                    <div
                      style={{
                        marginTop: 6,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                        fontSize: T.fs.meta,
                        color: T.textSub,
                      }}
                    >
                      <span style={softBadge(T.sage100, T.textSub, T.border)}>{item.appointment_type}</span>
                      <span style={softBadge(T.sage100, T.textSub, T.border)}>
                        <Icon name="medical_services" size={12} /> Dr. {item.doctor_first_name} {item.doctor_last_name}
                      </span>
                      {item.blood_type && (
                        <span style={softBadge(T.dangerSoft, T.danger, T.dangerBorder)}>
                          <Icon name="bloodtype" size={12} /> {item.blood_type}
                        </span>
                      )}
                      {allergy && (
                        <span style={softBadge(T.dangerSoft, T.danger, T.dangerBorder)}>
                          <Icon name="warning" size={12} /> {item.allergies}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '12px 14px',
            borderRadius: T.radius.md,
            background: T.infoSoft,
            border: `1px solid ${T.infoBorder}`,
            color: T.info,
            fontSize: T.fs.meta,
            lineHeight: T.lh.normal,
          }}
        >
          <Icon name="qr_code_scanner" size={16} style={{ marginTop: 1 }} />
          <span>
            Use the intake scanner in <b>Triage</b> to check in booked patients or register walk-ins.
          </span>
        </div>
      </section>

      {sosConfirmModal}
    </div>
  );
}
