import { T, inputStyle, rolePill } from '../../theme';
import Icon from '../../shared/ui/Icon';
import AccountRoleFilter from './AccountRoleFilter';

import type { AccountListRow } from './ActiveAccounts';

export type ArchivePeriod = 'all' | '7' | '30' | '90' | 'custom';
export type ArchiveDateRange = { from: string; to: string };
export type ArchiveSort = 'id_asc' | 'name_asc' | 'archived_desc' | 'archived_asc';

interface ArchivedAccountsProps {
  archivedUsersError: string;
  loadingArchivedUsers: boolean;
  archivedUsers: AccountListRow[];
  archivedSearchTerm: string;
  setArchivedSearchTerm: (value: string) => void;
  roleFilter: string;
  setRoleFilter: (value: string) => void;
  period: ArchivePeriod;
  setPeriod: (value: ArchivePeriod) => void;
  dateRange: ArchiveDateRange;
  setDateRange: (value: ArchiveDateRange) => void;
  invalidDateRange: boolean;
  sort: ArchiveSort;
  setSort: (value: ArchiveSort) => void;
  filteredArchivedUsers: AccountListRow[];
}

export default function ArchivedAccounts({
  archivedUsersError,
  loadingArchivedUsers,
  archivedUsers,
  archivedSearchTerm,
  setArchivedSearchTerm,
  roleFilter,
  setRoleFilter,
  period,
  setPeriod,
  dateRange,
  setDateRange,
  invalidDateRange,
  sort,
  setSort,
  filteredArchivedUsers,
}: ArchivedAccountsProps) {
  return (
    <div className="admin-bounded-view admin-table-card admin-accounts" style={{
      background: T.surface,
      border: `1px solid ${T.border}`,
      borderRadius: T.radius.lg,
      overflow: 'hidden',
      boxShadow: T.shadow.xs,
    }}>
      {archivedUsersError && (
        <div role="alert" style={{
          margin: 16,
          padding: '10px 14px',
          borderRadius: T.radius.md,
          background: T.dangerSoft,
          color: T.danger,
          fontSize: 13,
          fontWeight: 600,
        }}>
          {archivedUsersError}
        </div>
      )}
      {loadingArchivedUsers ? (
        <div role="status" style={{ padding: 32, textAlign: 'center', color: T.textMuted }}>
          Loading archived accounts...
        </div>
      ) : archivedUsers.length === 0 && archivedUsersError ? null : archivedUsers.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: T.textMuted, fontSize: 13 }}>
          No archived accounts.
        </div>
      ) : (
        <>
          <div className="admin-account-toolbar admin-archived-toolbar">
            <div className="admin-account-search">
              <span style={{
                position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)',
                color: T.textMuted, display: 'grid', placeItems: 'center',
              }}>
                <Icon name="search" size={16} />
              </span>
              <input
                type="text"
                aria-label="Search archived accounts"
                placeholder="Search by name, email, role or ID"
                value={archivedSearchTerm}
                onChange={(e) => setArchivedSearchTerm(e.target.value)}
                style={{
                  ...inputStyle,
                  padding: '7px 12px 7px 36px',
                  minHeight: 36,
                  borderRadius: T.radius.pill,
                  background: T.surface,
                }}
              />
            </div>
            <span role="status" style={{ fontSize: 12.5, color: T.textSub }}>
              {filteredArchivedUsers.length} of {archivedUsers.length} accounts
            </span>
          </div>
          <div className="admin-user-filterbar admin-archived-filterbar">
            <div className="admin-user-filter-groups">
              <AccountRoleFilter label="Filter archived accounts by role" value={roleFilter} onChange={setRoleFilter} />
              <label className="admin-account-filter">Archived
                <select aria-label="Filter archived accounts by date" value={period} onChange={event => setPeriod(event.target.value as ArchivePeriod)}>
                  <option value="all">All dates</option>
                  <option value="7">Last 7 days</option>
                  <option value="30">Last 30 days</option>
                  <option value="90">Last 90 days</option>
                  <option value="custom">Choose dates</option>
                </select>
              </label>
              {period === 'custom' && (
                <>
                  <label className="admin-account-filter">From
                    <input type="date" aria-label="Archived from" value={dateRange.from} max={dateRange.to || undefined}
                      onChange={event => setDateRange({ ...dateRange, from: event.target.value })} />
                  </label>
                  <label className="admin-account-filter">To
                    <input type="date" aria-label="Archived to" value={dateRange.to} min={dateRange.from || undefined}
                      aria-invalid={invalidDateRange} aria-describedby={invalidDateRange ? 'archive-date-range-error' : undefined}
                      onChange={event => setDateRange({ ...dateRange, to: event.target.value })} />
                  </label>
                </>
              )}
              <select className="admin-filter-sort" aria-label="Sort archived accounts" value={sort} onChange={event => setSort(event.target.value as ArchiveSort)}>
                <option value="id_asc">ID: Lowest first</option>
                <option value="archived_desc">Newest archived</option>
                <option value="archived_asc">Oldest archived</option>
                <option value="name_asc">Name: A to Z</option>
              </select>
            </div>
            {invalidDateRange && <span id="archive-date-range-error" role="alert" className="admin-archive-date-error">Choose an end date on or after the start date.</span>}
          </div>
          {invalidDateRange ? null : filteredArchivedUsers.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: T.textMuted, fontSize: 13 }}>
              No archived accounts match your filters.
            </div>
          ) : (
            <div className="vd-table-wrap admin-scroll-region" role="region" aria-label="Archived account records" tabIndex={0}>
              <table className="tbl admin-accounts-table" style={{ minWidth: 920 }}>
                <thead>
                  <tr>
                    <th style={{ width: 90 }}>User ID</th>
                    <th>Full name</th>
                    <th>Institutional email</th>
                    <th>Assigned RBAC role</th>
                    <th style={{ width: 190 }}>Archived</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredArchivedUsers.map((archivedUser) => (
                    <tr key={`${archivedUser.id}:${archivedUser.role}`}>
                      <td style={{ color: T.textSub, fontWeight: 600, fontFamily: T.mono, fontSize: 12 }}>
                        {archivedUser.id}
                      </td>
                      <td style={{ fontWeight: 600, color: T.text }}>{archivedUser.name}</td>
                      <td style={{ color: T.textSub }}>{archivedUser.email}</td>
                      <td><span style={rolePill(archivedUser.role)}>{archivedUser.role}</span></td>
                      <td style={{ color: T.textSub }}>
                        {archivedUser.archived_at
                          ? new Date(archivedUser.archived_at).toLocaleString()
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
